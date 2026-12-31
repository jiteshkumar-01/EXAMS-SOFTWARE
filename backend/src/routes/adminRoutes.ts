import { Router } from 'express';
import multer from 'multer';
import { env } from '../config/env.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { asyncHandler } from '../utils/errors.js';
import {
  cancelAttempt,
  getAttemptDetails,
  getAttempts,
  getAuditLogs,
  getDashboard,
  getLockedAttempts,
  getPerformanceLocks,
  getStudentDetails,
  getStudents,
  getViolations,
  resetStudentPassword,
  terminateAttempt,
  toggleStudentStatus,
  unlockAttempt
} from '../controllers/adminController.js';
import {
  deleteTest,
  downloadSscGdTemplatePdf,
  duplicateTest,
  getTestById,
  getTestParticipants,
  listCategories,
  listTests,
  publishTest,
  replaceTestPdf,
  updateTest,
  uploadAndCreateTest
} from '../controllers/adminTestController.js';
import {
  addQuestion,
  bulkUpdateQuestions,
  deleteQuestion,
  getTestAnalytics,
  getTestQuestions,
  importAnswerKey,
  ocrQuestionImage,
  reextractSingleQuestion,
  releaseTestResults,
  reprocessTestPdf,
  streamAdminOriginalPdf,
  streamAdminQuestionImage,
  updateExamConfig,
  updateQuestion,
  uploadQuestionImage
} from '../controllers/adminQuestionController.js';
import {
  addDailyTask,
  createAdminTimetable,
  deleteAdminTimetable,
  deleteDailyTask,
  deleteTimetablePdf,
  duplicateAdminTimetable,
  getAdminTimetableById,
  listAdminTimetables,
  publishAdminTimetable,
  streamAdminTimetablePdf,
  updateAdminTimetable,
  updateDailyTask,
  uploadTimetablePdf
} from '../controllers/adminTimetableController.js';
import {
  createAdminCutoff,
  deleteAdminCutoff,
  listAdminCutoffs,
  publishAdminCutoff,
  replaceAdminCutoffPdf,
  streamAdminCutoffPdf,
  updateAdminCutoff,
  updateAdminCutoffTables
} from '../controllers/cutoffController.js';

const router = Router();

const uploadPdf = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: env.maxPdfSizeMb * 1024 * 1024
  },
  fileFilter: (_req, file, cb) => {
    const allowedMimes = ['application/pdf', 'application/x-pdf', 'application/octet-stream'];
    if (allowedMimes.includes(file.mimetype) || file.originalname.toLowerCase().endsWith('.pdf')) {
      cb(null, true);
    } else {
      cb(new Error('Only PDF files are allowed.'));
    }
  }
});

const uploadImage = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (file.mimetype.startsWith('image/')) {
      cb(null, true);
    } else {
      cb(new Error('Only image files are allowed.'));
    }
  }
});

router.use(authenticate, requireRole('admin'));

// Dashboard & Categories
router.get('/dashboard', asyncHandler(getDashboard));
router.get('/categories', asyncHandler(listCategories));

// Students Management
router.get('/students', asyncHandler(getStudents));
router.get('/students/:id', asyncHandler(getStudentDetails));
router.post('/students/:id/toggle-status', asyncHandler(toggleStudentStatus));
router.post('/students/:id/reset-password', asyncHandler(resetStudentPassword));

const uploadDualPdfs = uploadPdf.fields([
  { name: 'pdf', maxCount: 1 },
  { name: 'answerKeyPdf', maxCount: 1 }
]);

// Tests Management & PDF Upload
router.get('/tests', asyncHandler(listTests));
router.get('/tests/template/ssc-gd-pdf', asyncHandler(downloadSscGdTemplatePdf));
router.post('/tests/upload', uploadDualPdfs, asyncHandler(uploadAndCreateTest));
router.post('/tests', uploadDualPdfs, asyncHandler(uploadAndCreateTest));
router.get('/tests/:id', asyncHandler(getTestById));
router.get('/tests/:id/pdf', asyncHandler(streamAdminOriginalPdf));
router.put('/tests/:id', asyncHandler(updateTest));
router.put('/tests/:id/pdf', uploadPdf.single('pdf'), asyncHandler(replaceTestPdf));
router.delete('/tests/:id', asyncHandler(deleteTest));
router.post('/tests/:id/publish', asyncHandler(publishTest));
router.post('/tests/:id/duplicate', asyncHandler(duplicateTest));
router.get('/tests/:id/participants', asyncHandler(getTestParticipants));

