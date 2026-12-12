const express = require('express');
const { createProxyMiddleware, fixRequestBody } = require('http-proxy-middleware');
const { validateJwt } = require('../middleware/jwtMiddleware');
const { rateLimiter } = require('../middleware/rateLimiter');
const { cacheNotesListMiddleware, forwardToNotesService } = require('../middleware/cacheMiddleware');

const router = express.Router();
const parseAuthBody = express.json();
const parseNoteBody = express.json({ limit: '12mb' });

const AUTH_SERVICE_URL = process.env.AUTH_SERVICE_URL || 'http://localhost:5001';

const proxyOptions = (target, rewriteFrom, rewriteTo) => ({
  target,
  changeOrigin: true,
  proxyTimeout: 10000,
  pathRewrite: {
    [rewriteFrom]: rewriteTo,
  },
  on: {
    proxyReq: (proxyReq, req, res) => {
      if (!proxyReq.headersSent) {
        proxyReq.setHeader('X-Forwarded-For', req.ip || '');
        proxyReq.setHeader('X-Forwarded-Proto', req.protocol || 'http');
        proxyReq.removeHeader('X-User-Id');
        proxyReq.removeHeader('X-User-Email');
        proxyReq.removeHeader('X-User-Role');
      }
      fixRequestBody(proxyReq, req);
    },
    error: (err, req, res) => {
      if (!res.headersSent) {
        res.status(502).json({ success: false, error: 'Bad gateway' });
      }
    },
  },
});

router.post(
  '/auth/register',
  rateLimiter,
  parseAuthBody,
  createProxyMiddleware(proxyOptions(AUTH_SERVICE_URL, '^/auth/register', '/api/auth/register'))
);
router.post(
  '/auth/login',
  rateLimiter,
  parseAuthBody,
  createProxyMiddleware(proxyOptions(AUTH_SERVICE_URL, '^/auth/login', '/api/auth/login'))
);
router.get(
  '/auth/profile',
  validateJwt,
  rateLimiter,
  createProxyMiddleware(proxyOptions(AUTH_SERVICE_URL, '^/auth/profile', '/api/auth/profile'))
);

router.get('/notes', validateJwt, rateLimiter, cacheNotesListMiddleware, (req, res, next) => forwardToNotesService(req, res, next, { shouldCache: true }));
router.get('/notes/trash', validateJwt, rateLimiter, (req, res, next) => forwardToNotesService(req, res, next));
router.get('/notes/trash/:id/pdf', validateJwt, rateLimiter, (req, res, next) => forwardToNotesService(req, res, next, { download: true }));
router.post('/notes/trash/:id/restore', validateJwt, rateLimiter, (req, res, next) => forwardToNotesService(req, res, next, { shouldInvalidate: true }));
router.delete('/notes/trash/:id', validateJwt, rateLimiter, (req, res, next) => forwardToNotesService(req, res, next));
router.get('/notes/:id/pdf', validateJwt, rateLimiter, (req, res, next) => forwardToNotesService(req, res, next, { download: true }));
router.get('/notes/:id', validateJwt, rateLimiter, (req, res, next) => forwardToNotesService(req, res, next));
router.post('/notes', validateJwt, rateLimiter, parseNoteBody, (req, res, next) => forwardToNotesService(req, res, next, { shouldInvalidate: true }));
router.patch('/notes/:id', validateJwt, rateLimiter, parseNoteBody, (req, res, next) => forwardToNotesService(req, res, next, { shouldInvalidate: true }));
router.delete('/notes/:id', validateJwt, rateLimiter, (req, res, next) => forwardToNotesService(req, res, next, { shouldInvalidate: true }));

module.exports = router;
