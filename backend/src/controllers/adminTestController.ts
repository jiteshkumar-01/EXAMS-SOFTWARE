import path from 'path';
import { Response } from 'express';
import { AuthenticatedRequest } from '../middleware/auth.js';
import { Test } from '../models/Test.js';
import { Question } from '../models/Question.js';
import { TestAttempt } from '../models/TestAttempt.js';
import { TestCategory } from '../models/TestCategory.js';
import { AdminAuditLog } from '../models/AdminAuditLog.js';
import { AppError } from '../utils/errors.js';
import { generateCode } from '../utils/auth.js';
import {
  copyStoredPdf,
  deleteStoredPdf,
  validateAndProcessPdf
} from '../services/pdfService.js';
import { extractQuestionsFromPdfBuffer, parseAnswerKeyDetailed } from '../services/pdfExtractionService.js';
import { createTestSchema, publishTestSchema, updateTestSchema } from '../validators/schemas.js';

import { generateSscGdTemplatePdf } from '../services/templateService.js';

export async function downloadSscGdTemplatePdf(_req: AuthenticatedRequest, res: Response): Promise<void> {
  const buffer = await generateSscGdTemplatePdf();
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', 'attachment; filename="SSC-GD-Mock-Test-Template.pdf"');
  res.setHeader('Content-Length', String(buffer.length));
  res.send(buffer);
}

export async function listCategories(_req: AuthenticatedRequest, res: Response): Promise<void> {
  const categories = await TestCategory.find({ isActive: true }).sort({ name: 1 }).lean();
  res.json({ success: true, data: categories });
}

export async function listTests(req: AuthenticatedRequest, res: Response): Promise<void> {
  const { status, search } = req.query as { status?: string; search?: string };
  const filter: Record<string, unknown> = {};
  if (status && status !== 'all') filter.status = status;
  if (search?.trim()) {
    const regex = new RegExp(search.trim(), 'i');
    filter.$or = [{ title: regex }, { subject: regex }, { testCode: regex }];
  }

  const tests = await Test.find(filter)
    .populate('categoryId', 'name slug')
    .populate('createdBy', 'name email')
    .sort({ createdAt: -1 })
    .lean();

  const testIds = tests.map((t) => t._id);
  const counts = await TestAttempt.aggregate([
    { $match: { testId: { $in: testIds } } },
    {
      $group: {
        _id: '$testId',
        totalAttempts: { $sum: 1 },
        activeAttempts: { $sum: { $cond: [{ $eq: ['$status', 'in_progress'] }, 1, 0] } },
        lockedAttempts: { $sum: { $cond: [{ $eq: ['$status', 'locked'] }, 1, 0] } },
        completedAttempts: { $sum: { $cond: [{ $eq: ['$status', 'completed'] }, 1, 0] } }
      }
    }
  ]);

  const countMap = new Map(counts.map((c) => [c._id.toString(), c]));
  const data = tests.map((t) => ({
    ...t,
    stats: countMap.get(t._id.toString()) || {
      totalAttempts: 0,
      activeAttempts: 0,
      lockedAttempts: 0,
      completedAttempts: 0
    }
  }));

  res.json({ success: true, data });
}

export async function getTestById(req: AuthenticatedRequest, res: Response): Promise<void> {
  const test = await Test.findById(req.params.id)
    .populate('categoryId', 'name slug')
    .populate('createdBy', 'name email')
    .lean();

  if (!test) {
    throw new AppError('Mock test not found', 404, 'NOT_FOUND');
  }

  res.json({ success: true, data: test });
}