// Extraction Review, Questions, Answer Key & Exam Config
router.get('/tests/:id/questions', asyncHandler(getTestQuestions));
router.post('/tests/:id/reprocess', asyncHandler(reprocessTestPdf));
router.post('/tests/:id/questions', asyncHandler(addQuestion));
router.post('/tests/:id/questions/bulk', asyncHandler(bulkUpdateQuestions));
router.put('/tests/:id/questions/:questionId', asyncHandler(updateQuestion));
router.post('/tests/:id/questions/:questionId/reextract', asyncHandler(reextractSingleQuestion));
router.post('/tests/:id/questions/:questionId/image', uploadImage.single('image'), asyncHandler(uploadQuestionImage));
router.post('/tests/:id/questions/:questionId/ocr', uploadImage.single('image'), asyncHandler(ocrQuestionImage));
router.get('/tests/:id/questions/:questionId/image', asyncHandler(streamAdminQuestionImage));
router.delete('/tests/:id/questions/:questionId', asyncHandler(deleteQuestion));
router.post('/tests/:id/answer-key', uploadPdf.single('pdf'), asyncHandler(importAnswerKey));
router.put('/tests/:id/exam-config', asyncHandler(updateExamConfig));
router.post('/tests/:id/release-results', asyncHandler(releaseTestResults));
router.get('/tests/:id/analytics', asyncHandler(getTestAnalytics));

// Attempts & Lock/Unlock Management
router.get('/attempts', asyncHandler(getAttempts));
router.get('/attempts/locked', asyncHandler(getLockedAttempts));
router.get('/performance-locks', asyncHandler(getPerformanceLocks));
router.get('/attempts/:id', asyncHandler(getAttemptDetails));
router.post('/attempts/:id/unlock', asyncHandler(unlockAttempt));
router.post('/attempts/:id/cancel', asyncHandler(cancelAttempt));
router.post('/attempts/:id/terminate', asyncHandler(terminateAttempt));

// Violations & Audit Logs
router.get('/violations', asyncHandler(getViolations));
router.get('/audit-logs', asyncHandler(getAuditLogs));

// Study Timetables Management
router.get('/timetables', asyncHandler(listAdminTimetables));
router.post('/timetables', uploadPdf.single('pdf'), asyncHandler(createAdminTimetable));
router.get('/timetables/:id', asyncHandler(getAdminTimetableById));
router.put('/timetables/:id', asyncHandler(updateAdminTimetable));
router.delete('/timetables/:id', asyncHandler(deleteAdminTimetable));
router.post('/timetables/:id/publish', asyncHandler(publishAdminTimetable));
router.post('/timetables/:id/duplicate', asyncHandler(duplicateAdminTimetable));
router.put('/timetables/:id/pdf', uploadPdf.single('pdf'), asyncHandler(uploadTimetablePdf));
router.delete('/timetables/:id/pdf', asyncHandler(deleteTimetablePdf));
router.get('/timetables/:id/pdf', asyncHandler(streamAdminTimetablePdf));
router.post('/timetables/:id/days/:dayNumber/tasks', asyncHandler(addDailyTask));
router.put('/timetables/:id/days/:dayNumber/tasks/:taskId', asyncHandler(updateDailyTask));
router.delete('/timetables/:id/days/:dayNumber/tasks/:taskId', asyncHandler(deleteDailyTask));

// SSC GD Cutoff Documents Management
router.get('/cutoffs', asyncHandler(listAdminCutoffs));
router.post('/cutoffs', uploadPdf.single('pdf'), asyncHandler(createAdminCutoff));
router.put('/cutoffs/:id', asyncHandler(updateAdminCutoff));
router.put('/cutoffs/:id/table', asyncHandler(updateAdminCutoffTables));
router.put('/cutoffs/:id/pdf', uploadPdf.single('pdf'), asyncHandler(replaceAdminCutoffPdf));
router.post('/cutoffs/:id/publish', asyncHandler(publishAdminCutoff));
router.delete('/cutoffs/:id', asyncHandler(deleteAdminCutoff));
router.get('/cutoffs/:id/pdf', asyncHandler(streamAdminCutoffPdf));

export default router;
