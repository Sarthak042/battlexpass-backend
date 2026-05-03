const express = require('express');
const router = express.Router();
const { getWallet, getTransactions } = require('../controllers/walletController');
const { verifyToken } = require('../middleware/auth');

router.get('/', verifyToken, getWallet);
router.get('/transactions', verifyToken, getTransactions);

module.exports = router;
