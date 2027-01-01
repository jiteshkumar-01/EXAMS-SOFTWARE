import { Response } from 'express';
import { AuthenticatedRequest } from '../middleware/auth.js';
import { AnswerOption, Question } from '../models/Question.js';
import { Test } from '../models/Test.js';
import { TestAttempt } from '../models/TestAttempt.js';
import { AdminAuditLog } from '../models/AdminAuditLog.js';
import { AppError } from '../utils/errors.js';
import { generateCode } from '../utils/auth.js';
import { normalizeDevanagariText, validateQuestionUnicode } from '../utils/unicode.js';
import {
  readStoredPdfBuffer,
  saveQuestionImage,
  streamStoredFile
} from '../services/pdfService.js';
import {
  extractQuestionsFromPdfBuffer,
  parseAnswerKeyDetailed,
  runHindiOcrOnImageBuffer
} from '../services/pdfExtractionService.js';
import { computeTestAnalytics, recalculateTestAttempts } from '../services/evaluationService.js';

export async function recalculateTestFromQuestions(testId: string) {
  const test = await Test.findById(testId);
  if (!test) return null;

  const questions = await Question.find({ testId }).sort({ displayOrder: 1, questionNumber: 1 });
  const sectionMap = new Map<string, number>();
  let totalMarks = 0;
  let activeQuestions = 0;
  let parsedOptionsCount = 0;
  let missingOptionsCount = 0;
  let missingAnswersCount = 0;
  let ocrRequiredCount = 0;
  let missingDiagramsCount = 0;
  let unverifiedCount = 0;
  let verifiedCount = 0;
  let needsReviewCount = 0;
  let flaggedCount = 0;
  let excludedCount = 0;
  const seenNumbers = new Set<number>();

  for (const q of questions) {
    if (q.isExcluded) {
      excludedCount++;
    } else {
      activeQuestions++;
      sectionMap.set(q.section, (sectionMap.get(q.section) || 0) + 1);
      totalMarks += q.marks;
    }
    seenNumbers.add(q.questionNumber);
    const filled = (['A', 'B', 'C', 'D'] as AnswerOption[]).filter((k) => Boolean(q.options[k])).length;
    parsedOptionsCount += filled;
    if (filled < 4) missingOptionsCount++;
    if (!q.isExcluded && !q.isBonus && !q.correctAnswer && (!q.acceptedAnswers || q.acceptedAnswers.length === 0)) {
      missingAnswersCount++;
    }
    if (
      q.extraction.status === 'ocr_required' ||
      q.extraction.flags.includes('OCR_VERIFICATION_REQUIRED')
    ) {
      ocrRequiredCount++;
    }
    if (q.extraction.flags.includes('IMAGE_DETECTED_ON_PAGE') && !q.questionImage?.storedName) {
      missingDiagramsCount++;
    }
    if (q.extraction.status === 'verified') {
      verifiedCount++;
    } else {
      unverifiedCount++;
      if (q.extraction.status === 'needs_review') needsReviewCount++;
      else flaggedCount++;
    }
  }

  const missingQuestionNumbers: number[] = [];
  if (questions.length >= 3) {
    const maxQ = Math.min(Math.max(...questions.map((q) => q.questionNumber)), 300);
    for (let n = 1; n <= maxQ; n++) {
      if (!seenNumbers.has(n)) missingQuestionNumbers.push(n);
    }
  }

  test.examConfig.totalQuestions = activeQuestions;
  test.examConfig.totalMarks = Math.round(totalMarks * 100) / 100;
  test.examConfig.sections = Array.from(sectionMap.entries()).map(([name, questionCount]) => ({
    name,
    questionCount
  }));

  test.extractionSummary.extractedQuestions = questions.length;
  test.extractionSummary.parsedOptionsCount = parsedOptionsCount;
  test.extractionSummary.missingOptionsCount = missingOptionsCount;
  test.extractionSummary.missingAnswersCount = missingAnswersCount;
  test.extractionSummary.ocrRequiredCount = ocrRequiredCount;
  test.extractionSummary.missingDiagramsCount = missingDiagramsCount;
  test.extractionSummary.missingQuestionNumbers = missingQuestionNumbers;
  test.extractionSummary.verifiedCount = verifiedCount;
  test.extractionSummary.needsReviewCount = needsReviewCount;
  test.extractionSummary.flaggedCount = flaggedCount;
  test.extractionSummary.excludedCount = excludedCount;
  test.extractionSummary.verifiedByAdmin = questions.length > 0 && unverifiedCount === 0;
  test.extractionSummary.answerKeyVerified = activeQuestions > 0 && missingAnswersCount === 0;

  await test.save();
  return test;
}

