const prisma = require('../config/db');
const { success, error } = require('../utils/response');

// GET /api/wallet
const getWallet = async (req, res, next) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user.id },
      select: { wallet: true },
    });
    return success(res, { balance: user.wallet });
  } catch (err) {
    next(err);
  }
};

// GET /api/transactions?page=1&limit=10
const getTransactions = async (req, res, next) => {
  try {
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 20;
    const skip = (page - 1) * limit;

    const [transactions, total] = await Promise.all([
      prisma.transaction.findMany({
        where: { user_id: req.user.id },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
        include: {
          user: { select: { username: true } },
        },
      }),
      prisma.transaction.count({ where: { user_id: req.user.id } }),
    ]);

    return success(res, {
      transactions,
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    });
  } catch (err) {
    next(err);
  }
};

module.exports = { getWallet, getTransactions };
