const { randomUUID } = require('node:crypto');
const axios = require('axios');
const redisClient = require('../config/redis');
const logger = require('../config/logger');

const CACHE_TTL_SECONDS = 300;
// Render Free can take about a minute to wake the Notes service after inactivity.
const UPSTREAM_TIMEOUT_MS = process.env.RENDER === 'true' ? 75_000 : 10_000;

// A miss marker identifies the cache generation until a write invalidates it.
const READ_OR_MARK_MISS = [
  'local value = redis.call("GET", KEYS[1])',
  'if value then return value end',
  'redis.call("SET", KEYS[1], ARGV[1], "EX", ARGV[2])',
  'return ARGV[1]',
].join('\n');

const STORE_IF_CURRENT = [
  'if redis.call("GET", KEYS[1]) ~= ARGV[1] then return 0 end',
  'redis.call("SET", KEYS[1], ARGV[2], "EX", ARGV[3])',
  'return 1',
].join('\n');

const getUserId = (req) => req.user?.id;

const getRoute = (req) => req.originalUrl || req.path || '/';

const logCacheEvent = (event, req, extra = {}) => {
  const userId = getUserId(req) || 'anonymous';
  const route = getRoute(req);
  const timestamp = new Date().toISOString();
  const details = extra.details ? ` ${extra.details}` : '';
  logger.info(`[CACHE ${event}] user=${userId} route=${route} ttl=${CACHE_TTL_SECONDS} timestamp=${timestamp}${details}`);
};

const isCacheableNotesListRequest = (req) => {
  if (req.method !== 'GET') return false;
  const routePath = req.path || '';
  return routePath === '/notes' || routePath === '/notes/';
};

const getCacheKey = (req) => {
  const userId = getUserId(req);
  return userId ? `notes:user:${userId}` : null;
};

const cacheNotesListMiddleware = async (req, res, next) => {
  if (!isCacheableNotesListRequest(req)) return next();

  const cacheKey = getCacheKey(req);  
  if (!cacheKey) return next();

  try {
    const cachedValue = await redisClient.eval(READ_OR_MARK_MISS, {
      keys: [cacheKey],
      arguments: ['miss:' + randomUUID(), String(CACHE_TTL_SECONDS)],
    });

    if (!cachedValue.startsWith('miss:')) {
      const payload = JSON.parse(cachedValue);
      logCacheEvent('HIT', req);
      return res.status(200).json(payload);
    }

    logCacheEvent('MISS', req);
    req.cacheKey = cacheKey;
    req.cacheMarker = cachedValue;
    return next();
  } catch (error) {
    logger.warn(`Redis cache unavailable for notes list request: ${error.message}`);
    return next();
  }
};

const storeNotesListInCache = async (req, payload) => {
  if (!req.cacheMarker || !req.cacheKey) return;

  try {
    const stored = await redisClient.eval(STORE_IF_CURRENT, {
      keys: [req.cacheKey],
      arguments: [req.cacheMarker, JSON.stringify(payload), String(CACHE_TTL_SECONDS)],
    });
    if (stored) logCacheEvent('STORE', req);
  } catch (error) {
    logger.warn(`Unable to store notes list in cache: ${error.message}`);
  }
};

const invalidateUserCache = async (req) => {
  const cacheKey = getCacheKey(req);
  if (!cacheKey) return;

  try {
    await redisClient.del(cacheKey);
    logCacheEvent('INVALIDATE', req);
  } catch (error) {
    logger.warn(`Unable to invalidate notes cache: ${error.message}`);
  }
};

const forwardToNotesService = async (req, res, next, options = {}) => {
  const { shouldCache = false, shouldInvalidate = false, download = false } = options;
  const notesServiceUrl = process.env.NOTES_SERVICE_URL || 'http://localhost:5002';

  try {
    const headers = { authorization: req.headers.authorization };
    if (req.headers['content-type']) headers['content-type'] = req.headers['content-type'];

    const response = await axios({
      method: req.method,
      url: `${notesServiceUrl}${req.originalUrl}`,
      headers,
      data: req.method !== 'GET' && req.method !== 'HEAD' ? req.body : undefined,
      validateStatus: () => true,
      timeout: UPSTREAM_TIMEOUT_MS,
      maxRedirects: 0,
      responseType: download ? 'arraybuffer' : 'json',
    });

    if (res.headersSent) return;

    if (download) {
      const contentType = response.headers['content-type'];
      const disposition = response.headers['content-disposition'];
      if (contentType) res.set('Content-Type', contentType);
      if (disposition) res.set('Content-Disposition', disposition);
      return res.status(response.status).send(response.data);
    }

    if (response.status >= 200 && response.status < 300) {
      if (shouldCache) await storeNotesListInCache(req, response.data);
      if (shouldInvalidate) await invalidateUserCache(req);
    }

    return res.status(response.status).json(response.data);
  } catch (error) {
    logger.error(`Gateway failed to forward notes request: ${error.message}`);
    if (!res.headersSent) {
      const timedOut = error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT';
      return res.status(timedOut ? 504 : 502).json({
        success: false,
        error: timedOut ? 'Notes service timed out' : 'Bad gateway',
      });
    }
  }
};

module.exports = {
  cacheNotesListMiddleware,
  forwardToNotesService,
};