export async function getTestQuestions(req: AuthenticatedRequest, res: Response): Promise<void> {
  const test = await Test.findById(req.params.id).lean();
  if (!test) {
    throw new AppError('Mock test not found', 404, 'NOT_FOUND');
  }

  const [questions, evaluatedCount] = await Promise.all([
    Question.find({ testId: test._id }).sort({ displayOrder: 1, questionNumber: 1 }).lean(),
    TestAttempt.countDocuments({ testId: test._id, status: 'completed' })
  ]);

  res.json({
    success: true,
    data: {
      test,
      questions,
      evaluatedAttemptsCount: evaluatedCount
    }
  });
}

export async function addQuestion(req: AuthenticatedRequest, res: Response): Promise<void> {
  const test = await Test.findById(req.params.id);
  if (!test) {
    throw new AppError('Mock test not found', 404, 'NOT_FOUND');
  }

  const count = await Question.countDocuments({ testId: test._id });
  const body = req.body;

  const cleanText = normalizeDevanagariText(body.questionText || '');
  const cleanOpts = {
    A: normalizeDevanagariText(body.options?.A || ''),
    B: normalizeDevanagariText(body.options?.B || ''),
    C: normalizeDevanagariText(body.options?.C || ''),
    D: normalizeDevanagariText(body.options?.D || '')
  };
  const cleanExplanation = normalizeDevanagariText(body.explanation || '');

  for (const field of [cleanText, cleanOpts.A, cleanOpts.B, cleanOpts.C, cleanOpts.D, cleanExplanation]) {
    const check = validateQuestionUnicode(field);
    if (!check.valid) {
      throw new AppError(check.reason || 'Invalid Unicode text in question.', 400, 'INVALID_UNICODE_TEXT');
    }
  }

  const q = await Question.create({
    testId: test._id,
    questionCode: generateCode('Q', 6),
    questionNumber: Number(body.questionNumber) || count + 1,
    section: (body.section || 'General').trim(),
    questionText: cleanText,
    options: cleanOpts,
    correctAnswer: body.correctAnswer || null,
    acceptedAnswers: body.correctAnswer ? [body.correctAnswer] : [],
    isBonus: Boolean(body.isBonus),
    isExcluded: Boolean(body.isExcluded),
    explanation: cleanExplanation,
    marks: body.marks !== undefined ? Number(body.marks) : test.examConfig.marksPerCorrect,
    negativeMarks:
      body.negativeMarks !== undefined ? Number(body.negativeMarks) : test.examConfig.negativeMarksPerWrong,
    unattemptedMarks: test.examConfig.unattemptedMarks ?? 0,
    language: body.language || 'en',
    questionType: body.questionType || 'mcq',
    displayOrder: count + 1,
    extraction: {
      confidence: 1,
      answerConfidence: body.correctAnswer ? 1 : 0,
      status: 'verified',
      flags: [],
      sourcePage: Number(body.sourcePage) || 1
    }
  });

  const updatedTest = await recalculateTestFromQuestions(test._id.toString());
  res.status(201).json({ success: true, data: { question: q, test: updatedTest } });
}

