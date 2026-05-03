require('dotenv').config();
const express = require('express');
const cors = require('cors');
const morgan = require('morgan');
const fs = require('fs');
const path = require('path');

const authRoutes = require('./routes/auth');
const matchRoutes = require('./routes/matches');
const walletRoutes = require('./routes/wallet');
const adminRoutes = require('./routes/admin');
const paymentRoutes = require('./routes/payment');
const errorHandler = require('./middleware/errorHandler');
const { defaultLimiter } = require('./middleware/rateLimiter');
const logger = require('./utils/logger');

// Ensure logs directory exists
const logsDir = path.join(__dirname, 'logs');
if (!fs.existsSync(logsDir)) fs.mkdirSync(logsDir);

const app = express();
const PORT = process.env.PORT || 5000;

// ─── CORS ──────────────────────────────────────────────────────────────────────
const ALLOWED_ORIGINS = [
  // Localhost dev
  'http://localhost:5173',
  'http://localhost:3000',
  // Production — set FRONTEND_URL in Render env vars to your Vercel URL
  ...(process.env.FRONTEND_URL ? [process.env.FRONTEND_URL] : []),
];

const corsOptions = {
  origin: (origin, callback) => {
    // Allow requests with no origin (mobile apps, curl, Postman)
    if (!origin) return callback(null, true);
    // Allow any vercel.app, netlify.app, or railway.app subdomain automatically
    const isAutoAllowed =
      /\.vercel\.app$/.test(origin) ||
      /\.netlify\.app$/.test(origin) ||
      /\.railway\.app$/.test(origin) ||
      /\.up\.railway\.app$/.test(origin);
    if (isAutoAllowed || ALLOWED_ORIGINS.includes(origin)) {
      callback(null, true);
    } else {
      callback(new Error(`CORS: origin ${origin} not allowed`));
    }
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
};
app.use(cors(corsOptions));


// ─── BODY PARSING ──────────────────────────────────────────────────────────────
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

// ─── HTTP LOGGING ──────────────────────────────────────────────────────────────
app.use(
  morgan(':method :url :status :res[content-length] - :response-time ms', {
    stream: { write: (msg) => logger.info(msg.trim()) },
  })
);

// ─── RATE LIMITING ─────────────────────────────────────────────────────────────
app.use('/api', defaultLimiter);

// ─── HEALTH CHECK ──────────────────────────────────────────────────────────────
app.get('/health', (req, res) => {
  res.json({ success: true, message: 'Server is running', timestamp: new Date().toISOString() });
});

// ─── LEADERBOARD ───────────────────────────────────────────────────────────────
const prisma = require('./config/db');
app.get('/api/leaderboard', async (req, res, next) => {
  try {
    const leaderboard = await prisma.participant.groupBy({
      by: ['user_id'],
      _sum: { kills: true, prize_won: true },
      _count: { match_id: true },
      orderBy: { _sum: { prize_won: 'desc' } },
      take: 50,
    });

    const userIds = leaderboard.map((l) => l.user_id);
    const users = await prisma.user.findMany({
      where: { id: { in: userIds } },
      select: { id: true, username: true },
    });

    const userMap = Object.fromEntries(users.map((u) => [u.id, u.username]));

    const enriched = leaderboard.map((entry, idx) => ({
      rank: idx + 1,
      user_id: entry.user_id,
      username: userMap[entry.user_id] || 'Unknown',
      total_kills: entry._sum.kills || 0,
      total_prize: entry._sum.prize_won || 0,
      matches_played: entry._count.match_id,
    }));

    res.json({ success: true, data: { leaderboard: enriched } });
  } catch (err) {
    next(err);
  }
});

// ─── ROUTES ────────────────────────────────────────────────────────────────────
app.use('/api/auth', authRoutes);
app.use('/api/matches', matchRoutes);
app.use('/api/wallet', walletRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/payment', paymentRoutes);

// ─── 404 HANDLER ───────────────────────────────────────────────────────────────
app.use((req, res) => {
  res.status(404).json({ success: false, error: 'Route not found', code: 'NOT_FOUND' });
});

// ─── GLOBAL ERROR HANDLER ──────────────────────────────────────────────────────
app.use(errorHandler);

// ─── START ─────────────────────────────────────────────────────────────────────
app.listen(PORT, () => {
  logger.info(`🚀 Server running on http://localhost:${PORT} [${process.env.NODE_ENV || 'development'}]`);
});

module.exports = app;