export async function uploadAndCreateTest(req: AuthenticatedRequest, res: Response): Promise<void> {
  const files = req.files as Record<string, Express.Multer.File[]> | undefined;
  const questionPdfFile = req.file || files?.pdf?.[0];
  const answerKeyPdfFile = files?.answerKeyPdf?.[0];

  if (!questionPdfFile) {
    throw new AppError('A Question Paper PDF file is required.', 400, 'FILE_REQUIRED');
  }

  const pdfInfo = await validateAndProcessPdf(
    questionPdfFile.buffer,
    questionPdfFile.originalname,
    questionPdfFile.mimetype
  );

  // Prevent duplicate test creation on accidental retry within 15 seconds
  const recentDuplicate = await Test.findOne({
    createdBy: req.user!.id,
    'pdf.sha256': pdfInfo.sha256,
    createdAt: { $gte: new Date(Date.now() - 15000) }
  });
  if (recentDuplicate) {
    await deleteStoredPdf(pdfInfo.storagePath);
    res.status(200).json({ success: true, data: recentDuplicate });
    return;
  }

  const baseName = path.basename(
    questionPdfFile.originalname,
    path.extname(questionPdfFile.originalname)
  );
  const rawBody = {
    title: req.body.title || pdfInfo.metadata.title || baseName.replace(/[_-]+/g, ' '),
    subject: req.body.subject || pdfInfo.metadata.subject || 'General',
    categoryId: req.body.categoryId || undefined,
    description: req.body.description || '',
    instructions:
      req.body.instructions ||
      'Select one option per question. Use Save & Next to record your answer, or Mark for Review to revisit later.',
    durationMinutes: req.body.durationMinutes || 60,
    maxAttempts: req.body.maxAttempts || 1,
    status: 'draft', // Always start as draft until extraction is reviewed/verified
    availableFrom: req.body.availableFrom || undefined,
    availableUntil: req.body.availableUntil || undefined,
    securityPolicy: req.body.securityPolicy
      ? typeof req.body.securityPolicy === 'string'
        ? JSON.parse(req.body.securityPolicy)
        : req.body.securityPolicy
      : undefined
  };

  let createdTestId: string | null = null;
  let answerKeyStoragePath: string | undefined;
  try {
    const parsed = createTestSchema.parse(rawBody);

    // Run PDF-to-Interactive Exam Extraction Engine
    const extraction = await extractQuestionsFromPdfBuffer(questionPdfFile.buffer);
    pdfInfo.extractedTextSnippet = extraction.extractedTextSnippet;

    let answerKeyInfo: {
      originalName: string;
      storedName: string;
      storagePath: string;
      sizeBytes: number;
      pageCount: number;
    } | undefined;

    if (answerKeyPdfFile) {
      const akMeta = await validateAndProcessPdf(
        answerKeyPdfFile.buffer,
        answerKeyPdfFile.originalname,
        answerKeyPdfFile.mimetype
      );
      answerKeyStoragePath = akMeta.storagePath;
      answerKeyInfo = {
        originalName: akMeta.originalName,
        storedName: akMeta.storedName,
        storagePath: akMeta.storagePath,
        sizeBytes: akMeta.sizeBytes,
        pageCount: akMeta.pageCount
      };

      const answerMap = await parseAnswerKeyDetailed(answerKeyPdfFile.buffer);
      let missingAnswersCount = 0;
      for (const q of extraction.questions) {
        const entry = answerMap.get(q.questionNumber);
        if (entry) {
          q.correctAnswer = entry.answer;
          q.acceptedAnswers = [entry.answer];
          q.extraction.answerConfidence = entry.confidence;
          if (entry.explanation) q.explanation = entry.explanation;
        } else {
          missingAnswersCount++;
        }
      }
      extraction.summary.missingAnswersCount = missingAnswersCount;
    }

    const marksPerCorrect = Number(req.body.marksPerCorrect ?? 2);
    const negativeMarksPerWrong = Number(req.body.negativeMarksPerWrong ?? 0.5);
    const unattemptedMarks = Number(req.body.unattemptedMarks ?? 0);
    const qualifyingScore =
      req.body.qualifyingScore !== undefined && req.body.qualifyingScore !== ''
        ? Number(req.body.qualifyingScore)
        : null;
    const resultReleaseMode = (req.body.resultReleaseMode || 'immediate') as
      | 'immediate'
      | 'after_window'
      | 'manual';

    const sectionMap = new Map<string, number>();
    for (const q of extraction.questions) {
      sectionMap.set(q.section, (sectionMap.get(q.section) || 0) + 1);
    }

    const test = await Test.create({
      testCode: generateCode('MT', 6),
      title: parsed.title,
      subject: parsed.subject,
      categoryId: parsed.categoryId || undefined,
      description: parsed.description,
      instructions: parsed.instructions,
      customInstructions: req.body.customInstructions || '',
      durationMinutes: parsed.durationMinutes,
      maxAttempts: parsed.maxAttempts,
      status: 'draft',
      availableFrom: parsed.availableFrom ? new Date(parsed.availableFrom) : undefined,
      availableUntil: parsed.availableUntil ? new Date(parsed.availableUntil) : undefined,
      pdf: pdfInfo,
      answerKeyPdf: answerKeyInfo,
      examConfig: {
        totalQuestions: extraction.questions.length,
        totalMarks: Math.round(extraction.questions.length * marksPerCorrect * 100) / 100,
        marksPerCorrect,
        negativeMarksPerWrong,
        unattemptedMarks,
        qualifyingScore,
        allowSectionNavigation: true,
        shuffleQuestions: false,
        shuffleOptions: false,
        revealAnswersAfterSubmit: true,
        resultReleaseMode,
        resultsReleased: resultReleaseMode === 'immediate',
        rankingPolicy: 'best',
        leaderboardDisplayPolicy: 'full_name',
        sections: Array.from(sectionMap.entries()).map(([name, questionCount]) => ({
          name,
          questionCount
        }))
      },
      extractionSummary: extraction.summary,
      securityPolicy: parsed.securityPolicy,
      createdBy: req.user!.id
    });
    createdTestId = test._id.toString();

    if (extraction.questions.length > 0) {
      await Question.insertMany(
        extraction.questions.map((q) => ({
          ...q,
          testId: test._id,
          questionCode: generateCode('Q', 6),
          marks: marksPerCorrect,
          negativeMarks: negativeMarksPerWrong,
          unattemptedMarks
        }))
      );
    }

    await AdminAuditLog.create({
      adminId: req.user!.id,
      action: 'CREATE_TEST_FROM_PDF',
      targetType: 'test',
      targetId: test._id,
      details: {
        testCode: test.testCode,
        title: test.title,
        pageCount: pdfInfo.pageCount,
        extractedQuestions: extraction.questions.length,
        hasAnswerKeyPdf: Boolean(answerKeyPdfFile)
      },
      ipAddress: req.ip
    });

    res.status(201).json({ success: true, data: test });
  } catch (err) {
    if (createdTestId) {
      await Question.deleteMany({ testId: createdTestId }).catch(() => {});
      await Test.findByIdAndDelete(createdTestId).catch(() => {});
    }
    await deleteStoredPdf(pdfInfo.storagePath);
    if (answerKeyStoragePath) await deleteStoredPdf(answerKeyStoragePath);
    throw err;
  }
}