export async function updateQuestion(req: AuthenticatedRequest, res: Response): Promise<void> {
  const q = await Question.findOne({ _id: req.params.questionId, testId: req.params.id });
  if (!q) {
    throw new AppError('Question not found', 404, 'NOT_FOUND');
  }

  const body = req.body;
  const evaluatedCount = await TestAttempt.countDocuments({
    testId: req.params.id,
    status: 'completed'
  });

  const answerChanged =
    (body.correctAnswer !== undefined && body.correctAnswer !== q.correctAnswer) ||
    body.isBonus !== undefined ||
    body.isExcluded !== undefined ||
    body.acceptedAnswers !== undefined;

  if (evaluatedCount > 0 && answerChanged && body.confirmRecalculate !== true) {
    throw new AppError(
      `This test already has ${evaluatedCount} evaluated attempt(s). Confirm recalculation to update the answer key and recompute scores.`,
      409,
      'CONFIRM_RECALCULATE_REQUIRED'
    );
  }

  if (body.questionNumber !== undefined) q.questionNumber = Number(body.questionNumber);
  if (body.section !== undefined) q.section = String(body.section).trim() || 'General';
  if (body.questionText !== undefined) {
    const cleaned = normalizeDevanagariText(String(body.questionText));
    const check = validateQuestionUnicode(cleaned);
    if (!check.valid) {
      throw new AppError(check.reason || 'Invalid Unicode text.', 400, 'INVALID_UNICODE_TEXT');
    }
    q.questionText = cleaned;
  }
  if (body.options) {
    const nextOpts = {
      A: body.options.A !== undefined ? normalizeDevanagariText(String(body.options.A)) : q.options.A,
      B: body.options.B !== undefined ? normalizeDevanagariText(String(body.options.B)) : q.options.B,
      C: body.options.C !== undefined ? normalizeDevanagariText(String(body.options.C)) : q.options.C,
      D: body.options.D !== undefined ? normalizeDevanagariText(String(body.options.D)) : q.options.D
    };
    for (const val of Object.values(nextOpts)) {
      const check = validateQuestionUnicode(val);
      if (!check.valid) {
        throw new AppError(check.reason || 'Invalid Unicode text in option.', 400, 'INVALID_UNICODE_TEXT');
      }
    }
    q.options = nextOpts;
  }
  if (body.correctAnswer !== undefined) {
    q.correctAnswer = ['A', 'B', 'C', 'D'].includes(body.correctAnswer) ? body.correctAnswer : null;
    if (q.correctAnswer && (!body.acceptedAnswers || body.acceptedAnswers.length === 0)) {
      q.acceptedAnswers = [q.correctAnswer];
    }
    q.extraction.answerConfidence = q.correctAnswer ? 1 : 0;
  }
  if (Array.isArray(body.acceptedAnswers)) {
    q.acceptedAnswers = body.acceptedAnswers.filter((a: string) =>
      ['A', 'B', 'C', 'D'].includes(a)
    );
  }
  if (body.isBonus !== undefined) q.isBonus = Boolean(body.isBonus);
  if (body.isExcluded !== undefined) q.isExcluded = Boolean(body.isExcluded);
  if (body.explanation !== undefined) {
    const cleanExp = normalizeDevanagariText(String(body.explanation));
    const check = validateQuestionUnicode(cleanExp);
    if (!check.valid) {
      throw new AppError(check.reason || 'Invalid Unicode text in explanation.', 400, 'INVALID_UNICODE_TEXT');
    }
    q.explanation = cleanExp;
  }
  if (body.marks !== undefined) q.marks = Number(body.marks);
  if (body.negativeMarks !== undefined) q.negativeMarks = Number(body.negativeMarks);
  if (body.language !== undefined) q.language = body.language;
  if (body.displayOrder !== undefined) q.displayOrder = Number(body.displayOrder);
  if (body.sourceCrop && typeof body.sourceCrop === 'object') {
    q.extraction.sourceCrop = {
      page: Number(body.sourceCrop.page) || q.extraction.sourcePage || 1,
      x: Number(body.sourceCrop.x) || 0,
      y: Number(body.sourceCrop.y) || 0,
      width: Number(body.sourceCrop.width) || 1,
      height: Number(body.sourceCrop.height) || 0.25,
      confidence: Number(body.sourceCrop.confidence) || 1
    };
    if (q.extraction.sourceCrop.page) {
      q.extraction.sourcePage = q.extraction.sourceCrop.page;
    }
  }

  if (body.status && ['verified', 'needs_review', 'flagged', 'ocr_required'].includes(body.status)) {
    if (body.status === 'verified' && !q.isExcluded) {
      const { detectCorruptedDevanagari } = await import('../utils/unicode.js');
      const combinedText = [q.questionText, q.options.A, q.options.B, q.options.C, q.options.D].join(' ');
      if (detectCorruptedDevanagari(combinedText).corrupted) {
        throw new AppError(
          'Cannot mark question as verified while Hindi text is corrupted or uses legacy encoding.',
          400,
          'HINDI_ENCODING_CORRUPTED'
        );
      }
      const filledCount = (['A', 'B', 'C', 'D'] as AnswerOption[]).filter((k) => Boolean(q.options[k])).length;
      if (filledCount < 4) {
        throw new AppError(
          'Cannot mark question as verified while any option (A-D) is empty.',
          400,
          'INCOMPLETE_OPTIONS'
        );
      }
    }
    q.extraction.status = body.status;
    if (body.status === 'verified') {
      q.extraction.flags = [];
      q.extraction.confidence = 1;
    }
  } else {
    const filled = (['A', 'B', 'C', 'D'] as AnswerOption[]).filter((k) => Boolean(q.options[k])).length;
    if (filled === 4) {
      const { detectCorruptedDevanagari } = await import('../utils/unicode.js');
      const combinedText = [q.questionText, q.options.A, q.options.B, q.options.C, q.options.D].join(' ');
      const hindiCorrupted = detectCorruptedDevanagari(combinedText).corrupted;
      q.extraction.flags = q.extraction.flags.filter(
        (f) => f !== 'MISSING_OPTIONS' && f !== 'INCOMPLETE_QUESTION_TEXT' && (!hindiCorrupted ? f !== 'HINDI_ENCODING_CORRUPTED' : true)
      );
      if (q.extraction.flags.length === 0 && !hindiCorrupted) {
        q.extraction.status = 'verified';
        q.extraction.confidence = 1;
      }
    }
  }

  await q.save();

  let recalculatedCount = 0;
  if (evaluatedCount > 0 && answerChanged && body.confirmRecalculate === true) {
    recalculatedCount = await recalculateTestAttempts(String(req.params.id));
    await AdminAuditLog.create({
      adminId: req.user!.id,
      action: 'RECALCULATE_AFTER_ANSWER_KEY_EDIT',
      targetType: 'test',
      targetId: q.testId,
      details: {
        questionNumber: q.questionNumber,
        newCorrectAnswer: q.correctAnswer,
        isBonus: q.isBonus,
        isExcluded: q.isExcluded,
        recalculatedAttempts: recalculatedCount
      },
      ipAddress: req.ip
    });
  }

  const updatedTest = await recalculateTestFromQuestions(String(req.params.id));
  res.json({ success: true, data: { question: q, test: updatedTest, recalculatedCount } });
}

