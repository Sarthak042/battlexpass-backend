const express = require('express');
const router = express.Router();
const { getMatches, getMatchById, getMatchResults, joinMatch } = require('../controllers/matchController');
const { verifyToken } = require('../middleware/auth');
const { joinLimiter } = require('../middleware/rateLimiter');

// Optional auth helper
const optionalAuth = (req, res, next) => {
  const authHeader = req.headers['authorization'];
  if (authHeader) {
    const jwt = require('jsonwebtoken');
    const token = authHeader.split(' ')[1];
    try {
      req.user = jwt.verify(token, process.env.JWT_SECRET);
    } catch {}
  }
  next();
};

// Public with optional auth
router.get('/', optionalAuth, getMatches);

// ⚠️  Specific routes MUST come before /:id wildcard
// Join match (requires auth)
router.post('/join', verifyToken, joinLimiter, joinMatch);

// Match results / player history (public) — must be before /:id
router.get('/:id/results', getMatchResults);

// Match detail with optional auth
router.get('/:id', optionalAuth, getMatchById);

module.exports = router;
