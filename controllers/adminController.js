const prisma = require('../config/db');
const { success, error } = require('../utils/response');
const logger = require('../utils/logger');

// POST /api/admin/create-match
const createMatch = async (req, res, next) => {
  try {
    const {
      title, game, entry_fee, prize_pool, prize_distribution,
      max_slots, match_start_time, room_id, room_password, map, match_type,
    } = req.body;

    if (!title || !game || !max_slots || !match_start_time) {
      return error(res, 'title, game, max_slots, and match_start_time are required', 400, 'VALIDATION_ERROR');
    }

    const match = await prisma.match.create({
      data: {
        title,
        game,
        entry_fee: parseFloat(entry_fee) || 0,
        prize_pool: parseFloat(prize_pool) || 0,
        prize_distribution: prize_distribution || null,
        max_slots: parseInt(max_slots),
        match_start_time: new Date(match_start_time),
        room_id: room_id || null,
        room_password: room_password || null,
        map: map || null,
        match_type: match_type || null,
      },
    });

    logger.info(`Admin created match: ${title} (ID: ${match.id})`);

    return success(res, { match }, 'Match created successfully', 201);
  } catch (err) {
    next(err);
  }
};

// POST /api/admin/release-room
const releaseRoom = async (req, res, next) => {
  try {
    const { match_id } = req.body;

    if (!match_id) return error(res, 'match_id is required', 400, 'VALIDATION_ERROR');

    const match = await prisma.match.update({
      where: { id: parseInt(match_id) },
      data: { room_released: true, status: 'live' },
    });

    logger.info(`Room released for match: ${match.title} (ID: ${match.id})`);

    return success(res, { match }, 'Room released successfully');
  } catch (err) {
    next(err);
  }
};

// POST /api/admin/upload-results
const uploadResults = async (req, res, next) => {
  try {
    const { match_id, results } = req.body;
    // results: [{ user_id, rank, kills, prize_won }]

    if (!match_id || !results || !Array.isArray(results)) {
      return error(res, 'match_id and results array are required', 400, 'VALIDATION_ERROR');
    }

    const matchId = parseInt(match_id);

    await prisma.$transaction(async (tx) => {
      const match = await tx.match.findUnique({ where: { id: matchId } });
      if (!match) throw Object.assign(new Error('Match not found'), { statusCode: 404, code: 'NOT_FOUND' });

      for (const result of results) {
        const { user_id, rank, kills, prize_won } = result;

        // Update participant
        await tx.participant.updateMany({
          where: { user_id: parseInt(user_id), match_id: matchId },
          data: {
            rank: rank ? parseInt(rank) : null,
            kills: kills ? parseInt(kills) : null,
            prize_won: parseFloat(prize_won) || 0,
          },
        });

        // Credit prize to user wallet
        if (prize_won && parseFloat(prize_won) > 0) {
          await tx.user.update({
            where: { id: parseInt(user_id) },
            data: { wallet: { increment: parseFloat(prize_won) } },
          });

          await tx.transaction.create({
            data: {
              user_id: parseInt(user_id),
              type: 'credit',
              amount: parseFloat(prize_won),
              description: `Prize from match: ${match.title} (Rank: ${rank})`,
              match_id: matchId,
            },
          });
        }
      }

      // Mark match completed
      await tx.match.update({
        where: { id: matchId },
        data: { status: 'completed' },
      });
    });

    logger.info(`Results uploaded for match ${matchId}`);

    return success(res, null, 'Results uploaded and prizes distributed');
  } catch (err) {
    if (err.statusCode) return error(res, err.message, err.statusCode, err.code);
    next(err);
  }
};

// GET /api/admin/participants?match_id=
const getParticipants = async (req, res, next) => {
  try {
    const { match_id } = req.query;

    const where = {};
    if (match_id) where.match_id = parseInt(match_id);

    const participants = await prisma.participant.findMany({
      where,
      include: {
        user: { select: { id: true, username: true, email: true, wallet: true } },
        match: { select: { id: true, title: true, game: true, match_start_time: true } },
      },
      orderBy: { joined_at: 'desc' },
    });

    return success(res, { participants, total: participants.length });
  } catch (err) {
    next(err);
  }
};

