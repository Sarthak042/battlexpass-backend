const express = require('express');
const router = express.Router();
const {
  createMatch, releaseRoom, setRoom, updateMatch, uploadResults, getParticipants,
  getAllMatchesAdmin, getAdminStats, getAllUsers, updateMatchStatus,
} = require('../controllers/adminController');
const { verifyToken, verifyAdmin } = require('../middleware/auth');

// All admin routes require auth + admin role
router.use(verifyToken, verifyAdmin);

router.post('/create-match', createMatch);
router.post('/release-room', releaseRoom);
router.post('/set-room', setRoom);
router.put('/matches/:id', updateMatch);
router.post('/upload-results', uploadResults);
router.post('/update-match-status', updateMatchStatus);
router.get('/participants', getParticipants);
router.get('/matches', getAllMatchesAdmin);
router.get('/stats', getAdminStats);
router.get('/users', getAllUsers);

module.exports = router;

