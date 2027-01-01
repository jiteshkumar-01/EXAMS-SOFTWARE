import { Response } from 'express';
import { AuthenticatedRequest } from '../middleware/auth.js';
import { Test, ITest } from '../models/Test.js';
import { User } from '../models/User.js';
import { Question, AnswerOption } from '../models/Question.js';
import { TestAttempt, ITestAttempt, IAttemptResult, ISectionResult } from '../models/TestAttempt.js';
import { StudentTestLock } from '../models/StudentTestLock.js';
import { StudyTimetable } from '../models/StudyTimetable.js';
import { StudentStudyProgress } from '../models/StudentStudyProgress.js';
import { ViolationLog } from '../models/ViolationLog.js';
import { AppError } from '../utils/errors.js';
import { generateCode } from '../utils/auth.js';
import { streamStoredFile } from '../services/pdfService.js';
import {
  computeRemainingSeconds,
  lockAttemptWithReason,
  syncAndAutoExpireAttempt
} from '../services/attemptService.js';
import {
  computeTestLeaderboard,
  evaluateAttempt,
  isResultReleased
} from '../services/evaluationService.js';
import { emitToAdmins } from '../services/socketService.js';
import { heartbeatSchema, updateProfileSchema, violationSchema } from '../validators/schemas.js';

function sanitizeTestForStudent(test: ITest | Record<string, unknown>) {
  const obj = typeof (test as ITest).toObject === 'function' ? (test as ITest).toObject() : { ...test };
  const pdf = (obj as Record<string, unknown>).pdf as Record<string, unknown> | undefined;
  return {
    ...obj,
    pdf: pdf
      ? {
          pageCount: pdf.pageCount,
          sizeBytes: pdf.sizeBytes,
          originalName: pdf.originalName
        }
      : undefined
  };
}

function isTestAvailableNow(test: { status: string; availableFrom?: Date; availableUntil?: Date }, now: Date) {
  if (!['published', 'active', 'scheduled'].includes(test.status)) return false;
  if (test.availableFrom && now < new Date(test.availableFrom)) return false;
  if (test.availableUntil && now > new Date(test.availableUntil)) return false;
  if (test.status === 'scheduled' && !test.availableFrom) return false;
  return true;
}

export async function computeAndSaveAttemptResult(attempt: ITestAttempt): Promise<IAttemptResult> {
  const test = await Test.findById(attempt.testId);
  if (!test) {
    throw new AppError('Test not found', 404, 'NOT_FOUND');
  }
  return evaluateAttempt(attempt, test, false);
}

export async function getStudentDashboard(req: AuthenticatedRequest, res: Response): Promise<void> {
  const now = new Date();
  const studentId = req.user!.id;

  const [tests, attempts, testLocks, timetables, studyProgressDocs] = await Promise.all([
    Test.find({ status: { $in: ['published', 'active', 'scheduled'] } })
      .populate('categoryId', 'name slug')
      .sort({ createdAt: -1 })
      .lean(),
    TestAttempt.find({ studentId })
      .populate('testId', 'title subject testCode durationMinutes maxAttempts examConfig pdf.pageCount')
      .sort({ updatedAt: -1 })
      .lean(),
    StudentTestLock.find({ studentId, locked: true }).lean(),
    StudyTimetable.find({ isPublished: true })
      .select('title examCategory totalDays dailySchedules')
      .sort({ updatedAt: -1 })
      .lean(),
    StudentStudyProgress.find({ studentId }).lean()
  ]);

  const lockByTest = new Map(testLocks.map((l) => [l.testId.toString(), l]));

  const availableTests = tests
    .filter((t) => isTestAvailableNow(t, now))
    .map((t) => ({
      ...sanitizeTestForStudent(t),
      performanceLock: lockByTest.get(t._id.toString()) || null
    }));

  const upcomingTests = tests
    .filter((t) => t.availableFrom && now < new Date(t.availableFrom))
    .map((t) => sanitizeTestForStudent(t));

  const activeAttempts = attempts.filter((a) => a.status === 'in_progress');
  const lockedAttempts = attempts.filter((a) => a.status === 'locked');
  const completedAttempts = attempts.filter((a) => a.status === 'completed');

  const uniqueAttemptedTestIds = new Set(
    attempts.map((a) => {
      const tid = a.testId as unknown as { _id?: { toString(): string } } | string;
      return typeof tid === 'object' && tid?._id ? tid._id.toString() : String(tid);
    })
  );

  // Compute real performance analytics from completed attempts with answer keys
  const evaluatedCompleted = completedAttempts
    .filter((a) => a.result?.hasAnswerKey && (a.result?.maxScore ?? 0) > 0)
    .sort((a, b) => {
      const ta = new Date(a.submittedAt || a.updatedAt).getTime();
      const tb = new Date(b.submittedAt || b.updatedAt).getTime();
      return ta - tb;
    });

  const scoreProgression = evaluatedCompleted.map((a) => {
    const testObj = typeof a.testId === 'object' && a.testId !== null
      ? (a.testId as unknown as { title?: string; subject?: string })
      : null;
    const score = a.result!.totalScore;
    const maxScore = a.result!.maxScore;
    const percentage = Math.round(((score / maxScore) * 100 + Number.EPSILON) * 100) / 100;
    return {
      attemptId: a._id,
      attemptCode: a.attemptCode,
      testTitle: testObj?.title || 'Mock Test',
      subject: testObj?.subject || 'General',
      submittedAt: a.submittedAt || a.updatedAt,
      score,
      maxScore,
      percentage,
      accuracyPercent: a.result!.accuracyPercent
    };
  });

  const avgScorePercent =
    scoreProgression.length > 0
      ? Math.round(
          (scoreProgression.reduce((acc, s) => acc + s.percentage, 0) / scoreProgression.length +
            Number.EPSILON) *
            100
        ) / 100
      : null;

  const bestScorePercent =
    scoreProgression.length > 0
      ? Math.max(...scoreProgression.map((s) => s.percentage))
      : null;

  // Subject-wise performance aggregation across all evaluated attempts
  const subjectAgg = new Map<
    string,
    { subject: string; total: number; attempted: number; correct: number; incorrect: number; score: number; maxScore: number }
  >();
  for (const a of evaluatedCompleted) {
    for (const sec of a.result?.sectionWise || []) {
      const cur = subjectAgg.get(sec.section) || {
        subject: sec.section,
        total: 0,
        attempted: 0,
        correct: 0,
        incorrect: 0,
        score: 0,
        maxScore: 0
      };
      cur.total += sec.total;
      cur.attempted += sec.attempted;
      cur.correct += sec.correct;
      cur.incorrect += sec.incorrect;
      cur.score += sec.score;
      cur.maxScore += sec.maxScore;
      subjectAgg.set(sec.section, cur);
    }
  }

  const subjectPerformance = Array.from(subjectAgg.values()).map((s) => ({
    ...s,
    accuracyPercent: s.attempted > 0 ? Math.round((s.correct / s.attempted) * 1000) / 10 : 0,
    scorePercent: s.maxScore > 0 ? Math.round((s.score / s.maxScore) * 1000) / 10 : 0
  }));

  // Study Progress from published StudyTimetables + StudentStudyProgress
  const progressMap = new Map(studyProgressDocs.map((p) => [p.timetableId.toString(), p]));
  let totalStudyTasks = 0;
  let completedStudyTasks = 0;
  const timetableSummaries = timetables.map((tt) => {
    const taskCount = (tt.dailySchedules || []).reduce(
      (sum, d) => sum + (d.tasks?.length || 0),
      0
    );
    const prog = progressMap.get(tt._id.toString());
    const doneCount = prog?.completedTasks?.length || 0;
    totalStudyTasks += taskCount;
    completedStudyTasks += Math.min(doneCount, taskCount);
    return {
      _id: tt._id,
      title: tt.title,
      examCategory: tt.examCategory,
      totalDays: tt.totalDays,
      totalTasks: taskCount,
      completedTasks: Math.min(doneCount, taskCount),
      percent: taskCount > 0 ? Math.round((Math.min(doneCount, taskCount) / taskCount) * 100) : 0
    };
  });

  res.json({
    success: true,
    data: {
      availableTests,
      upcomingTests,
      activeAttempts,
      lockedAttempts,
      completedAttempts,
      attemptHistory: attempts,
      performanceLocks: testLocks,
      stats: {
        totalMockTests: tests.length,
        availableMockTests: availableTests.length,
        testsAttempted: uniqueAttemptedTestIds.size,
        totalAttempts: attempts.length,
        testsCompleted: completedAttempts.length,
        averageScorePercent: avgScorePercent,
        bestScorePercent: bestScorePercent,
        lockedMockTests: testLocks.length
      },
      scoreProgression,
      subjectPerformance,
      studyProgress: {
        totalTimetables: timetables.length,
        totalTasks: totalStudyTasks,
        completedTasks: completedStudyTasks,
        percent:
          totalStudyTasks > 0 ? Math.round((completedStudyTasks / totalStudyTasks) * 100) : 0,
        timetables: timetableSummaries.slice(0, 3)
      }
    }
  });
}

