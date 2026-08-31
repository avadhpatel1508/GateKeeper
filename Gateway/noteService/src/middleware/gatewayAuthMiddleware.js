const jwt = require('jsonwebtoken');
const AppError = require('../utils/appError');

const trustGatewayUser = (req, res, next) => {
  const userId = req.headers['x-user-id'];
  const userEmail = req.headers['x-user-email'];
  const userRole = req.headers['x-user-role'];

  if (userId && userEmail) {
    req.user = {
      id: userId,
      _id: userId,
      email: userEmail,
      role: userRole || 'user',
    };
    return next();
  }

  // Fallback: Check if Authorization header with Bearer JWT is passed directly
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.split(' ')[1];
    try {
      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      req.user = {
        id: decoded.id,
        _id: decoded.id,
        email: decoded.email,
        role: decoded.role || 'user',
      };
      return next();
    } catch (err) {
      return next(new AppError(401, 'Invalid or expired token'));
    }
  }

  return next(new AppError(401, 'Missing gateway authentication headers'));
};

module.exports = { trustGatewayUser };
