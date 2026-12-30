import { Router } from 'express';
import { authenticate, requireRole } from '../middleware/auth.js';
import { asyncHandler } from '../utils/errors.js';
import {
  attemptHeartbeat,
  getAttemptResult,
  getAttemptWrongQuestions,
  getStudentAttempt,
  getStudentDashboard,
  getStudentProfile,
  getStudentTestDetails,
  getTestLeaderboard,
  listStudentAttempts,
  listStudentTests,
  listWrongQuestionsDayWise,
  reportViolation,
  saveQuestionResponse,
  startTestAttempt,
  streamAttemptPdf,
  streamStudentQuestionImage,
  submitAttempt,
  updateStudentProfile
} from '../controllers/studentController.js';
import {
  getPublishedTimetableDetails,
  getStudentTimetableProgress,
  getTodayStudySchedule,
  listPublishedTimetables,
  streamStudentTimetablePdf,
  updateStudentTaskProgress
} from '../controllers/studentTimetableController.js';
import {
  getPublishedCutoffById,
  listPublishedCutoffs,
  streamStudentCutoffPdf
} from '../controllers/cutoffController.js';

const router = Router();

router.use(authenticate, requireRole('student'));

router.get('/dashboard', asyncHandler(getStudentDashboard));
router.get('/profile', asyncHandler(getStudentProfile));
router.put('/profile', asyncHandler(updateStudentProfile));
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
router.get('/wrong-questions', asyncHandler(listWrongQuestionsDayWise));
router.get('/wrong-questions/:attemptId', asyncHandler(getAttemptWrongQuestions));

// Study Planner (Published Timetables & Student Progress)
router.get('/timetables', asyncHandler(listPublishedTimetables));
router.get('/timetables/:id', asyncHandler(getPublishedTimetableDetails));
router.get('/timetables/:id/today', asyncHandler(getTodayStudySchedule));
router.get('/timetables/:id/progress', asyncHandler(getStudentTimetableProgress));
router.post('/timetables/:id/progress', asyncHandler(updateStudentTaskProgress));
router.get('/timetables/:id/pdf', asyncHandler(streamStudentTimetablePdf));

// Competitive Exam Cutoffs (Published Documents & Comparison Tables)
router.get('/cutoffs', asyncHandler(listPublishedCutoffs));
router.get('/cutoffs/:id', asyncHandler(getPublishedCutoffById));
router.get('/cutoffs/:id/pdf', asyncHandler(streamStudentCutoffPdf));

export default router;