export async function listStudentTests(req: AuthenticatedRequest, res: Response): Promise<void> {
  const { search = '', subject = '' } = req.query as { search?: string; subject?: string };
  const now = new Date();

  const filter: Record<string, unknown> = {
    status: { $in: ['published', 'active', 'scheduled'] }
  };

  if (subject.trim() && subject !== 'all') {
    filter.subject = subject.trim();
  }
  if (search.trim()) {
    const regex = new RegExp(search.trim(), 'i');
    filter.$or = [{ title: regex }, { subject: regex }, { description: regex }];
  }

  const [tests, attempts, testLocks] = await Promise.all([
    Test.find(filter).populate('categoryId', 'name slug').sort({ createdAt: -1 }).lean(),
    TestAttempt.find({ studentId: req.user!.id }).sort({ createdAt: -1 }).lean(),
    StudentTestLock.find({ studentId: req.user!.id, locked: true }).lean()
  ]);

  const lockByTest = new Map(testLocks.map((l) => [l.testId.toString(), l]));

  const attemptsByTest = new Map<string, typeof attempts>();
  for (const a of attempts) {
    const key = a.testId.toString();
    const list = attemptsByTest.get(key) || [];
    list.push(a);
    attemptsByTest.set(key, list);
  }

  const data = tests.map((t) => {
    const myAttempts = attemptsByTest.get(t._id.toString()) || [];
    const active = myAttempts.find((a) => a.status === 'in_progress' || a.status === 'locked');
    const perfLock = lockByTest.get(t._id.toString()) || null;
    const attemptsUsed = myAttempts.length;
    const maxAttempts = t.maxAttempts || 1;
    const attemptsRemaining = perfLock ? 0 : Math.max(0, maxAttempts - attemptsUsed);
    return {
      ...sanitizeTestForStudent(t),
      isAvailableNow: isTestAvailableNow(t, now),
      isUpcoming: Boolean(t.availableFrom && now < new Date(t.availableFrom)),
      isExpired: Boolean(t.availableUntil && now > new Date(t.availableUntil)),
      maxAttempts,
      attemptsUsed,
      attemptsRemaining,
      performanceLock: perfLock,
      activeAttempt: active
        ? {
            _id: active._id,
            attemptCode: active.attemptCode,
            status: active.status,
            remainingSeconds: computeRemainingSeconds(
              active as unknown as Parameters<typeof computeRemainingSeconds>[0],
              now
            )
          }
        : null
    };
  });

  res.json({ success: true, data });
}

export async function getStudentTestDetails(req: AuthenticatedRequest, res: Response): Promise<void> {
  const test = await Test.findById(req.params.id).populate('categoryId', 'name slug').lean();
  if (!test || !['published', 'active', 'scheduled'].includes(test.status)) {
    throw new AppError('Mock test not found or not available.', 404, 'NOT_FOUND');
  }

  const [attempts, performanceLock] = await Promise.all([
    TestAttempt.find({
      testId: test._id,
      studentId: req.user!.id
    })
      .sort({ attemptNumber: -1 })
      .lean(),
    StudentTestLock.findOne({
      testId: test._id,
      studentId: req.user!.id,
      locked: true
    }).lean()
  ]);

  const attemptsUsed = attempts.length;
  const maxAttempts = test.maxAttempts || 1;
  const attemptsRemaining = performanceLock ? 0 : Math.max(0, maxAttempts - attemptsUsed);

  res.json({
    success: true,
    data: {
      test: sanitizeTestForStudent(test),
      attempts,
      attemptsUsed,
      attemptsRemaining,
      maxAttempts,
      performanceLock,
      isAvailableNow: isTestAvailableNow(test, new Date())
    }
  });
}

