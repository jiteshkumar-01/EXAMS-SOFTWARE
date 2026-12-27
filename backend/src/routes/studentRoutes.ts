import { Router } from 'express';
import { authenticate, requireRole } from '../middleware/auth.js';
import { asyncHandler } from '../utils/errors.js';
import {
  attemptHeartbeat,
  getAttemptResult,
  getStudentAttempt,
  getStudentDashboard,
  getStudentTestDetails,
  getTestLeaderboard,
  listStudentAttempts,
  listStudentTests,
  reportViolation,
  saveQuestionResponse,
  startTestAttempt,
  streamAttemptPdf,
  streamStudentQuestionImage,
  submitAttempt
} from '../controllers/studentController.js';

const router = Router();

router.use(authenticate, requireRole('student'));

router.get('/dashboard', asyncHandler(getStudentDashboard));
router.get('/tests', asyncHandler(listStudentTests));
router.get('/tests/:id', asyncHandler(getStudentTestDetails));
router.get('/tests/:id/leaderboard', asyncHandler(getTestLeaderboard));
router.post('/tests/:id/start', asyncHandler(startTestAttempt));

router.get('/attempts', asyncHandler(listStudentAttempts));
router.get('/attempts/:id', asyncHandler(getStudentAttempt));
router.post('/attempts/:id/response', asyncHandler(saveQuestionResponse));
router.post('/attempts/:id/heartbeat', asyncHandler(attemptHeartbeat));
router.post('/attempts/:id/violation', asyncHandler(reportViolation));
router.post('/attempts/:id/submit', asyncHandler(submitAttempt));
router.get('/attempts/:id/result', asyncHandler(getAttemptResult));
router.get('/attempts/:id/pdf', asyncHandler(streamAttemptPdf));
router.get('/attempts/:id/question-image/:questionId', asyncHandler(streamStudentQuestionImage));

export default router;
