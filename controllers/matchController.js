const prisma = require('../config/db');
const { success, error } = require('../utils/response');
const logger = require('../utils/logger');

// GET /api/matches?page=1&limit=10&game=&status=
const getMatches = async (req, res, next) => {
  try {
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 10;
    const skip = (page - 1) * limit;
    const { game, status } = req.query;

    const where = {};
    if (game) where.game = { contains: game };
    if (status) where.status = status;

    const [matches, total] = await Promise.all([
      prisma.match.findMany({
        where,
        skip,
        take: limit,
        orderBy: { match_start_time: 'asc' },
        select: {
          id: true,
          title: true,
          game: true,
          entry_fee: true,
          prize_pool: true,
          prize_distribution: true,
          max_slots: true,
          filled_slots: true,
          status: true,
          match_start_time: true,
          map: true,
          match_type: true,
          createdAt: true,
          room_id: false,
          room_password: false,
        },
      }),
      prisma.match.count({ where }),
    ]);

    // Enrich matches with room access info and user's join status
    const now = new Date();
    const enrichedMatches = await Promise.all(
      matches.map(async (match) => {
        const fiveMinBefore = new Date(match.match_start_time.getTime() - 5 * 60 * 1000);
        const canAccessRoom = match.room_released || now >= fiveMinBefore;

        let roomInfo = null;
        let isJoined = false;

        if (req.user) {
          const participant = await prisma.participant.findUnique({
            where: { user_id_match_id: { user_id: req.user.id, match_id: match.id } },
          });
          isJoined = !!participant;

          if (isJoined && canAccessRoom) {
            const fullMatch = await prisma.match.findUnique({
              where: { id: match.id },
              select: { room_id: true, room_password: true },
            });
            roomInfo = { room_id: fullMatch.room_id, room_password: fullMatch.room_password };
          }
        }

        return { ...match, canAccessRoom: isJoined ? canAccessRoom : false, roomInfo, isJoined };
      })
    );

    return success(res, {
      matches: enrichedMatches,
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    });
  } catch (err) {
    next(err);
  }
};

// GET /api/matches/:id
const getMatchById = async (req, res, next) => {
  try {
    const matchId = parseInt(req.params.id);
    const match = await prisma.match.findUnique({ where: { id: matchId } });

    if (!match) return error(res, 'Match not found', 404, 'NOT_FOUND');

    const now = new Date();
    const fiveMinBefore = new Date(match.match_start_time.getTime() - 5 * 60 * 1000);
    const canAccessRoom = match.room_released || now >= fiveMinBefore;

    let isJoined = false;
    let roomInfo = null;

    if (req.user) {
      const participant = await prisma.participant.findUnique({
        where: { user_id_match_id: { user_id: req.user.id, match_id: matchId } },
      });
      isJoined = !!participant;
      if (isJoined && canAccessRoom) {
        roomInfo = { room_id: match.room_id, room_password: match.room_password };
      }
    }

    const { room_id, room_password, ...matchData } = match;

    return success(res, { match: { ...matchData, isJoined, canAccessRoom: isJoined ? canAccessRoom : false, roomInfo } });
  } catch (err) {
    next(err);
  }
};

// POST /api/matches/join
const joinMatch = async (req, res, next) => {
  try {
    const { match_id } = req.body;
    const userId = req.user.id;

    if (!match_id) return error(res, 'match_id is required', 400, 'VALIDATION_ERROR');

    const matchId = parseInt(match_id);

    await prisma.$transaction(async (tx) => {
      // Lock & fetch match
      const match = await tx.match.findUnique({ where: { id: matchId } });

      if (!match) throw Object.assign(new Error('Match not found'), { statusCode: 404, code: 'NOT_FOUND' });

      if (match.status !== 'upcoming') {
        throw Object.assign(new Error('Match is not open for registration'), { statusCode: 400, code: 'MATCH_NOT_OPEN' });
      }

      if (match.filled_slots >= match.max_slots) {
        throw Object.assign(new Error('Match is full'), { statusCode: 400, code: 'MATCH_FULL' });
      }

      // Check duplicate
      const existing = await tx.participant.findUnique({
        where: { user_id_match_id: { user_id: userId, match_id: matchId } },
      });

      if (existing) {
        throw Object.assign(new Error('You have already joined this match'), { statusCode: 409, code: 'ALREADY_JOINED' });
      }

      // Check wallet
      const user = await tx.user.findUnique({ where: { id: userId } });

      if (user.wallet < match.entry_fee) {
        throw Object.assign(
          new Error(`Insufficient wallet balance. Required: ₹${match.entry_fee}, Available: ₹${user.wallet}`),
          { statusCode: 400, code: 'INSUFFICIENT_BALANCE' }
        );
      }

      // Deduct wallet
      await tx.user.update({
        where: { id: userId },
        data: { wallet: { decrement: match.entry_fee } },
      });

      // Create participant
      await tx.participant.create({
        data: { user_id: userId, match_id: matchId },
      });

      // Increment filled slots
      await tx.match.update({
        where: { id: matchId },
        data: { filled_slots: { increment: 1 } },
      });

      // Record transaction
      await tx.transaction.create({
        data: {
          user_id: userId,
          type: 'debit',
          amount: match.entry_fee,
          description: `Entry fee for match: ${match.title}`,
          match_id: matchId,
        },
      });
    });

    logger.info(`User ${userId} joined match ${matchId}`);

    const updatedUser = await prisma.user.findUnique({
      where: { id: userId },
      select: { wallet: true },
    });

    return success(res, { wallet: updatedUser.wallet }, 'Successfully joined the match!', 201);
  } catch (err) {
    if (err.statusCode) {
      return error(res, err.message, err.statusCode, err.code);
    }
    next(err);
  }
};

// GET /api/matches/:id/results - Public: player history, rank, kills, prize
const getMatchResults = async (req, res, next) => {
  try {
    const matchId = parseInt(req.params.id);

    const match = await prisma.match.findUnique({ where: { id: matchId }, select: { id: true, status: true, title: true } });
    if (!match) return error(res, 'Match not found', 404, 'NOT_FOUND');

    const participants = await prisma.participant.findMany({
      where: { match_id: matchId },
      include: {
        user: { select: { id: true, username: true, email: true } },
      },
      orderBy: [
        { rank: 'asc' },
        { kills: 'desc' },
        { joined_at: 'asc' },
      ],
    });

    return success(res, { participants, matchStatus: match.status });
  } catch (err) {
    next(err);
  }
};

module.exports = { getMatches, getMatchById, getMatchResults, joinMatch };
