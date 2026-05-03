const express = require('express');
const router = require('express').Router();
const { submitUTR, getMyRequests, getPendingPayments, verifyPayment, manualTopUp } = require('../controllers/paymentController');
const { verifyToken, verifyAdmin } = require('../middleware/auth');

// User routes
router.post('/submit', verifyToken, submitUTR);
router.get('/my-requests', verifyToken, getMyRequests);

// Admin routes
router.get('/admin/pending', verifyToken, verifyAdmin, getPendingPayments);
router.post('/admin/verify', verifyToken, verifyAdmin, verifyPayment);
router.post('/admin/manual-topup', verifyToken, verifyAdmin, manualTopUp);

module.exports = router;