export async function uploadQuestionImage(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.file) {
    throw new AppError('Image file is required.', 400, 'FILE_REQUIRED');
  }

  const q = await Question.findOne({ _id: req.params.questionId, testId: req.params.id });
  if (!q) {
    throw new AppError('Question not found', 404, 'NOT_FOUND');
  }

  const saved = await saveQuestionImage(req.file.buffer, req.file.originalname, req.file.mimetype);
  q.questionImage = saved;
  q.questionType = 'image_mcq';
  q.extraction.flags = q.extraction.flags.filter((f) => f !== 'IMAGE_DETECTED_ON_PAGE');
  if (q.extraction.flags.length === 0) {
    q.extraction.status = 'verified';
  }
  await q.save();

  const updatedTest = await recalculateTestFromQuestions(String(req.params.id));
  res.json({ success: true, data: { question: q, test: updatedTest } });
}

export async function ocrQuestionImage(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.file) {
    throw new AppError('Image file is required for OCR.', 400, 'FILE_REQUIRED');
  }
  const q = await Question.findOne({ _id: req.params.questionId, testId: req.params.id });
  if (!q) {
    throw new AppError('Question not found', 404, 'NOT_FOUND');
  }

  const lang = typeof req.body?.lang === 'string' && req.body.lang.trim() ? req.body.lang.trim() : 'hin+eng';
  try {
    const ocr = await runHindiOcrOnImageBuffer(req.file.buffer, lang);
    res.json({ success: true, data: ocr });
  } catch (err) {
    throw new AppError(
      err instanceof Error ? `Hindi OCR failed: ${err.message}` : 'Hindi OCR failed.',
      500,
      'OCR_FAILED'
    );
  }
}

export async function deleteQuestion(req: AuthenticatedRequest, res: Response): Promise<void> {
  const q = await Question.findOneAndDelete({ _id: req.params.questionId, testId: req.params.id });
  if (!q) {
    throw new AppError('Question not found', 404, 'NOT_FOUND');
  }

  const updatedTest = await recalculateTestFromQuestions(String(req.params.id));
  res.json({ success: true, data: { test: updatedTest } });
}

