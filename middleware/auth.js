const jwt = require('jsonwebtoken');
const { error } = require('../utils/response');

const verifyToken = (req, res, next) => {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1]; // Bearer <token>

  if (!token) {
    return error(res, 'Access token required', 401, 'NO_TOKEN');
  }

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    req.user = decoded;
    next();
  } catch (err) {
    if (err.name === 'TokenExpiredError') {
      return error(res, 'Token has expired', 401, 'TOKEN_EXPIRED');
    }
    return error(res, 'Invalid token', 401, 'INVALID_TOKEN');
  }
};

const verifyAdmin = (req, res, next) => {
  if (!req.user) {
    return error(res, 'Authentication required', 401, 'NO_AUTH');
  }
  if (req.user.role !== 'admin') {
    return error(res, 'Admin access required', 403, 'FORBIDDEN');
  }
  next();
};

module.exports = { verifyToken, verifyAdmin };
