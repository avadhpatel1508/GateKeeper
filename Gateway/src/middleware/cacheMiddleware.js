const axios = require('axios');
const redisClient = require('../config/redis');
const logger = require('../config/logger');

const CACHE_TTL_SECONDS = 300;

const getUserId = (req) => req.user?.id || req.user?._id || req.headers['x-user-id'];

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
    const cachedValue = await redisClient.get(cacheKey);

    if (cachedValue !== null) {
      logCacheEvent('HIT', req);
      return res.status(200).json(JSON.parse(cachedValue));
    }

    logCacheEvent('MISS', req);
    req.cacheKey = cacheKey;
    req.cacheEnabled = true;
    return next();
  } catch (error) {
    logger.warn(`Redis cache unavailable for notes list request: ${error.message}`);
    req.cacheEnabled = false;
    return next();
  }
};

const storeNotesListInCache = async (req, payload) => {
  if (!req.cacheEnabled || !req.cacheKey) return;

  try {
    await redisClient.setEx(req.cacheKey, CACHE_TTL_SECONDS, JSON.stringify(payload));
    logCacheEvent('STORE', req);
  } catch (error) {
    logger.warn(`Unable to store notes list in cache: ${error.message}`);
  }
};

const invalidateUserCache = async (req) => {
  const userId = getUserId(req);
  if (!userId) return;

  try {
    const listKey = `notes:user:${userId}`;
    const detailPattern = `note:user:${userId}:*`;
    const matchingKeys = await redisClient.keys(detailPattern);
    const keysToDelete = [listKey, ...matchingKeys];

    if (keysToDelete.length > 0) {
      await redisClient.del(keysToDelete);
    }

    logCacheEvent('INVALIDATE', req, { details: `keys=${keysToDelete.join(',')}` });
  } catch (error) {
    logger.warn(`Unable to invalidate notes cache: ${error.message}`);
  }
};

const forwardToNotesService = async (req, res, next, options = {}) => {
  const { shouldCache = false, shouldInvalidate = false } = options;
  const notesServiceUrl = process.env.NOTES_SERVICE_URL || 'http://localhost:5002';

  try {
    const headers = {
      'content-type': req.headers['content-type'] || 'application/json',
      'x-user-id': req.user?.id || req.user?._id || req.headers['x-user-id'] || '',
      'x-user-email': req.user?.email || req.headers['x-user-email'] || '',
      'x-user-role': req.user?.role || req.headers['x-user-role'] || 'user',
    };

    if (req.headers.authorization) {
      headers.authorization = req.headers.authorization;
    }

    const response = await axios({
      method: req.method,
      url: `${notesServiceUrl}${req.originalUrl}`,
      headers,
      data: req.method !== 'GET' && req.method !== 'HEAD' ? req.body : undefined,
      validateStatus: () => true,
    });

    if (res.headersSent) return;

    if (response.status >= 200 && response.status < 300) {
      if (shouldCache && req.cacheEnabled && req.cacheKey) {
        await storeNotesListInCache(req, response.data);
      }

      if (shouldInvalidate) {
        await invalidateUserCache(req);
      }

      return res.status(response.status).json(response.data);
    }

    return res.status(response.status).json(response.data);
  } catch (error) {
    logger.error(`Gateway failed to forward notes request: ${error.message}`);
    if (!res.headersSent) {
      return res.status(502).json({ success: false, error: 'Bad gateway' });
    }
  }
};

module.exports = {
  cacheNotesListMiddleware,
  forwardToNotesService,
};