export async function bulkUpdateQuestions(req: AuthenticatedRequest, res: Response): Promise<void> {
  const { questionIds, section, marks, negativeMarks, markVerified, isExcluded, reprocess } = req.body as {
    questionIds?: string[];
    section?: string;
    marks?: number;
    negativeMarks?: number;
    markVerified?: boolean;
    isExcluded?: boolean;
    reprocess?: boolean;
  };

  const filter: Record<string, unknown> = { testId: req.params.id };
  if (questionIds && questionIds.length > 0) {
    filter._id = { $in: questionIds };
  }

  if (reprocess) {
    const test = await Test.findById(req.params.id);
    if (!test) throw new AppError('Mock test not found', 404, 'NOT_FOUND');
    const buffer = await readStoredPdfBuffer(test.pdf);
    if (!buffer) throw new AppError('Original PDF file is missing from storage.', 404, 'PDF_NOT_FOUND');
    const extraction = await extractQuestionsFromPdfBuffer(buffer);
    const candidates = await Question.find(filter).lean();
    const bulkOps: Array<Record<string, unknown>> = [];
    for (const c of candidates) {
      const match = extraction.questions.find((eq) => eq.questionNumber === c.questionNumber);
      if (!match) continue;
      bulkOps.push({
        updateOne: {
          filter: { _id: c._id },
          update: {
            $set: {
              section: match.section,
              questionText: match.questionText,
              options: match.options,
              language: match.language,
              'extraction.confidence': match.extraction.confidence,
              'extraction.status': match.extraction.status,
              'extraction.flags': match.extraction.flags,
              'extraction.sourcePage': match.extraction.sourcePage,
              'extraction.sourceCrop': match.extraction.sourceCrop
            }
          }
        }
      });
    }
    if (bulkOps.length > 0) {
      await Question.bulkWrite(bulkOps as Parameters<typeof Question.bulkWrite>[0]);
    }
  }

  const update: Record<string, unknown> = {};
  if (section !== undefined && section.trim()) update.section = section.trim();
  if (marks !== undefined) update.marks = Number(marks);
  if (negativeMarks !== undefined) update.negativeMarks = Number(negativeMarks);
  if (isExcluded !== undefined) update.isExcluded = Boolean(isExcluded);

  if (Object.keys(update).length > 0) {
    await Question.updateMany(filter, { $set: update });
  }

  if (markVerified) {
    const { detectCorruptedDevanagari } = await import('../utils/unicode.js');
    const candidates = await Question.find(filter).lean();
    const validIds: unknown[] = [];
    for (const c of candidates) {
      if (c.isExcluded) {
        validIds.push(c._id);
        continue;
      }
      if (!c.questionText || c.questionText.trim().length < 3) continue;
      const filledCount = (['A', 'B', 'C', 'D'] as AnswerOption[]).filter((k) =>
        Boolean(c.options?.[k]?.trim())
      ).length;
      if (filledCount < 4) continue;
      const combinedText = [
        c.questionText || '',
        c.options?.A || '',
        c.options?.B || '',
        c.options?.C || '',
        c.options?.D || ''
      ].join(' ');
      if (detectCorruptedDevanagari(combinedText).corrupted) continue;
      validIds.push(c._id);
    }
    if (validIds.length > 0) {
      await Question.updateMany(
        { _id: { $in: validIds } },
        {
          $set: {
            'extraction.status': 'verified',
            'extraction.flags': [],
            'extraction.confidence': 1
          }
        }
      );
    }
  }
  const updatedTest = await recalculateTestFromQuestions(String(req.params.id));
  const questions = await Question.find({ testId: String(req.params.id) })
    .sort({ displayOrder: 1, questionNumber: 1 })
    .lean();

  res.json({ success: true, data: { test: updatedTest, questions } });
}

