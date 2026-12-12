const jwt = require('jsonwebtoken');
const AppError = require('../utils/appError');

const validateJwt = (req, res, next) => {
  const match = /^Bearer\s+(\S+)$/i.exec(req.headers.authorization || '');
  if (!match) {
    return next(new AppError(401, 'Not authorized, token missing')); 
  }

  try {
    const decoded = jwt.verify(match[1], process.env.JWT_SECRET, { algorithms: ['HS256'] });
    if (typeof decoded.id !== 'string' || !/^[a-f0-9]{24}$/i.test(decoded.id) ||
        typeof decoded.email !== 'string' || !decoded.email) {
      return next(new AppError(401, 'Invalid token identity'));
    }
    req.user = {
      id: decoded.id,
      email: decoded.email,
      role: decoded.role || 'user',
    };
    next();
  } catch (error) {
    if (error.name === 'JsonWebTokenError') {
      return next(new AppError(401, 'Invalid token'));
    }
    if (error.name === 'TokenExpiredError') {
      return next(new AppError(401, 'Token expired'));
    }
    next(new AppError(401, 'Authentication failed'));
  }
};

module.exports = { validateJwt };