// GET /api/admin/matches
const getAllMatchesAdmin = async (req, res, next) => {
  try {
    const matches = await prisma.match.findMany({
      orderBy: { createdAt: 'desc' },
      include: { _count: { select: { participants: true } } },
    });
    return success(res, { matches });
  } catch (err) {
    next(err);
  }
};

// GET /api/admin/stats
const getAdminStats = async (req, res, next) => {
  try {
    const [totalUsers, totalMatches, totalParticipants, totalRevenue] = await Promise.all([
      prisma.user.count(),
      prisma.match.count(),
      prisma.participant.count(),
      prisma.transaction.aggregate({
        where: { type: 'debit' },
        _sum: { amount: true },
      }),
    ]);

    return success(res, {
      totalUsers,
      totalMatches,
      totalParticipants,
      totalRevenue: totalRevenue._sum.amount || 0,
    });
  } catch (err) {
    next(err);
  }
};

// GET /api/admin/users
const getAllUsers = async (req, res, next) => {
  try {
    const users = await prisma.user.findMany({
      select: { id: true, username: true, email: true, role: true, wallet: true, createdAt: true },
      orderBy: { createdAt: 'desc' },
    });
    return success(res, { users });
  } catch (err) {
    next(err);
  }
};

// POST /api/admin/update-match-status
const updateMatchStatus = async (req, res, next) => {
  try {
    const { match_id, status } = req.body;
    const validStatuses = ['upcoming', 'live', 'completed', 'cancelled'];
    if (!match_id || !validStatuses.includes(status)) {
      return error(res, 'Valid match_id and status are required', 400, 'VALIDATION_ERROR');
    }
    const match = await prisma.match.update({ where: { id: parseInt(match_id) }, data: { status } });
    return success(res, { match }, 'Match status updated');
  } catch (err) {
    next(err);
  }
};

// PUT /api/admin/matches/:id — full match update
const updateMatch = async (req, res, next) => {
  try {
    const matchId = parseInt(req.params.id);
    const {
      title, game, entry_fee, prize_pool, prize_distribution,
      max_slots, match_start_time, room_id, room_password,
      map, match_type, status,
    } = req.body;

    const validStatuses = ['upcoming', 'live', 'completed', 'cancelled'];

    const match = await prisma.match.update({
      where: { id: matchId },
      data: {
        ...(title            && { title }),
        ...(game             && { game }),
        ...(match_type       && { match_type }),
        ...(map  !== undefined && { map: map || null }),
        ...(entry_fee !== undefined && { entry_fee: parseFloat(entry_fee) || 0 }),
        ...(prize_pool !== undefined && { prize_pool: parseFloat(prize_pool) || 0 }),
        ...(prize_distribution !== undefined && { prize_distribution: prize_distribution || null }),
        ...(max_slots        && { max_slots: parseInt(max_slots) }),
        ...(match_start_time && { match_start_time: new Date(match_start_time) }),
        ...(room_id !== undefined && { room_id: room_id ? room_id.trim() : null }),
        ...(room_password !== undefined && { room_password: room_password ? room_password.trim() : null }),
        ...(status && validStatuses.includes(status) && { status }),
      },
    });

    logger.info(`Admin updated match: ${match.title} (ID: ${matchId})`);

    return success(res, { match }, 'Match updated successfully');
  } catch (err) {
    next(err);
  }
};

// POST /api/admin/set-room  — set room ID/password for a match (without releasing yet)
const setRoom = async (req, res, next) => {
  try {
    const { match_id, room_id, room_password } = req.body;

    if (!match_id) return error(res, 'match_id is required', 400, 'VALIDATION_ERROR');
    if (!room_id)  return error(res, 'room_id is required', 400, 'VALIDATION_ERROR');

    const match = await prisma.match.update({
      where: { id: parseInt(match_id) },
      data: {
        room_id: room_id.trim(),
        room_password: room_password ? room_password.trim() : null,
      },
    });

    logger.info(`Room set for match: ${match.title} (ID: ${match.id}) — Room: ${room_id}`);

    return success(res, { match }, 'Room ID & password saved successfully');
  } catch (err) {
    next(err);
  }
};

module.exports = { createMatch, releaseRoom, setRoom, updateMatch, uploadResults, getParticipants, getAllMatchesAdmin, getAdminStats, getAllUsers, updateMatchStatus };


