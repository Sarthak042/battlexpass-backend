const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();
const { success, error } = require('../utils/response');

const sendResponse = (res, statusCode, isSuccess, data, message, code) => {
  if (isSuccess) {
    return success(res, data, message, statusCode);
  } else {
    return error(res, message, statusCode, code);
  }
};

// User: Submit a UTR for verification
exports.submitUTR = async (req, res, next) => {
  try {
    const { amount, utr_number } = req.body;
    const userId = req.user.id;

    if (!amount || amount <= 0) {
      return sendResponse(res, 400, false, null, 'Invalid amount');
    }
    
    if (!utr_number || utr_number.trim().length !== 12) {
      return sendResponse(res, 400, false, null, 'UTR must be exactly 12 digits', 'INVALID_UTR');
    }

    // Check for duplicate UTR globally
    const existingUtr = await prisma.paymentRequest.findUnique({
      where: { utr_number: utr_number.trim() },
    });
    if (existingUtr) {
      return sendResponse(res, 409, false, null, 'This UTR has already been submitted', 'DUPLICATE_UTR');
    }

    // Limit active pending requests to prevent spam
    const pendingCount = await prisma.paymentRequest.count({
      where: { user_id: userId, status: 'PENDING' },
    });
    
    if (pendingCount >= 3) {
      return sendResponse(res, 429, false, null, 'You have too many pending requests. Please wait for verification.', 'TOO_MANY_REQUESTS');
    }

    const request = await prisma.paymentRequest.create({
      data: {
        user_id: userId,
        amount: parseFloat(amount),
        utr_number: utr_number.trim(),
        status: 'PENDING',
      },
    });

    sendResponse(res, 201, true, { request }, 'Payment submitted successfully');
  } catch (err) {
    next(err);
  }
};

// User: Get their own requests
exports.getMyRequests = async (req, res, next) => {
  try {
    const requests = await prisma.paymentRequest.findMany({
      where: { user_id: req.user.id },
      orderBy: { createdAt: 'desc' },
      take: 20,
    });
    sendResponse(res, 200, true, { requests });
  } catch (err) {
    next(err);
  }
};

// Admin: Get all pending requests
exports.getPendingPayments = async (req, res, next) => {
  try {
    const pendingRequests = await prisma.paymentRequest.findMany({
      where: { status: 'PENDING' },
      include: {
        user: { select: { username: true, email: true } },
      },
      orderBy: { createdAt: 'asc' },
    });
    sendResponse(res, 200, true, { requests: pendingRequests });
  } catch (err) {
    next(err);
  }
};

// Admin: Verify payment (Approve/Reject)
exports.verifyPayment = async (req, res, next) => {
  try {
    const { requestId, status } = req.body; // status: 'APPROVED' | 'REJECTED'

    if (!['APPROVED', 'REJECTED'].includes(status)) {
      return sendResponse(res, 400, false, null, 'Invalid status');
    }

    // Use transaction to ensure data integrity during approval
    const result = await prisma.$transaction(async (tx) => {
      const request = await tx.paymentRequest.findUnique({
        where: { id: parseInt(requestId) },
        include: { user: true },
      });

      if (!request) {
        throw new Error('Request not found');
      }

      if (request.status !== 'PENDING') {
        throw new Error('Request has already been processed');
      }

      if (status === 'REJECTED') {
        return tx.paymentRequest.update({
          where: { id: request.id },
          data: { status: 'REJECTED' },
        });
      }

      // If APPROVED:
      // 1. Update request status
      const updatedReq = await tx.paymentRequest.update({
        where: { id: request.id },
        data: { status: 'APPROVED' },
      });

      // 2. Add to user wallet
      await tx.user.update({
        where: { id: request.user_id },
        data: { wallet: { increment: request.amount } },
      });

      // 3. Record transaction
      await tx.transaction.create({
        data: {
          user_id: request.user_id,
          type: 'credit',
          amount: request.amount,
          description: `Wallet top-up (UTR: ${request.utr_number})`,
        },
      });

      return updatedReq;
    });

    sendResponse(res, 200, true, { request: result }, `Payment ${status.toLowerCase()} successfully`);
  } catch (err) {
    if (err.message === 'Request not found' || err.message === 'Request has already been processed') {
      return sendResponse(res, 400, false, null, err.message);
    }
    next(err);
  }
};

// Admin: Manual direct top-up
exports.manualTopUp = async (req, res, next) => {
  try {
    const { username, amount } = req.body;

    if (!username || !amount || amount <= 0) {
      return sendResponse(res, 400, false, null, 'Invalid username or amount');
    }

    const user = await prisma.user.findUnique({ where: { username } });
    if (!user) {
      return sendResponse(res, 404, false, null, 'User not found');
    }

    const updatedUser = await prisma.$transaction(async (tx) => {
      const u = await tx.user.update({
        where: { id: user.id },
        data: { wallet: { increment: parseFloat(amount) } },
      });

      await tx.transaction.create({
        data: {
          user_id: user.id,
          type: 'credit',
          amount: parseFloat(amount),
          description: 'Admin manual top-up',
        },
      });
      return u;
    });

    sendResponse(res, 200, true, null, `Successfully added ₹${amount} to ${username}'s wallet`);
  } catch (err) {
    next(err);
  }
};