export async function replaceTestPdf(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.file) {
    throw new AppError('A PDF file is required.', 400, 'FILE_REQUIRED');
  }

  const test = await Test.findById(req.params.id);
  if (!test) {
    throw new AppError('Mock test not found', 404, 'NOT_FOUND');
  }

  const newPdfInfo = await validateAndProcessPdf(
    req.file.buffer,
    req.file.originalname,
    req.file.mimetype
  );

  const oldPath = test.pdf.storagePath;
  const oldGridFsId = test.pdf.gridFsId;
  test.pdf = newPdfInfo;
  test.updatedBy = req.user!.id as unknown as typeof test.updatedBy;
  await test.save();

  await deleteStoredPdf(oldPath, oldGridFsId);

  await AdminAuditLog.create({
    adminId: req.user!.id,
    action: 'REPLACE_TEST_PDF',
    targetType: 'test',
    targetId: test._id,
    details: { testCode: test.testCode, newPageCount: newPdfInfo.pageCount },
    ipAddress: req.ip
  });

  res.json({ success: true, data: test });
}

export async function updateTest(req: AuthenticatedRequest, res: Response): Promise<void> {
  const parsed = updateTestSchema.parse(req.body);
  const test = await Test.findById(req.params.id);
  if (!test) {
    throw new AppError('Mock test not found', 404, 'NOT_FOUND');
  }

  if (parsed.title !== undefined) test.title = parsed.title;
  if (parsed.subject !== undefined) test.subject = parsed.subject;
  if (parsed.categoryId !== undefined) {
    test.categoryId = (parsed.categoryId || undefined) as unknown as typeof test.categoryId;
  }
  if (parsed.description !== undefined) test.description = parsed.description;
  if (parsed.instructions !== undefined) test.instructions = parsed.instructions;
  if (parsed.durationMinutes !== undefined) test.durationMinutes = parsed.durationMinutes;
  if (parsed.maxAttempts !== undefined) test.maxAttempts = parsed.maxAttempts;
  if (parsed.status !== undefined) test.status = parsed.status;
  if (parsed.availableFrom !== undefined) {
    test.availableFrom = parsed.availableFrom ? new Date(parsed.availableFrom) : undefined;
  }
  if (parsed.availableUntil !== undefined) {
    test.availableUntil = parsed.availableUntil ? new Date(parsed.availableUntil) : undefined;
  }
  if (parsed.securityPolicy !== undefined) {
    test.securityPolicy = { ...test.securityPolicy, ...parsed.securityPolicy };
  }

  test.updatedBy = req.user!.id as unknown as typeof test.updatedBy;
  await test.save();

  await AdminAuditLog.create({
    adminId: req.user!.id,
    action: 'UPDATE_TEST',
    targetType: 'test',
    targetId: test._id,
    details: { testCode: test.testCode },
    ipAddress: req.ip
  });

  res.json({ success: true, data: test });
}