export async function startTestAttempt(req: AuthenticatedRequest, res: Response): Promise<void> {
  const test = await Test.findById(req.params.id);
  if (!test) {
    throw new AppError('Mock test not found.', 404, 'NOT_FOUND');
  }

  const now = new Date();
  if (!isTestAvailableNow(test, now)) {
    throw new AppError('This mock test is not currently available.', 403, 'TEST_UNAVAILABLE');
  }

  const existingOpen = await TestAttempt.findOne({
    testId: test._id,
    studentId: req.user!.id,
    status: { $in: ['in_progress', 'locked'] }
  });

  if (existingOpen) {
    const sync = await syncAndAutoExpireAttempt(existingOpen, test.durationMinutes * 60, now);
    if (!sync.expired) {
      res.json({
        success: true,
        data: {
          attempt: existingOpen,
          remainingSeconds: sync.remainingSeconds,
          test: sanitizeTestForStudent(test)
        }
      });
      return;
    }
    await computeAndSaveAttemptResult(existingOpen);
    await existingOpen.save();
  }

  const perfLock = await StudentTestLock.findOne({
    testId: test._id,
    studentId: req.user!.id,
    locked: true
  }).lean();

  if (perfLock) {
    throw new AppError(
      `Mock Test Locked: You scored ${perfLock.percentage}% (above 60%). As per the examination policy, this mock test is permanently locked for you and cannot be attempted again.`,
      403,
      'SCORE_ABOVE_60_LOCKED'
    );
  }

  const previousCount = await TestAttempt.countDocuments({
    testId: test._id,
    studentId: req.user!.id
  });

  if (previousCount >= test.maxAttempts) {
    throw new AppError(
      `Maximum attempts (${test.maxAttempts}) reached for this mock test.`,
      403,
      'MAX_ATTEMPTS_REACHED'
    );
  }

  const initialSeconds = test.durationMinutes * 60;
  let attempt: ITestAttempt;
  try {
    attempt = await TestAttempt.create({
      attemptCode: generateCode('ATT', 6),
      testId: test._id,
      studentId: req.user!.id,
      attemptNumber: previousCount + 1,
      status: 'in_progress',
      startedAt: now,
      lastResumedAt: now,
      remainingSeconds: initialSeconds,
      currentPage: 1,
      currentQuestionIndex: 0,
      fullscreenActive: false,
      sessionId: req.user!.sessionId,
      responses: []
    });
  } catch (err: unknown) {
    const mongoErr = err as { code?: number };
    if (mongoErr?.code === 11000) {
      // Concurrent start request (double-click or multi-tab race)
      const raceOpen = await TestAttempt.findOne({
        testId: test._id,
        studentId: req.user!.id,
        status: { $in: ['in_progress', 'locked'] }
      });
      if (raceOpen) {
        const sync = await syncAndAutoExpireAttempt(raceOpen, test.durationMinutes * 60, now);
        if (!sync.expired) {
          res.json({
            success: true,
            data: {
              attempt: raceOpen,
              remainingSeconds: sync.remainingSeconds,
              test: sanitizeTestForStudent(test)
            }
          });
          return;
        }
      }
      throw new AppError(
        `Maximum attempts (${test.maxAttempts}) reached for this mock test.`,
        403,
        'MAX_ATTEMPTS_REACHED'
      );
    }
    throw err;
  }

  emitToAdmins('attempt:started', {
    attemptId: attempt._id.toString(),
    attemptCode: attempt.attemptCode,
    studentId: req.user!.id,
    studentName: req.user!.name,
    studentEmail: req.user!.email,
    testId: test._id.toString(),
    testTitle: test.title,
    remainingSeconds: initialSeconds,
    currentPage: 1,
    startedAt: now
  });

  res.status(201).json({
    success: true,
    data: {
      attempt,
      remainingSeconds: initialSeconds,
      test: sanitizeTestForStudent(test)
    }
  });
}

export async function listStudentAttempts(req: AuthenticatedRequest, res: Response): Promise<void> {
  const attempts = await TestAttempt.find({ studentId: req.user!.id })
    .populate('testId', 'title subject testCode durationMinutes maxAttempts examConfig pdf.pageCount')
    .sort({ createdAt: -1 })
    .lean();

  const countByTest = new Map<string, number>();
  for (const a of attempts) {
    const tid =
      typeof a.testId === 'object' && a.testId !== null && '_id' in a.testId
        ? (a.testId as { _id: { toString(): string } })._id.toString()
        : String(a.testId);
    countByTest.set(tid, (countByTest.get(tid) || 0) + 1);
  }

  const enriched = attempts.map((a) => {
    const testObj =
      typeof a.testId === 'object' && a.testId !== null
        ? (a.testId as { _id?: { toString(): string }; maxAttempts?: number })
        : null;
    const tid = testObj?._id ? testObj._id.toString() : String(a.testId);
    const maxAttempts = testObj?.maxAttempts ?? 1;
    const attemptsUsed = countByTest.get(tid) || 1;
    return {
      ...a,
      attemptSummary: {
        maxAttempts,
        attemptsUsed,
        attemptsRemaining: Math.max(0, maxAttempts - attemptsUsed)
      }
    };
  });

  res.json({ success: true, data: enriched });
}