export async function importAnswerKey(req: AuthenticatedRequest, res: Response): Promise<void> {
  const test = await Test.findById(req.params.id);
  if (!test) {
    throw new AppError('Mock test not found', 404, 'NOT_FOUND');
  }

  const evaluatedCount = await TestAttempt.countDocuments({
    testId: test._id,
    status: 'completed'
  });

  const confirmRecalc = req.body?.confirmRecalculate === true || req.body?.confirmRecalculate === 'true';
  if (evaluatedCount > 0 && !confirmRecalc) {
    throw new AppError(
      `This test has ${evaluatedCount} evaluated attempt(s). Confirm recalculation before overwriting the answer key.`,
      409,
      'CONFIRM_RECALCULATE_REQUIRED'
    );
  }

  const mapping = new Map<number, { answer: AnswerOption; confidence: number; explanation?: string }>();

  if (req.file) {
    const parsed = await parseAnswerKeyDetailed(req.file.buffer);
    for (const [k, v] of parsed.entries()) mapping.set(k, v);
  } else if (typeof req.body.answerKeyText === 'string' && req.body.answerKeyText.trim()) {
    const parsed = await parseAnswerKeyDetailed(req.body.answerKeyText);
    for (const [k, v] of parsed.entries()) mapping.set(k, v);
  } else if (req.body.answers && typeof req.body.answers === 'object') {
    for (const [k, v] of Object.entries(req.body.answers as Record<string, string>)) {
      const num = Number(k);
      const ans = String(v).toUpperCase() as AnswerOption;
      if (num > 0 && ['A', 'B', 'C', 'D'].includes(ans)) {
        mapping.set(num, { answer: ans, confidence: 1 });
      }
    }
  }

  if (mapping.size === 0) {
    throw new AppError(
      'No valid question-to-answer mappings found in the provided key.',
      400,
      'EMPTY_ANSWER_KEY'
    );
  }

  let updatedCount = 0;
  for (const [questionNumber, entry] of mapping.entries()) {
    const setObj: Record<string, unknown> = {
      correctAnswer: entry.answer,
      acceptedAnswers: [entry.answer],
      'extraction.answerConfidence': entry.confidence
    };
    if (entry.explanation) setObj.explanation = entry.explanation;

    const result = await Question.updateOne({ testId: test._id, questionNumber }, { $set: setObj });
    if (result.modifiedCount > 0 || result.matchedCount > 0) updatedCount++;
  }

  let recalculatedCount = 0;
  if (evaluatedCount > 0 && confirmRecalc) {
    recalculatedCount = await recalculateTestAttempts(test._id.toString());
  }

  await AdminAuditLog.create({
    adminId: req.user!.id,
    action: 'IMPORT_ANSWER_KEY',
    targetType: 'test',
    targetId: test._id,
    details: { matchedQuestions: updatedCount, recalculatedAttempts: recalculatedCount },
    ipAddress: req.ip
  });

  const updatedTest = await recalculateTestFromQuestions(test._id.toString());
  const questions = await Question.find({ testId: test._id })
    .sort({ displayOrder: 1, questionNumber: 1 })
    .lean();

  res.json({
    success: true,
    data: { updatedCount, recalculatedCount, test: updatedTest, questions }
  });
}