export async function publishTest(req: AuthenticatedRequest, res: Response): Promise<void> {
  const parsed = publishTestSchema.parse(req.body || {});
  const test = await Test.findById(req.params.id);
  if (!test) {
    throw new AppError('Mock test not found', 404, 'NOT_FOUND');
  }

  if (['published', 'active'].includes(parsed.status)) {
    const qCount = await Question.countDocuments({ testId: test._id });
    if (qCount === 0) {
      throw new AppError(
        'Cannot publish a mock test with 0 questions. Extract or add questions first.',
        400,
        'NO_QUESTIONS'
      );
    }

    const allActiveQuestions = await Question.find({ testId: test._id, isExcluded: { $ne: true } }).lean();
    const { detectCorruptedDevanagari } = await import('../utils/unicode.js');
    const corruptedCount = allActiveQuestions.filter((q) => {
      const combined = `${q.questionText} ${q.options?.A || ''} ${q.options?.B || ''} ${q.options?.C || ''} ${q.options?.D || ''}`;
      return detectCorruptedDevanagari(combined).corrupted;
    }).length;

    if (corruptedCount > 0) {
      throw new AppError(
        `${corruptedCount} question(s) have corrupted Hindi text or legacy font encoding. Fix or exclude them in Extraction Studio before publishing.`,
        400,
        'CORRUPTED_QUESTIONS_BLOCKED'
      );
    }

    const unverifiedCritical = allActiveQuestions.filter((q) =>
      ['flagged', 'needs_review', 'ocr_required'].includes(q.extraction?.status || '')
    ).length;

    if (unverifiedCritical > 0 && req.body?.confirmVerified !== true) {
      throw new AppError(
        `${unverifiedCritical} question(s) still require review or verification. Please review them in Extraction Studio before publishing.`,
        400,
        'QUALITY_CHECK_FAILED'
      );
    }

    test.extractionSummary.verifiedByAdmin = true;
  }

  test.status = parsed.status;
  if (parsed.availableFrom !== undefined) {
    test.availableFrom = parsed.availableFrom ? new Date(parsed.availableFrom) : undefined;
  }
  if (parsed.availableUntil !== undefined) {
    test.availableUntil = parsed.availableUntil ? new Date(parsed.availableUntil) : undefined;
  }
  test.updatedBy = req.user!.id as unknown as typeof test.updatedBy;
  await test.save();

  await AdminAuditLog.create({
    adminId: req.user!.id,
    action: 'CHANGE_TEST_STATUS',
    targetType: 'test',
    targetId: test._id,
    details: { testCode: test.testCode, status: test.status },
    ipAddress: req.ip
  });

  res.json({ success: true, data: test });
}