export async function getStudentAttempt(req: AuthenticatedRequest, res: Response): Promise<void> {
  const attempt = await TestAttempt.findOne({
    _id: req.params.id,
    studentId: req.user!.id
  });

  if (!attempt) {
    throw new AppError('Attempt not found.', 404, 'NOT_FOUND');
  }

  const test = await Test.findById(attempt.testId);
  if (!test) {
    throw new AppError('Associated test not found.', 404, 'NOT_FOUND');
  }

  const now = new Date();
  const sync = await syncAndAutoExpireAttempt(attempt, test.durationMinutes * 60, now);
  if (sync.expired && !attempt.result?.totalQuestions) {
    await computeAndSaveAttemptResult(attempt);
    await attempt.save();
  }

  // Return sanitized questions (NEVER expose correctAnswer or explanation during active attempt!)
  const rawQuestions = await Question.find({ testId: test._id })
    .select('-correctAnswer -explanation')
    .sort({ displayOrder: 1, questionNumber: 1 })
    .lean();

  const questions = rawQuestions.map((q) => ({
    _id: q._id,
    questionCode: q.questionCode,
    questionNumber: q.questionNumber,
    section: q.section,
    questionText: q.questionText,
    hasImage: Boolean(q.questionImage?.storedName),
    sourceCrop: q.extraction?.sourceCrop || null,
    options: q.options,
    marks: q.marks,
    negativeMarks: q.negativeMarks,
    language: q.language,
    questionType: q.questionType,
    displayOrder: q.displayOrder
  }));

  res.json({
    success: true,
    data: {
      attempt,
      remainingSeconds: sync.remainingSeconds,
      test: sanitizeTestForStudent(test),
      questions
    }
  });
}

export async function saveQuestionResponse(req: AuthenticatedRequest, res: Response): Promise<void> {
  const attempt = await TestAttempt.findOne({
    _id: req.params.id,
    studentId: req.user!.id
  });

  if (!attempt) {
    throw new AppError('Attempt not found.', 404, 'NOT_FOUND');
  }

  const test = await Test.findById(attempt.testId);
  if (!test) {
    throw new AppError('Test not found.', 404, 'NOT_FOUND');
  }

  const sync = await syncAndAutoExpireAttempt(attempt, test.durationMinutes * 60, new Date());
  if (sync.expired) {
    await computeAndSaveAttemptResult(attempt);
    await attempt.save();
    res.json({ success: true, data: { status: 'completed', autoSubmitted: true } });
    return;
  }

  if (attempt.status !== 'in_progress') {
    throw new AppError('Cannot save response: attempt is not active.', 403, 'ATTEMPT_NOT_ACTIVE');
  }

  const { questionId, selectedOption, markedForReview, visited, currentQuestionIndex } = req.body as {
    questionId: string;
    selectedOption?: AnswerOption | null;
    markedForReview?: boolean;
    visited?: boolean;
    currentQuestionIndex?: number;
  };

  if (!questionId) {
    throw new AppError('questionId is required', 400, 'VALIDATION_ERROR');
  }

  const idx = attempt.responses.findIndex((r) => r.questionId.toString() === questionId);
  const cleanOption =
    selectedOption && ['A', 'B', 'C', 'D'].includes(selectedOption) ? selectedOption : null;

  if (idx >= 0) {
    if (selectedOption !== undefined) attempt.responses[idx].selectedOption = cleanOption;
    if (markedForReview !== undefined) attempt.responses[idx].markedForReview = Boolean(markedForReview);
    if (visited !== undefined) attempt.responses[idx].visited = Boolean(visited);
    attempt.responses[idx].updatedAt = new Date();
  } else {
    attempt.responses.push({
      questionId: questionId as unknown as typeof attempt.responses[0]['questionId'],
      selectedOption: cleanOption,
      markedForReview: Boolean(markedForReview),
      visited: visited !== undefined ? Boolean(visited) : true,
      timeSpentSeconds: 0,
      updatedAt: new Date()
    });
  }

  if (currentQuestionIndex !== undefined) {
    attempt.currentQuestionIndex = Math.max(0, Number(currentQuestionIndex));
    attempt.currentPage = attempt.currentQuestionIndex + 1;
  }

  await attempt.save();

  res.json({
    success: true,
    data: {
      responses: attempt.responses,
      remainingSeconds: sync.remainingSeconds
    }
  });
}

export async function attemptHeartbeat(req: AuthenticatedRequest, res: Response): Promise<void> {
  const parsed = heartbeatSchema.parse(req.body || {});
  const attempt = await TestAttempt.findOne({
    _id: req.params.id,
    studentId: req.user!.id
  });

  if (!attempt) {
    throw new AppError('Attempt not found.', 404, 'NOT_FOUND');
  }

  const test = await Test.findById(attempt.testId);
  if (!test) {
    throw new AppError('Test not found.', 404, 'NOT_FOUND');
  }

  const now = new Date();
  const sync = await syncAndAutoExpireAttempt(attempt, test.durationMinutes * 60, now);
  if (sync.expired) {
    await computeAndSaveAttemptResult(attempt);
    await attempt.save();
    res.json({
      success: true,
      data: { status: 'completed', remainingSeconds: 0, autoSubmitted: true }
    });
    return;
  }

  if (attempt.status !== 'in_progress') {
    res.json({
      success: true,
      data: {
        status: attempt.status,
        remainingSeconds: attempt.remainingSeconds,
        lockReason: attempt.lockReason
      }
    });
    return;
  }

  if (parsed.currentPage !== undefined) {
    attempt.currentPage = parsed.currentPage;
  }
  if (parsed.fullscreenActive !== undefined) {
    attempt.fullscreenActive = parsed.fullscreenActive;
  }
  await attempt.save();

  emitToAdmins('attempt:heartbeat', {
    attemptId: attempt._id.toString(),
    attemptCode: attempt.attemptCode,
    studentId: req.user!.id,
    studentName: req.user!.name,
    testId: test._id.toString(),
    testTitle: test.title,
    currentPage: attempt.currentPage,
    totalPages: test.examConfig.totalQuestions || test.pdf.pageCount,
    fullscreenActive: attempt.fullscreenActive,
    remainingSeconds: sync.remainingSeconds,
    status: attempt.status
  });

  res.json({
    success: true,
    data: {
      status: attempt.status,
      remainingSeconds: sync.remainingSeconds,
      currentPage: attempt.currentPage,
      fullscreenActive: attempt.fullscreenActive
    }
  });
}