export async function updateExamConfig(req: AuthenticatedRequest, res: Response): Promise<void> {
  const test = await Test.findById(req.params.id);
  if (!test) {
    throw new AppError('Mock test not found', 404, 'NOT_FOUND');
  }

  const cfg = req.body;
  if (cfg.marksPerCorrect !== undefined) test.examConfig.marksPerCorrect = Number(cfg.marksPerCorrect);
  if (cfg.negativeMarksPerWrong !== undefined) {
    test.examConfig.negativeMarksPerWrong = Number(cfg.negativeMarksPerWrong);
  }
  if (cfg.unattemptedMarks !== undefined) {
    test.examConfig.unattemptedMarks = Number(cfg.unattemptedMarks);
  }
  if (cfg.qualifyingScore !== undefined) {
    test.examConfig.qualifyingScore =
      cfg.qualifyingScore === '' || cfg.qualifyingScore === null ? null : Number(cfg.qualifyingScore);
  }
  if (cfg.allowSectionNavigation !== undefined) {
    test.examConfig.allowSectionNavigation = Boolean(cfg.allowSectionNavigation);
  }
  if (cfg.shuffleQuestions !== undefined) test.examConfig.shuffleQuestions = Boolean(cfg.shuffleQuestions);
  if (cfg.shuffleOptions !== undefined) test.examConfig.shuffleOptions = Boolean(cfg.shuffleOptions);
  if (cfg.revealAnswersAfterSubmit !== undefined) {
    test.examConfig.revealAnswersAfterSubmit = Boolean(cfg.revealAnswersAfterSubmit);
  }
  if (cfg.resultReleaseMode !== undefined) {
    test.examConfig.resultReleaseMode = cfg.resultReleaseMode;
    if (cfg.resultReleaseMode === 'immediate') {
      test.examConfig.resultsReleased = true;
    } else if (cfg.resultReleaseMode === 'manual' && cfg.resultsReleased === undefined) {
      test.examConfig.resultsReleased = false;
    }
  }
  if (cfg.resultsReleased !== undefined) {
    test.examConfig.resultsReleased = Boolean(cfg.resultsReleased);
  }
  if (cfg.rankingPolicy !== undefined) test.examConfig.rankingPolicy = cfg.rankingPolicy;
  if (cfg.leaderboardDisplayPolicy !== undefined) {
    test.examConfig.leaderboardDisplayPolicy = cfg.leaderboardDisplayPolicy;
  }
  if (cfg.durationMinutes !== undefined) test.durationMinutes = Number(cfg.durationMinutes);
  if (cfg.instructions !== undefined) test.instructions = String(cfg.instructions);
  if (cfg.customInstructions !== undefined) test.customInstructions = String(cfg.customInstructions);

  if (cfg.applyMarksToAll) {
    await Question.updateMany(
      { testId: test._id },
      {
        $set: {
          marks: test.examConfig.marksPerCorrect,
          negativeMarks: test.examConfig.negativeMarksPerWrong,
          unattemptedMarks: test.examConfig.unattemptedMarks
        }
      }
    );
  }

  await test.save();
  const refreshed = await recalculateTestFromQuestions(test._id.toString());
  res.json({ success: true, data: refreshed });
}

export async function releaseTestResults(req: AuthenticatedRequest, res: Response): Promise<void> {
  const test = await Test.findById(req.params.id);
  if (!test) {
    throw new AppError('Mock test not found', 404, 'NOT_FOUND');
  }

  const released = req.body?.released !== undefined ? Boolean(req.body.released) : true;
  test.examConfig.resultsReleased = released;
  await test.save();

  await AdminAuditLog.create({
    adminId: req.user!.id,
    action: released ? 'RELEASE_TEST_RESULTS' : 'WITHHOLD_TEST_RESULTS',
    targetType: 'test',
    targetId: test._id,
    details: { testCode: test.testCode, resultsReleased: released },
    ipAddress: req.ip
  });

  res.json({ success: true, data: test });
}

export async function getTestAnalytics(req: AuthenticatedRequest, res: Response): Promise<void> {
  const analytics = await computeTestAnalytics(String(req.params.id));
  if (!analytics) {
    throw new AppError('Mock test not found', 404, 'NOT_FOUND');
  }
  res.json({ success: true, data: analytics });
}

