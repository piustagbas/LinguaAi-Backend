import { Router } from 'express';
import { protect, optionalAuth } from '../middleware/auth';
import { requireAdmin } from '../middleware/admin';
import {
  savePolicyAcceptance,
  getAcceptanceHistory,
  getAcceptanceStatus,
  getLatestPolicies,
  getPolicyById,
  saveVoiceConsent,
  getVoiceConsent,
  deleteVoiceData,
  adminListPolicies,
  adminUpsertPolicy,
  adminPublishPolicy,
  adminAcceptanceStats,
} from '../controllers/legalController';

const router = Router();

// Public / optional
router.get('/policies', optionalAuth, getLatestPolicies);
router.get('/policies/:policyId', optionalAuth, getPolicyById);

// Authenticated user
router.post('/acceptance', protect, savePolicyAcceptance);
router.get('/acceptance', protect, getAcceptanceHistory);
router.get('/acceptance/status', protect, getAcceptanceStatus);

router.post('/voice-consent', protect, saveVoiceConsent);
router.get('/voice-consent', protect, getVoiceConsent);
router.delete('/voice-data', protect, deleteVoiceData);

// Admin
router.get('/admin/policies', protect, requireAdmin, adminListPolicies);
router.post('/admin/policies', protect, requireAdmin, adminUpsertPolicy);
router.post('/admin/policies/:policyId/publish', protect, requireAdmin, adminPublishPolicy);
router.get('/admin/stats', protect, requireAdmin, adminAcceptanceStats);

export default router;