export async function reportViolation(req: AuthenticatedRequest, res: Response): Promise<void> {
  const parsed = violationSchema.parse(req.body);
  const attempt = await TestAttempt.findOne({
    _id: req.params.id,
    studentId: req.user!.id
  });

  if (!attempt) {
    throw new AppError('Attempt not found.', 404, 'NOT_FOUND');
  }

  const test = await Test.findById(attempt.testId);
  if (!test) {
    throw new AppError('Test not found.', 404, 'NOT_FOUND');
  }

  if (attempt.status !== 'in_progress') {
    res.json({
      success: true,
      data: {
        status: attempt.status,
        locked: attempt.status === 'locked',
        remainingSeconds: attempt.remainingSeconds,
        lockReason: attempt.lockReason
      }
    });
    return;
  }

  const policy = test.securityPolicy;
  let shouldLock = false;
  let severity: 'warning' | 'critical' = 'warning';

  if (parsed.type === 'TAB_SWITCH' && policy.lockOnTabSwitch) {
    shouldLock = true;
    severity = 'critical';
  } else if (parsed.type === 'FULLSCREEN_EXIT' && policy.lockOnFullscreenExit) {
    shouldLock = true;
    severity = 'critical';
  } else if (parsed.type === 'BACK_NAVIGATION' && policy.lockOnBackNavigation) {
    shouldLock = true;
    severity = 'critical';
  } else if (parsed.type === 'WINDOW_BLUR') {
    const blurCount = await ViolationLog.countDocuments({
      attemptId: attempt._id,
      type: 'WINDOW_BLUR'
    });
    if (blurCount + 1 >= policy.maxFocusWarnings) {
      shouldLock = true;
      severity = 'critical';
    }
  }

  attempt.violationCount += 1;
  const actionTaken = shouldLock ? 'locked' : 'warned';

  await ViolationLog.create({
    studentId: req.user!.id,
    testId: test._id,
    attemptId: attempt._id,
    sessionId: req.user!.sessionId,
    type: parsed.type,
    severity,
    actionTaken,
    details: parsed.details || `Security event: ${parsed.type}`,
    metadata: parsed.metadata
  });

  emitToAdmins('attempt:violation', {
    attemptId: attempt._id.toString(),
    attemptCode: attempt.attemptCode,
    studentId: req.user!.id,
    studentName: req.user!.name,
    testTitle: test.title,
    type: parsed.type,
    severity,
    actionTaken,
    occurredAt: new Date()
  });

  if (shouldLock) {
    const reason = parsed.details || `Locked due to ${parsed.type.replace(/_/g, ' ').toLowerCase()}`;
    const remaining = await lockAttemptWithReason(attempt, reason, new Date());
    res.json({
      success: true,
      data: {
        status: 'locked',
        locked: true,
        lockReason: reason,
        remainingSeconds: remaining,
        violationCount: attempt.violationCount
      }
    });
    return;
  }

  await attempt.save();
  const remaining = computeRemainingSeconds(attempt, new Date());
  res.json({
    success: true,
    data: {
      status: attempt.status,
      locked: false,
      remainingSeconds: remaining,
      violationCount: attempt.violationCount
    }
  });
}

export async function submitAttempt(req: AuthenticatedRequest, res: Response): Promise<void> {
  const attempt = await TestAttempt.findOne({
    _id: req.params.id,
    studentId: req.user!.id
  });

  if (!attempt) {
    throw new AppError('Attempt not found.', 404, 'NOT_FOUND');
  }

  const test = await Test.findById(attempt.testId);
  if (!test) {
    throw new AppError('Test not found.', 404, 'NOT_FOUND');
  }

  if (attempt.status === 'completed') {
    res.json({ success: true, data: attempt });
    return;
  }

  if (attempt.status !== 'in_progress') {
    throw new AppError(
      `Cannot submit an attempt with status "${attempt.status}".`,
      400,
      'INVALID_ATTEMPT_STATE'
    );
  }

  // Safety net: merge any final unsaved responses sent in the submit payload
  if (Array.isArray(req.body?.responses) && req.body.responses.length > 0) {
    const respMap = new Map(
      (attempt.responses || []).map((r) => [r.questionId.toString(), r])
    );
    for (const incoming of req.body.responses as Array<{
      questionId?: string;
      selectedOption?: AnswerOption | null;
      markedForReview?: boolean;
      visited?: boolean;
    }>) {
      if (!incoming?.questionId) continue;
      const opt =
        incoming.selectedOption && ['A', 'B', 'C', 'D'].includes(incoming.selectedOption)
          ? incoming.selectedOption
          : null;
      const existing = respMap.get(incoming.questionId);
      if (existing) {
        existing.selectedOption = opt;
        existing.markedForReview = Boolean(incoming.markedForReview);
        existing.visited = true;
        existing.updatedAt = new Date();
      } else {
        attempt.responses.push({
          questionId: incoming.questionId as unknown as (typeof attempt.responses)[number]['questionId'],
          selectedOption: opt,
          markedForReview: Boolean(incoming.markedForReview),
          visited: true,
          timeSpentSeconds: 0,
          updatedAt: new Date()
        });
      }
    }
  }

  const now = new Date();
  const remaining = computeRemainingSeconds(attempt, now);
  const totalSeconds = test.durationMinutes * 60;

  attempt.remainingSeconds = remaining;
  attempt.status = 'completed';
  attempt.submittedAt = now;
  attempt.durationUsedSeconds = Math.max(0, totalSeconds - remaining);
  attempt.fullscreenActive = false;

  await computeAndSaveAttemptResult(attempt);
  await attempt.save();

  emitToAdmins('attempt:submitted', {
    attemptId: attempt._id.toString(),
    attemptCode: attempt.attemptCode,
    studentId: req.user!.id,
    testId: test._id.toString(),
    autoSubmitted: false,
    submittedAt: now
  });

  res.json({ success: true, data: attempt });
}