export async function reprocessTestPdf(req: AuthenticatedRequest, res: Response): Promise<void> {
  const test = await Test.findById(req.params.id);
  if (!test) {
    throw new AppError('Mock test not found', 404, 'NOT_FOUND');
  }
  const buffer = await readStoredPdfBuffer(test.pdf);
  if (!buffer) {
    throw new AppError('Original PDF file is missing from storage.', 404, 'PDF_NOT_FOUND');
  }
  const extraction = await extractQuestionsFromPdfBuffer(buffer);
  const existingQuestions = await Question.find({ testId: test._id }).lean();

  const existingByNum = new Map(existingQuestions.map((q) => [q.questionNumber, q]));
  const preserveVerified = req.body?.preserveVerified !== false;

  const bulkOps: Array<Record<string, unknown>> = [];
  const extractedNums = new Set<number>();

  for (const cand of extraction.questions) {
    extractedNums.add(cand.questionNumber);
    const prev = existingByNum.get(cand.questionNumber);

    if (prev && preserveVerified && prev.extraction?.status === 'verified' && prev.extraction?.flags?.length === 0) {
      // Keep manually verified text/options, but update displayOrder if needed
      continue;
    }

    if (prev) {
      bulkOps.push({
        updateOne: {
          filter: { _id: prev._id },
          update: {
            $set: {
              section: cand.section,
              questionText: cand.questionText,
              options: cand.options,
              language: cand.language,
              displayOrder: cand.displayOrder,
              'extraction.confidence': cand.extraction.confidence,
              'extraction.status': cand.extraction.status,
              'extraction.flags': cand.extraction.flags,
              'extraction.sourcePage': cand.extraction.sourcePage,
              'extraction.sourceCrop': cand.extraction.sourceCrop
            }
          }
        }
      });
    } else {
      bulkOps.push({
        insertOne: {
          document: {
            ...cand,
            testId: test._id,
            questionCode: generateCode('Q', 6),
            marks: test.examConfig.marksPerCorrect,
            negativeMarks: test.examConfig.negativeMarksPerWrong,
            unattemptedMarks: test.examConfig.unattemptedMarks ?? 0
          }
        }
      });
    }
  }

  if (bulkOps.length > 0) {
    await Question.bulkWrite(bulkOps as Parameters<typeof Question.bulkWrite>[0]);
  }

  test.extractionSummary.duplicateWarnings = extraction.summary.duplicateWarnings;
  test.extractionSummary.numberingWarnings = extraction.summary.numberingWarnings;
  await test.save();

  await AdminAuditLog.create({
    adminId: req.user!.id,
    action: 'REPROCESS_PDF',
    targetType: 'test',
    targetId: test._id,
    details: {
      testCode: test.testCode,
      extractedQuestions: extraction.questions.length,
      updatedOrInserted: bulkOps.length
    },
    ipAddress: req.ip
  });

  const updatedTest = await recalculateTestFromQuestions(test._id.toString());
  const questions = await Question.find({ testId: test._id })
    .sort({ displayOrder: 1, questionNumber: 1 })
    .lean();

  res.json({ success: true, data: { test: updatedTest, questions } });
}

export async function reextractSingleQuestion(req: AuthenticatedRequest, res: Response): Promise<void> {
  const test = await Test.findById(req.params.id);
  if (!test) {
    throw new AppError('Mock test not found', 404, 'NOT_FOUND');
  }
  const q = await Question.findOne({ _id: req.params.questionId, testId: test._id });
  if (!q) {
    throw new AppError('Question not found', 404, 'NOT_FOUND');
  }
  const buffer = await readStoredPdfBuffer(test.pdf);
  if (!buffer) {
    throw new AppError('Original PDF file is missing from storage.', 404, 'PDF_NOT_FOUND');
  }
  const extraction = await extractQuestionsFromPdfBuffer(buffer);
  const match = extraction.questions.find((c) => c.questionNumber === q.questionNumber);
  if (!match) {
    throw new AppError(`Question #${q.questionNumber} could not be matched in the PDF.`, 404, 'NOT_FOUND');
  }

  q.section = match.section;
  q.questionText = match.questionText;
  q.options = match.options;
  q.language = match.language;
  q.extraction.confidence = match.extraction.confidence;
  q.extraction.status = match.extraction.status;
  q.extraction.flags = match.extraction.flags;
  q.extraction.sourcePage = match.extraction.sourcePage;
  q.extraction.sourceCrop = match.extraction.sourceCrop;
  await q.save();

  const updatedTest = await recalculateTestFromQuestions(test._id.toString());
  res.json({ success: true, data: { question: q, test: updatedTest } });
}

export async function streamAdminOriginalPdf(req: AuthenticatedRequest, res: Response): Promise<void> {
  const test = await Test.findById(req.params.id);
  if (!test) {
    throw new AppError('Mock test not found', 404, 'NOT_FOUND');
  }
  const safeName = encodeURIComponent(test.pdf.originalName || 'test.pdf');
  const streamed = await streamStoredFile(test.pdf, res, {
    'Content-Type': 'application/pdf',
    'Content-Disposition': `inline; filename*=UTF-8''${safeName}`
  });
  if (!streamed) {
    throw new AppError('Original PDF file not found', 404, 'PDF_NOT_FOUND');
  }
}

export async function streamAdminQuestionImage(req: AuthenticatedRequest, res: Response): Promise<void> {
  const q = await Question.findOne({ _id: req.params.questionId, testId: req.params.id });
  if (!q || !q.questionImage) {
    throw new AppError('Question image not found', 404, 'NOT_FOUND');
  }
  const streamed = await streamStoredFile(q.questionImage, res, {
    'Content-Type': q.questionImage.mimeType || 'image/png'
  });
  if (!streamed) {
    throw new AppError('Question image not found', 404, 'NOT_FOUND');
  }
}