export async function duplicateTest(req: AuthenticatedRequest, res: Response): Promise<void> {
  const source = await Test.findById(req.params.id).lean();
  if (!source) {
    throw new AppError('Mock test not found', 404, 'NOT_FOUND');
  }

  const copied = await copyStoredPdf(source.pdf.storagePath, source.pdf.gridFsId);

  const duplicate = await Test.create({
    testCode: generateCode('MT', 6),
    title: `${source.title} (Copy)`,
    subject: source.subject,
    categoryId: source.categoryId,
    description: source.description,
    instructions: source.instructions,
    durationMinutes: source.durationMinutes,
    maxAttempts: source.maxAttempts,
    status: 'draft',
    pdf: {
      ...source.pdf,
      storedName: copied.storedName,
      storagePath: copied.storagePath,
      gridFsId: copied.gridFsId
    },
    examConfig: source.examConfig,
    extractionSummary: source.extractionSummary,
    securityPolicy: source.securityPolicy,
    createdBy: req.user!.id
  });

  const sourceQuestions = await Question.find({ testId: source._id }).lean();
  if (sourceQuestions.length > 0) {
    await Question.insertMany(
      sourceQuestions.map(({ _id, createdAt, updatedAt, ...rest }) => ({
        ...rest,
        testId: duplicate._id,
        questionCode: generateCode('Q', 6)
      }))
    );
  }

  await AdminAuditLog.create({
    adminId: req.user!.id,
    action: 'DUPLICATE_TEST',
    targetType: 'test',
    targetId: duplicate._id,
    details: { sourceTestId: source._id.toString(), newTestCode: duplicate.testCode },
    ipAddress: req.ip
  });

  res.status(201).json({ success: true, data: duplicate });
}

export async function deleteTest(req: AuthenticatedRequest, res: Response): Promise<void> {
  const test = await Test.findById(req.params.id);
  if (!test) {
    throw new AppError('Mock test not found', 404, 'NOT_FOUND');
  }

  const activeCount = await TestAttempt.countDocuments({
    testId: test._id,
    status: { $in: ['in_progress', 'locked'] }
  });
  if (activeCount > 0) {
    throw new AppError(
      'Cannot delete a test with active or locked student attempts. Cancel or archive it first.',
      400,
      'ACTIVE_ATTEMPTS_EXIST'
    );
  }

  const storagePath = test.pdf.storagePath;
  const gridFsId = test.pdf.gridFsId;
  await Question.deleteMany({ testId: test._id });
  await test.deleteOne();
  await deleteStoredPdf(storagePath, gridFsId);

  await AdminAuditLog.create({
    adminId: req.user!.id,
    action: 'DELETE_TEST',
    targetType: 'test',
    targetId: test._id,
    details: { testCode: test.testCode, title: test.title },
    ipAddress: req.ip
  });

  res.json({ success: true, message: 'Mock test deleted successfully.' });
}

export async function getTestParticipants(req: AuthenticatedRequest, res: Response): Promise<void> {
  const attempts = await TestAttempt.find({ testId: req.params.id })
    .populate('studentId', 'name email studentCode isActive')
    .sort({ createdAt: -1 })
    .lean();

  res.json({ success: true, data: attempts });
}