export async function getAttemptResult(req: AuthenticatedRequest, res: Response): Promise<void> {
  const attempt = await TestAttempt.findOne({
    _id: req.params.id,
    studentId: req.user!.id
  });

  if (!attempt) {
    throw new AppError('Attempt not found.', 404, 'NOT_FOUND');
  }

  if (attempt.status !== 'completed') {
    throw new AppError('Results are only available after submission.', 400, 'NOT_SUBMITTED');
  }

  const test = await Test.findById(attempt.testId);
  if (!test) {
    throw new AppError('Test not found.', 404, 'NOT_FOUND');
  }

  if (!attempt.result) {
    await evaluateAttempt(attempt, test, false);
    await attempt.save();
  }

  const released = isResultReleased(test, new Date());
  if (!released) {
    res.json({
      success: true,
      data: {
        resultsReleased: false,
        releaseMode: test.examConfig?.resultReleaseMode || 'manual',
        availableUntil: test.availableUntil,
        attempt: {
          _id: attempt._id,
          attemptCode: attempt.attemptCode,
          startedAt: attempt.startedAt,
          submittedAt: attempt.submittedAt,
          durationUsedSeconds: attempt.durationUsedSeconds,
          violationCount: attempt.violationCount
        },
        test: sanitizeTestForStudent(test),
        revealSolutions: false,
        questions: [],
        ranking: null
      }
    });
    return;
  }

  const revealSolutions = Boolean(
    test.examConfig?.revealAnswersAfterSubmit && attempt.result?.hasAnswerKey
  );
  const questions = await Question.find({ testId: test._id })
    .sort({ displayOrder: 1, questionNumber: 1 })
    .lean();

  const responseMap = new Map(
    (attempt.responses || []).map((r) => [r.questionId.toString(), r.selectedOption])
  );

  const reviewQuestions = questions
    .filter((q) => !q.isExcluded)
    .map((q) => ({
      _id: q._id,
      questionNumber: q.questionNumber,
      section: q.section,
      questionText: q.questionText,
      hasImage: Boolean(q.questionImage?.storedName),
      sourceCrop: q.extraction?.sourceCrop || null,
      options: q.options,
      marks: q.marks,
      negativeMarks: q.negativeMarks,
      isBonus: q.isBonus,
      language: q.language,
      selectedOption: responseMap.get(q._id.toString()) || null,
      correctAnswer: revealSolutions ? q.correctAnswer : null,
      acceptedAnswers: revealSolutions ? q.acceptedAnswers : [],
      explanation: revealSolutions ? q.explanation : null
    }));

  const lb = await computeTestLeaderboard(test, req.user!.id);
  const [attemptsUsed, performanceLock] = await Promise.all([
    TestAttempt.countDocuments({
      testId: test._id,
      studentId: req.user!.id
    }),
    StudentTestLock.findOne({
      testId: test._id,
      studentId: req.user!.id,
      locked: true
    }).lean()
  ]);
  const maxAttempts = test.maxAttempts || 1;

  res.json({
    success: true,
    data: {
      resultsReleased: true,
      attempt: {
        _id: attempt._id,
        attemptCode: attempt.attemptCode,
        attemptNumber: attempt.attemptNumber,
        startedAt: attempt.startedAt,
        submittedAt: attempt.submittedAt,
        durationUsedSeconds: attempt.durationUsedSeconds,
        violationCount: attempt.violationCount,
        result: attempt.result
      },
      attemptSummary: {
        maxAttempts,
        attemptsUsed,
        attemptsRemaining: performanceLock ? 0 : Math.max(0, maxAttempts - attemptsUsed)
      },
      performanceLock,
      test: sanitizeTestForStudent(test),
      revealSolutions,
      questions: reviewQuestions,
      ranking: {
        rank: lb.myEntry?.rank || null,
        totalRanked: lb.totalRanked,
        percentile: lb.myPercentile
      }
    }
  });
}

export async function getTestLeaderboard(req: AuthenticatedRequest, res: Response): Promise<void> {
  const test = await Test.findById(req.params.id);
  if (!test) {
    throw new AppError('Mock test not found', 404, 'NOT_FOUND');
  }

  if (!isResultReleased(test, new Date())) {
    throw new AppError('Leaderboard will be available once results are released.', 403, 'RESULTS_NOT_RELEASED');
  }

  const { search = '', page = '1', limit = '9' } = req.query as {
    search?: string;
    page?: string;
    limit?: string;
  };

  const lb = await computeTestLeaderboard(test, req.user!.id);
  let filtered = lb.entries;
  if (search.trim()) {
    const q = search.trim().toLowerCase();
    filtered = filtered.filter((e) => e.displayName.toLowerCase().includes(q));
  }

  const pageNum = Math.max(1, Number(page) || 1);
  const limitNum = Math.max(1, Math.min(100, Number(limit) || 9));
  const start = (pageNum - 1) * limitNum;
  const paginated = filtered.slice(start, start + limitNum);

  res.json({
    success: true,
    data: {
      test: {
        _id: test._id,
        title: test.title,
        testCode: test.testCode,
        totalMarks: test.examConfig.totalMarks
      },
      myEntry: lb.myEntry,
      myPercentile: lb.myPercentile,
      totalRanked: lb.totalRanked,
      totalFiltered: filtered.length,
      page: pageNum,
      limit: limitNum,
      entries: paginated
    }
  });
}

export async function streamAttemptPdf(req: AuthenticatedRequest, res: Response): Promise<void> {
  const attempt = await TestAttempt.findOne({
    _id: req.params.id,
    studentId: req.user!.id
  });

  if (!attempt) {
    throw new AppError('Attempt not found.', 404, 'NOT_FOUND');
  }

  const test = await Test.findById(attempt.testId);
  if (!test) {
    throw new AppError('Associated test not found.', 404, 'NOT_FOUND');
  }

  const sync = await syncAndAutoExpireAttempt(attempt, test.durationMinutes * 60, new Date());
  if (sync.expired || attempt.status !== 'in_progress') {
    throw new AppError(
      'PDF access denied: attempt is not currently active.',
      403,
      'PDF_ACCESS_DENIED'
    );
  }

  const streamed = await streamStoredFile(test.pdf, res, {
    'Content-Type': 'application/pdf',
    'Content-Disposition': 'inline; filename="exam-document.pdf"',
    'Cache-Control': 'no-store, no-cache, must-revalidate, private',
    'Pragma': 'no-cache',
    'X-Content-Type-Options': 'nosniff'
  });

  if (!streamed) {
    throw new AppError('Test PDF file is missing from storage.', 404, 'PDF_NOT_FOUND');
  }
}

export async function streamStudentQuestionImage(req: AuthenticatedRequest, res: Response): Promise<void> {
  const attempt = await TestAttempt.findOne({
    _id: req.params.id,
    studentId: req.user!.id
  });

  if (!attempt || !['in_progress', 'completed'].includes(attempt.status)) {
    throw new AppError('Image access denied.', 403, 'IMAGE_ACCESS_DENIED');
  }

  const q = await Question.findOne({
    _id: req.params.questionId,
    testId: attempt.testId
  });

  if (!q || !q.questionImage) {
    throw new AppError('Question image not found.', 404, 'NOT_FOUND');
  }

  const streamed = await streamStoredFile(q.questionImage, res, {
    'Content-Type': q.questionImage.mimeType || 'image/png',
    'Cache-Control': 'private, max-age=300'
  });

  if (!streamed) {
    throw new AppError('Question image not found.', 404, 'NOT_FOUND');
  }
}

