const logger = require('../config/logger');

const errorHandler = (err, req, res, next) => {
  if (res.headersSent) {
    return next(err);
  }

  err.statusCode = err.statusCode || 500;
  err.status = err.status || 'error';

  logger.error(`${err.statusCode} ${err.message}`);

  if (process.env.NODE_ENV === 'development') {
    return res.status(err.statusCode).json({
      success: false,
      error: err.message,
      stack: err.stack,
    });
  }

  return res.status(err.statusCode).json({
    success: false,
    error: err.message || 'Internal Server Error',
  });
};

module.exports = { errorHandler };
