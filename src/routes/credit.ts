import express from 'express';
import { protect } from '../middleware/auth';

const router = express.Router();

// All routes require authentication
router.use(protect);

// Placeholder routes - will implement later
router.get('/', (req, res) => {
  res.json({ message: 'Credit routes - coming soon' });
});

export default router;






