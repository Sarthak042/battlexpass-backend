const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const prisma = require('../config/db');
const { success, error } = require('../utils/response');
const logger = require('../utils/logger');

const register = async (req, res, next) => {
  try {
    const { username, email, password, role } = req.body;

    if (!username || !email || !password) {
      return error(res, 'Username, email, and password are required', 400, 'VALIDATION_ERROR');
    }

    if (password.length < 6) {
      return error(res, 'Password must be at least 6 characters', 400, 'WEAK_PASSWORD');
    }

    const existingUser = await prisma.user.findFirst({
      where: { OR: [{ email }, { username }] },
    });

    if (existingUser) {
      return error(res, 'Username or email already exists', 409, 'USER_EXISTS');
    }

    const hashedPassword = await bcrypt.hash(password, 12);

    const newUser = await prisma.user.create({
      data: {
        username,
        email,
        password: hashedPassword,
        role: role === 'admin' ? 'admin' : 'user',
        wallet: 500, // Welcome bonus
      },
    });

    const token = jwt.sign(
      { id: newUser.id, username: newUser.username, email: newUser.email, role: newUser.role },
      process.env.JWT_SECRET,
      { expiresIn: process.env.JWT_EXPIRES_IN || '7d' }
    );

    logger.info(`New user registered: ${username}`);

    return success(
      res,
      {
        token,
        user: {
          id: newUser.id,
          username: newUser.username,
          email: newUser.email,
          role: newUser.role,
          wallet: newUser.wallet,
        },
      },
      'Registration successful',
      201
    );
  } catch (err) {
    next(err);
  }
};

const login = async (req, res, next) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return error(res, 'Email and password are required', 400, 'VALIDATION_ERROR');
    }

    const user = await prisma.user.findUnique({ where: { email } });

    if (!user) {
      return error(res, 'Invalid credentials', 401, 'INVALID_CREDENTIALS');
    }

    const isValid = await bcrypt.compare(password, user.password);

    if (!isValid) {
      return error(res, 'Invalid credentials', 401, 'INVALID_CREDENTIALS');
    }

    const token = jwt.sign(
      { id: user.id, username: user.username, email: user.email, role: user.role },
      process.env.JWT_SECRET,
      { expiresIn: process.env.JWT_EXPIRES_IN || '7d' }
    );

    logger.info(`User logged in: ${user.username}`);

    return success(res, {
      token,
      user: {
        id: user.id,
        username: user.username,
        email: user.email,
        role: user.role,
        wallet: user.wallet,
      },
    });
  } catch (err) {
    next(err);
  }
};

const getMe = async (req, res, next) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user.id },
      select: { id: true, username: true, email: true, role: true, wallet: true, createdAt: true },
    });

    if (!user) return error(res, 'User not found', 404, 'NOT_FOUND');

    return success(res, { user });
  } catch (err) {
    next(err);
  }
};

module.exports = { register, login, getMe };
