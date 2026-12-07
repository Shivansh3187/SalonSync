const express = require('express');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const helmet = require('helmet');
const { rateLimit } = require('express-rate-limit');
const swagger = require('swagger-ui-express');
const { mongoose } = require('./db');
const { config } = require('./config');
const { ensure, log } = require('./http');
const auth = require('./auth');
const catalog = require('./catalog');
const appointments = require('./appointments');
const payments = require('./payments');
function createApp() {
  const app = express();
  app.disable('x-powered-by');
  if (process.env.TRUST_PROXY === '1') app.set('trust proxy', 1);
  app.use(
    helmet({
      contentSecurityPolicy: { directives: { 'script-src': ["'self'", "'unsafe-inline'"] } },
    }),
  );
  app.use(cors({ origin: config.origin, credentials: true }));
  app.get('/health/live', (_req, res) => res.json({ status: 'up' }));
  app.get('/health/ready', async (_req, res) => {
    try {
      await mongoose.connection.db.admin().ping();
      res.json({ status: 'ready' });
    } catch {
      res.status(503).json({ status: 'unavailable' });
    }
  });
  app.use(
    '/api',
    rateLimit({ windowMs: 60000, limit: 300, standardHeaders: 'draft-7', legacyHeaders: false }),
  );
  app.post(
    '/api/v1/payments/webhook',
    express.raw({ type: 'application/json', limit: '128kb' }),
    payments.webhook,
  );
  app.use(express.json({ limit: '48kb' }), cookieParser());
  app.use((req, res, next) => {
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
      ensure(!req.headers.origin || req.headers.origin === config.origin, 403, 'Origin denied');
      ensure(req.headers['sec-fetch-site'] !== 'cross-site', 403, 'Cross-site request denied');
      ensure(req.is('application/json'), 415, 'JSON request required');
    }
    next();
  });
  const limiter = rateLimit({
    windowMs: 15 * 60000,
    limit: 40,
    skipSuccessfulRequests: true,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
  });
  app.use(['/api/v1/auth/login', '/api/v1/auth/register'], limiter);
  app.use('/api/v1/auth', auth.router);
  app.use('/api/v1', catalog.router, appointments.router, payments.router);
  const spec = require('../docs/openapi.json');
  app.get('/openapi.json', (_req, res) => res.json(spec));
  app.use('/docs', swagger.serve, swagger.setup(spec));
  app.use((_req, res) => res.status(404).json({ error: 'Resource unavailable' }));
  app.use((err, req, res, _next) => {
    if (err.name === 'ZodError')
      return res
        .status(422)
        .json({
          error: err.issues
            .map((i) => [i.path.join('.'), i.message].filter(Boolean).join(' · '))
            .join(', '),
        });
    if (err.code === 11000)
      return res.status(409).json({ error: 'This time or record is already taken' });
    const status = err.status || (err.name === 'CastError' ? 422 : 500);
    if (status >= 500)
      log('request.error', { method: req.method, path: req.path, error: err.message });
    res
      .status(status)
      .json({ error: status >= 500 ? 'Service temporarily unavailable' : err.message });
  });
  return app;
}
module.exports = { createApp };
