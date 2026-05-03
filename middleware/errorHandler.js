const logger = require('../utils/logger');

const errorHandler = (err, req, res, next) => {
  logger.error(`${err.message}`, { stack: err.stack, path: req.path, method: req.method });

  // Prisma specific errors
  if (err.code === 'P2002') {
    return res.status(409).json({
      success: false,
      error: 'A record with this data already exists',
      code: 'DUPLICATE_ENTRY',
    });
  }

  if (err.code === 'P2025') {
    return res.status(404).json({
      success: false,
      error: 'Record not found',
      code: 'NOT_FOUND',
    });
  }

  if (err.code === 'P2003') {
    return res.status(400).json({
      success: false,
      error: 'Related record not found',
      code: 'FOREIGN_KEY_VIOLATION',
    });
  }

  const statusCode = err.statusCode || 500;
  const message = err.message || 'Internal Server Error';
  const code = err.code || 'INTERNAL_ERROR';

  return res.status(statusCode).json({
    success: false,
    error: message,
    code,
  });
};

module.exports = errorHandler;