export async function getStudentProfile(req: AuthenticatedRequest, res: Response): Promise<void> {
  const user = await User.findById(req.user!.id).select('-passwordHash').lean();
  if (!user) {
    throw new AppError('User not found.', 404, 'NOT_FOUND');
  }

  const completedAttempts = await TestAttempt.find({
    studentId: req.user!.id,
    status: 'completed'
  })
    .populate('testId', 'title subject testCode')
    .sort({ submittedAt: -1, updatedAt: -1 })
    .lean();

  const totalAttempts = completedAttempts.length;
  let evaluatedCount = 0;
  let sumScore = 0;
  let highestScore: number | null = null;
  let sumAccuracy = 0;
  let totalCorrect = 0;
  let totalIncorrect = 0;
  let totalStudyTimeSeconds = 0;
  let bestAttempt: {
    attemptId: string;
    attemptCode: string;
    testTitle: string;
    subject: string;
    totalScore: number;
    maxScore: number;
    accuracyPercent: number;
    submittedAt?: Date;
  } | null = null;

  const sectionTotals = new Map<
    string,
    { totalQuestions: number; attempted: number; correct: number; incorrect: number; score: number; maxScore: number }
  >();

  for (const att of completedAttempts) {
    totalStudyTimeSeconds += att.durationUsedSeconds || 0;
    const testObj = att.testId as unknown as { title?: string; subject?: string } | null;
    const r = att.result;
    if (r && r.hasAnswerKey) {
      evaluatedCount++;
      sumScore += r.totalScore;
      sumAccuracy += r.accuracyPercent;
      totalCorrect += r.correct;
      totalIncorrect += r.incorrect;

      if (highestScore === null || r.totalScore > highestScore) {
        highestScore = r.totalScore;
        bestAttempt = {
          attemptId: att._id.toString(),
          attemptCode: att.attemptCode,
          testTitle: testObj?.title || 'Mock Test',
          subject: testObj?.subject || 'General',
          totalScore: r.totalScore,
          maxScore: r.maxScore,
          accuracyPercent: r.accuracyPercent,
          submittedAt: att.submittedAt
        };
      }

      for (const sec of r.sectionWise || []) {
        const prev = sectionTotals.get(sec.section) || {
          totalQuestions: 0,
          attempted: 0,
          correct: 0,
          incorrect: 0,
          score: 0,
          maxScore: 0
        };
        prev.totalQuestions += sec.total || 0;
        prev.attempted += sec.attempted || 0;
        prev.correct += sec.correct || 0;
        prev.incorrect += sec.incorrect || 0;
        prev.score += sec.score || 0;
        prev.maxScore += sec.maxScore || 0;
        sectionTotals.set(sec.section, prev);
      }
    }
  }

  const recentAttempts = completedAttempts.slice(0, 10).map((att) => {
    const testObj = att.testId as unknown as { title?: string; subject?: string; testCode?: string } | null;
    return {
      attemptId: att._id.toString(),
      attemptCode: att.attemptCode,
      testTitle: testObj?.title || 'Mock Test',
      subject: testObj?.subject || 'General',
      hasAnswerKey: Boolean(att.result?.hasAnswerKey),
      totalScore: att.result?.totalScore ?? 0,
      maxScore: att.result?.maxScore ?? 0,
      accuracyPercent: att.result?.accuracyPercent ?? 0,
      correct: att.result?.correct ?? 0,
      incorrect: att.result?.incorrect ?? 0,
      durationUsedSeconds: att.durationUsedSeconds || 0,
      submittedAt: att.submittedAt || att.updatedAt
    };
  });

  const subjectWise = Array.from(sectionTotals.entries()).map(([section, s]) => ({
    section,
    totalQuestions: s.totalQuestions,
    attempted: s.attempted,
    correct: s.correct,
    incorrect: s.incorrect,
    score: Math.round(s.score * 100) / 100,
    maxScore: Math.round(s.maxScore * 100) / 100,
    accuracyPercent: s.attempted > 0 ? Math.round((s.correct / s.attempted) * 1000) / 10 : 0
  }));

  res.json({
    success: true,
    data: {
      user: {
        id: user._id.toString(),
        name: user.name,
        email: user.email,
        role: user.role,
        studentCode: user.studentCode,
        targetExam: user.targetExam || '',
        isActive: user.isActive,
        createdAt: user.createdAt,
        lastLoginAt: user.lastLoginAt
      },
      performance: {
        totalAttempts,
        evaluatedAttempts: evaluatedCount,
        averageScore: evaluatedCount > 0 ? Math.round((sumScore / evaluatedCount) * 100) / 100 : null,
        highestScore,
        averageAccuracy: evaluatedCount > 0 ? Math.round((sumAccuracy / evaluatedCount) * 10) / 10 : null,
        totalCorrect,
        totalIncorrect,
        totalStudyTimeSeconds,
        bestAttempt,
        recentAttempts,
        subjectWise
      }
    }
  });
}

export async function updateStudentProfile(req: AuthenticatedRequest, res: Response): Promise<void> {
  const parsed = updateProfileSchema.parse(req.body);
  const user = await User.findById(req.user!.id);
  if (!user) {
    throw new AppError('User not found.', 404, 'NOT_FOUND');
  }

  user.name = parsed.name;
  user.targetExam = parsed.targetExam || '';
  await user.save();

  res.json({
    success: true,
    data: {
      id: user._id.toString(),
      name: user.name,
      email: user.email,
      role: user.role,
      studentCode: user.studentCode,
      targetExam: user.targetExam || '',
      isActive: user.isActive,
      createdAt: user.createdAt,
      lastLoginAt: user.lastLoginAt
    }
  });
}

function extractIncorrectQuestionsForAttempt(
  attemptResponses: Array<{ questionId: { toString(): string }; selectedOption?: string | null }>,
  questions: Array<{
    _id: { toString(): string };
    questionNumber: number;
    section: string;
    questionText: string;
    questionImage?: { storedName?: string };
    options: { A: string; B: string; C: string; D: string };
    marks: number;
    negativeMarks: number;
    isBonus?: boolean;
    isExcluded?: boolean;
    language?: 'en' | 'hi' | 'bilingual';
    correctAnswer?: string | null;
    acceptedAnswers?: string[];
    explanation?: string;
  }>
) {
  const responseMap = new Map<string, string | null>();
  for (const r of attemptResponses || []) {
    const qId = r.questionId.toString();
    responseMap.set(qId, r.selectedOption || null);
  }

  const seenQuestionIds = new Set<string>();
  const wrongQuestions: Array<{
    _id: string;
    questionNumber: number;
    section: string;
    questionText: string;
    hasImage: boolean;
    options: { A: string; B: string; C: string; D: string };
    marks: number;
    negativeMarks: number;
    language: 'en' | 'hi' | 'bilingual';
    selectedOption: string;
    correctAnswer: string | null;
    acceptedAnswers: string[];
    explanation: string;
  }> = [];

  for (const q of questions) {
    if (q.isExcluded || q.isBonus) continue;
    const qId = q._id.toString();
    if (seenQuestionIds.has(qId)) continue;
    seenQuestionIds.add(qId);

    const selectedOption = responseMap.get(qId) || null;
    if (!selectedOption || !['A', 'B', 'C', 'D'].includes(selectedOption)) continue;

    const accepted = new Set<string>(q.acceptedAnswers || []);
    if (q.correctAnswer) accepted.add(q.correctAnswer);
    if (accepted.size === 0 || accepted.has(selectedOption)) continue;

    wrongQuestions.push({
      _id: qId,
      questionNumber: q.questionNumber,
      section: q.section,
      questionText: q.questionText,
      hasImage: Boolean(q.questionImage?.storedName),
      options: q.options,
      marks: q.marks,
      negativeMarks: q.negativeMarks,
      language: q.language || 'en',
      selectedOption,
      correctAnswer: q.correctAnswer || null,
      acceptedAnswers: Array.from(accepted),
      explanation: q.explanation || ''
    });
  }

  return wrongQuestions;
}

export async function listWrongQuestionsDayWise(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  const attempts = await TestAttempt.find({
    studentId: req.user!.id,
    status: 'completed'
  })
    .sort({ submittedAt: -1, createdAt: -1 })
    .lean();

  if (attempts.length === 0) {
    res.json({ success: true, data: [] });
    return;
  }

  const testIds = Array.from(new Set(attempts.map((a) => a.testId.toString())));
  const tests = await Test.find({ _id: { $in: testIds } }).lean();
  const testMap = new Map(tests.map((t) => [t._id.toString(), t]));

  const now = new Date();
  const releasedTestIds = tests
    .filter((t) => isResultReleased(t, now) && Boolean(t.examConfig?.revealAnswersAfterSubmit))
    .map((t) => t._id);

  const allQuestions =
    releasedTestIds.length > 0
      ? await Question.find({ testId: { $in: releasedTestIds }, isExcluded: false })
          .sort({ displayOrder: 1, questionNumber: 1 })
          .lean()
      : [];

  const questionsByTest = new Map<string, typeof allQuestions>();
  for (const q of allQuestions) {
    const tid = q.testId.toString();
    const arr = questionsByTest.get(tid) || [];
    arr.push(q);
    questionsByTest.set(tid, arr);
  }

  const summaries = [];
  for (const attempt of attempts) {
    const test = testMap.get(attempt.testId.toString());
    if (!test) continue;

    const released = isResultReleased(test, now);
    const revealSolutions = Boolean(test.examConfig?.revealAnswersAfterSubmit);
    if (!released || !revealSolutions) continue;

    const testQuestions = questionsByTest.get(test._id.toString()) || [];
    const wrongQuestions = extractIncorrectQuestionsForAttempt(
      attempt.responses || [],
      testQuestions
    );

    const attemptDate = attempt.submittedAt || attempt.createdAt;
    summaries.push({
      attemptId: attempt._id.toString(),
      attemptCode: attempt.attemptCode,
      testId: test._id.toString(),
      testTitle: test.title,
      subject: test.subject,
      testCode: test.testCode,
      submittedAt: attemptDate,
      wrongCount: wrongQuestions.length,
      totalQuestions: testQuestions.length,
      score: attempt.result?.totalScore ?? null,
      maxScore: attempt.result?.maxScore ?? null
    });
  }

  res.json({ success: true, data: summaries });
}

export async function getAttemptWrongQuestions(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  const attempt = await TestAttempt.findOne({
    _id: req.params.attemptId,
    studentId: req.user!.id
  });

  if (!attempt) {
    throw new AppError('Attempt not found.', 404, 'NOT_FOUND');
  }

  if (attempt.status !== 'completed') {
    throw new AppError('Wrong questions are only available after submission.', 400, 'NOT_SUBMITTED');
  }

  const test = await Test.findById(attempt.testId).lean();
  if (!test) {
    throw new AppError('Test not found.', 404, 'NOT_FOUND');
  }

  const released = isResultReleased(test, new Date());
  const revealSolutions = Boolean(test.examConfig?.revealAnswersAfterSubmit);

  if (!released || !revealSolutions) {
    res.json({
      success: true,
      data: {
        resultsReleased: released,
        revealSolutions,
        attempt: {
          _id: attempt._id,
          attemptCode: attempt.attemptCode,
          submittedAt: attempt.submittedAt || attempt.createdAt
        },
        test: {
          _id: test._id,
          title: test.title,
          subject: test.subject,
          testCode: test.testCode
        },
        wrongQuestions: []
      }
    });
    return;
  }

  const questions = await Question.find({ testId: test._id, isExcluded: false })
    .sort({ displayOrder: 1, questionNumber: 1 })
    .lean();

  const wrongQuestions = extractIncorrectQuestionsForAttempt(attempt.responses || [], questions);

  res.json({
    success: true,
    data: {
      resultsReleased: true,
      revealSolutions: true,
      attempt: {
        _id: attempt._id,
        attemptCode: attempt.attemptCode,
        submittedAt: attempt.submittedAt || attempt.createdAt,
        score: attempt.result?.totalScore ?? null,
        maxScore: attempt.result?.maxScore ?? null
      },
      test: {
        _id: test._id,
        title: test.title,
        subject: test.subject,
        testCode: test.testCode
      },
      wrongQuestions
    }
  });
}
