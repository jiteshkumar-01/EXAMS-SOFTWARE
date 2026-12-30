import fs from 'fs';
import { Response } from 'express';
import { AuthenticatedRequest } from '../middleware/auth.js';
import { StudyTimetable, IStudyTimetable, IDailySchedule } from '../models/StudyTimetable.js';
import { StudentStudyProgress } from '../models/StudentStudyProgress.js';
import { AdminAuditLog } from '../models/AdminAuditLog.js';
import { AppError } from '../utils/errors.js';
import {
  copyStoredPdf,
  deleteStoredPdf,
  streamStoredFile,
  validateAndProcessPdf
} from '../services/pdfService.js';
import {
  createTimetableSchema,
  studyTaskSchema,
  updateTimetableSchema
} from '../validators/schemas.js';

function sanitizeTimetable(t: IStudyTimetable | Record<string, unknown>) {
  const obj =
    typeof (t as IStudyTimetable).toObject === 'function'
      ? (t as IStudyTimetable).toObject()
      : { ...t };
  const pdf = (obj as Record<string, unknown>).pdf as Record<string, unknown> | undefined;
  return {
    ...obj,
    pdfPath: undefined,
    hasPdf: Boolean(pdf?.storagePath),
    pdf: pdf?.storagePath
      ? {
          originalName: pdf.originalName,
          sizeBytes: pdf.sizeBytes,
          pageCount: pdf.pageCount
        }
      : undefined
  };
}

function computeTotalDays(startDate: Date, endDate: Date): number {
  const startUtc = Date.UTC(startDate.getUTCFullYear(), startDate.getUTCMonth(), startDate.getUTCDate());
  const endUtc = Date.UTC(endDate.getUTCFullYear(), endDate.getUTCMonth(), endDate.getUTCDate());
  if (endUtc < startUtc) {
    throw new AppError('End date must be on or after start date.', 400, 'INVALID_DATE_RANGE');
  }
  const diffDays = Math.floor((endUtc - startUtc) / (1000 * 60 * 60 * 24)) + 1;
  return Math.max(1, Math.min(365, diffDays));
}

function buildDefaultSchedules(startDate: Date, totalDays: number): IDailySchedule[] {
  const list: IDailySchedule[] = [];
  for (let d = 1; d <= totalDays; d++) {
    const dt = new Date(startDate);
    dt.setUTCDate(dt.getUTCDate() + (d - 1));
    list.push({ dayNumber: d, date: dt, title: '', tasks: [] } as IDailySchedule);
  }
  return list;
}

export async function listAdminTimetables(_req: AuthenticatedRequest, res: Response): Promise<void> {
  const timetables = await StudyTimetable.find().sort({ createdAt: -1 }).lean();
  res.json({
    success: true,
    data: timetables.map((t) => sanitizeTimetable(t))
  });
}

export async function getAdminTimetableById(req: AuthenticatedRequest, res: Response): Promise<void> {
  const timetable = await StudyTimetable.findById(req.params.id).lean();
  if (!timetable) {
    throw new AppError('Study timetable not found.', 404, 'NOT_FOUND');
  }
  res.json({ success: true, data: sanitizeTimetable(timetable) });
}

export async function createAdminTimetable(req: AuthenticatedRequest, res: Response): Promise<void> {
  const body = { ...req.body };
  if (typeof body.dailySchedules === 'string') {
    try {
      body.dailySchedules = JSON.parse(body.dailySchedules);
    } catch {
      throw new AppError('Invalid dailySchedules JSON.', 400, 'VALIDATION_ERROR');
    }
  }

  const parsed = createTimetableSchema.parse(body);
  const startDate = new Date(parsed.startDate);
  const endDate = new Date(parsed.endDate);
  if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) {
    throw new AppError('Invalid start or end date.', 400, 'INVALID_DATE');
  }

  const totalDays = computeTotalDays(startDate, endDate);

  let pdfMeta: IStudyTimetable['pdf'] | undefined;
  let pdfPath: string | undefined;
  let pdfGridFsId: string | undefined;
  if (req.file) {
    const processed = await validateAndProcessPdf(
      req.file.buffer,
      req.file.originalname,
      req.file.mimetype
    );
    pdfPath = processed.storagePath;
    pdfGridFsId = processed.gridFsId;
    pdfMeta = {
      originalName: processed.originalName,
      storedName: processed.storedName,
      storagePath: processed.storagePath,
      gridFsId: processed.gridFsId,
      mimeType: processed.mimeType,
      sizeBytes: processed.sizeBytes,
      pageCount: processed.pageCount
    };
  }

  const schedules =
    parsed.dailySchedules && parsed.dailySchedules.length > 0
      ? parsed.dailySchedules.map((d) => {
          const dt = d.date ? new Date(d.date) : new Date(startDate);
          if (!d.date) dt.setUTCDate(dt.getUTCDate() + (d.dayNumber - 1));
          return {
            dayNumber: d.dayNumber,
            date: dt,
            title: d.title || '',
            tasks: d.tasks
          };
        })
      : buildDefaultSchedules(startDate, totalDays);

  try {
    const timetable = await StudyTimetable.create({
      title: parsed.title,
      examCategory: parsed.examCategory,
      description: parsed.description,
      startDate,
      endDate,
      totalDays,
      pdfPath,
      pdf: pdfMeta,
      dailySchedules: schedules,
      isPublished: Boolean(parsed.isPublished),
      createdBy: req.user!.id
    });

    await AdminAuditLog.create({
      adminId: req.user!.id,
      action: 'CREATE_STUDY_TIMETABLE',
      targetType: 'study_timetable',
      targetId: timetable._id,
      details: { title: timetable.title, examCategory: timetable.examCategory, totalDays },
      ipAddress: req.ip
    });

    res.status(201).json({ success: true, data: sanitizeTimetable(timetable) });
  } catch (err) {
    if (pdfPath || pdfGridFsId) await deleteStoredPdf(pdfPath, pdfGridFsId);
    throw err;
  }
}

export async function updateAdminTimetable(req: AuthenticatedRequest, res: Response): Promise<void> {
  const timetable = await StudyTimetable.findById(req.params.id);
  if (!timetable) {
    throw new AppError('Study timetable not found.', 404, 'NOT_FOUND');
  }

  const parsed = updateTimetableSchema.parse(req.body);
  if (parsed.title !== undefined) timetable.title = parsed.title;
  if (parsed.examCategory !== undefined) timetable.examCategory = parsed.examCategory;
  if (parsed.description !== undefined) timetable.description = parsed.description;
  if (parsed.startDate !== undefined) timetable.startDate = new Date(parsed.startDate);
  if (parsed.endDate !== undefined) timetable.endDate = new Date(parsed.endDate);
  if (parsed.isPublished !== undefined) timetable.isPublished = parsed.isPublished;

  timetable.totalDays = computeTotalDays(timetable.startDate, timetable.endDate);

  if (parsed.dailySchedules !== undefined) {
    timetable.dailySchedules = parsed.dailySchedules.map((d) => {
      const dt = d.date ? new Date(d.date) : new Date(timetable.startDate);
      if (!d.date) dt.setUTCDate(dt.getUTCDate() + (d.dayNumber - 1));
      return {
        dayNumber: d.dayNumber,
        date: dt,
        title: d.title || '',
        tasks: d.tasks
      } as unknown as IDailySchedule;
    });
  }

  timetable.updatedBy = req.user!.id as unknown as typeof timetable.updatedBy;
  await timetable.save();

  res.json({ success: true, data: sanitizeTimetable(timetable) });
}

export async function deleteAdminTimetable(req: AuthenticatedRequest, res: Response): Promise<void> {
  const timetable = await StudyTimetable.findById(req.params.id);
  if (!timetable) {
    throw new AppError('Study timetable not found.', 404, 'NOT_FOUND');
  }

  const pdfPath = timetable.pdf?.storagePath;
  const pdfGridFsId = timetable.pdf?.gridFsId;
  await Promise.all([
    StudyTimetable.findByIdAndDelete(timetable._id),
    StudentStudyProgress.deleteMany({ timetableId: timetable._id })
  ]);

  if (pdfPath || pdfGridFsId) await deleteStoredPdf(pdfPath, pdfGridFsId);

  await AdminAuditLog.create({
    adminId: req.user!.id,
    action: 'DELETE_STUDY_TIMETABLE',
    targetType: 'study_timetable',
    targetId: timetable._id,
    details: { title: timetable.title },
    ipAddress: req.ip
  });

  res.json({ success: true, message: 'Study timetable deleted.' });
}

export async function publishAdminTimetable(req: AuthenticatedRequest, res: Response): Promise<void> {
  const timetable = await StudyTimetable.findById(req.params.id);
  if (!timetable) {
    throw new AppError('Study timetable not found.', 404, 'NOT_FOUND');
  }

  timetable.isPublished =
    req.body?.isPublished !== undefined ? Boolean(req.body.isPublished) : !timetable.isPublished;
  timetable.updatedBy = req.user!.id as unknown as typeof timetable.updatedBy;
  await timetable.save();

  res.json({ success: true, data: sanitizeTimetable(timetable) });
}

export async function duplicateAdminTimetable(req: AuthenticatedRequest, res: Response): Promise<void> {
  const source = await StudyTimetable.findById(req.params.id).lean();
  if (!source) {
    throw new AppError('Study timetable not found.', 404, 'NOT_FOUND');
  }

  let copiedPdf: IStudyTimetable['pdf'] | undefined;
  let copiedPdfPath: string | undefined;
  if (source.pdf?.storagePath || source.pdf?.gridFsId) {
    try {
      const copy = await copyStoredPdf(source.pdf.storagePath, source.pdf.gridFsId);
      copiedPdfPath = copy.storagePath;
      copiedPdf = {
        originalName: source.pdf.originalName,
        storedName: copy.storedName,
        storagePath: copy.storagePath,
        gridFsId: copy.gridFsId,
        mimeType: source.pdf.mimeType,
        sizeBytes: source.pdf.sizeBytes,
        pageCount: source.pdf.pageCount
      };
    } catch {
      // Source PDF missing; duplicate without PDF
    }
  }

  const clonedSchedules = (source.dailySchedules || []).map((day) => ({
    dayNumber: day.dayNumber,
    date: day.date,
    title: day.title || '',
    tasks: (day.tasks || []).map((t) => ({
      subject: t.subject,
      topic: t.topic,
      description: t.description,
      estimatedMinutes: t.estimatedMinutes,
      priority: t.priority,
      resourcePath: t.resourcePath
    }))
  }));

  const clone = await StudyTimetable.create({
    title: `${source.title} (Copy)`,
    examCategory: source.examCategory,
    description: source.description,
    startDate: source.startDate,
    endDate: source.endDate,
    totalDays: source.totalDays,
    pdfPath: copiedPdfPath,
    pdf: copiedPdf,
    dailySchedules: clonedSchedules,
    isPublished: false,
    createdBy: req.user!.id
  });

  res.status(201).json({ success: true, data: sanitizeTimetable(clone) });
}

export async function uploadTimetablePdf(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.file) {
    throw new AppError('A PDF file is required.', 400, 'FILE_REQUIRED');
  }
  const timetable = await StudyTimetable.findById(req.params.id);
  if (!timetable) {
    throw new AppError('Study timetable not found.', 404, 'NOT_FOUND');
  }

  const processed = await validateAndProcessPdf(
    req.file.buffer,
    req.file.originalname,
    req.file.mimetype
  );
  const oldPath = timetable.pdf?.storagePath;
  const oldGridFsId = timetable.pdf?.gridFsId;

  timetable.pdfPath = processed.storagePath;
  timetable.pdf = {
    originalName: processed.originalName,
    storedName: processed.storedName,
    storagePath: processed.storagePath,
    gridFsId: processed.gridFsId,
    mimeType: processed.mimeType,
    sizeBytes: processed.sizeBytes,
    pageCount: processed.pageCount
  };
  timetable.updatedBy = req.user!.id as unknown as typeof timetable.updatedBy;
  await timetable.save();

  if (oldPath || oldGridFsId) await deleteStoredPdf(oldPath, oldGridFsId);

  res.json({ success: true, data: sanitizeTimetable(timetable) });
}

export async function deleteTimetablePdf(req: AuthenticatedRequest, res: Response): Promise<void> {
  const timetable = await StudyTimetable.findById(req.params.id);
  if (!timetable) {
    throw new AppError('Study timetable not found.', 404, 'NOT_FOUND');
  }

  const oldPath = timetable.pdf?.storagePath;
  const oldGridFsId = timetable.pdf?.gridFsId;
  timetable.pdfPath = undefined;
  timetable.pdf = undefined;
  timetable.updatedBy = req.user!.id as unknown as typeof timetable.updatedBy;
  await timetable.save();

  if (oldPath || oldGridFsId) await deleteStoredPdf(oldPath, oldGridFsId);

  res.json({ success: true, data: sanitizeTimetable(timetable) });
}

export async function streamAdminTimetablePdf(req: AuthenticatedRequest, res: Response): Promise<void> {
  const timetable = await StudyTimetable.findById(req.params.id).lean();
  if (!timetable || !timetable.pdf) {
    throw new AppError('Timetable PDF not found.', 404, 'PDF_NOT_FOUND');
  }

  const safeFilename = encodeURIComponent(timetable.pdf.originalName || 'study-plan.pdf');
  const streamed = await streamStoredFile(timetable.pdf, res, {
    'Content-Type': 'application/pdf',
    'Content-Disposition': `inline; filename*=UTF-8''${safeFilename}`,
    'Cache-Control': 'no-store, private'
  });

  if (!streamed) {
    throw new AppError('Timetable PDF not found.', 404, 'PDF_NOT_FOUND');
  }
}

export async function addDailyTask(req: AuthenticatedRequest, res: Response): Promise<void> {
  const timetable = await StudyTimetable.findById(req.params.id);
  if (!timetable) {
    throw new AppError('Study timetable not found.', 404, 'NOT_FOUND');
  }

  const dayNumber = Number(req.params.dayNumber);
  if (!Number.isInteger(dayNumber) || dayNumber < 1) {
    throw new AppError('Invalid day number.', 400, 'VALIDATION_ERROR');
  }

  const taskData = studyTaskSchema.parse(req.body);
  let day = timetable.dailySchedules.find((d) => d.dayNumber === dayNumber);
  if (!day) {
    const dt = new Date(timetable.startDate);
    dt.setUTCDate(dt.getUTCDate() + (dayNumber - 1));
    timetable.dailySchedules.push({
      dayNumber,
      date: dt,
      title: '',
      tasks: []
    } as unknown as IDailySchedule);
    day = timetable.dailySchedules[timetable.dailySchedules.length - 1];
  }

  day.tasks.push(taskData as unknown as IDailySchedule['tasks'][number]);
  timetable.dailySchedules.sort((a, b) => a.dayNumber - b.dayNumber);
  await timetable.save();

  res.status(201).json({ success: true, data: sanitizeTimetable(timetable) });
}

export async function updateDailyTask(req: AuthenticatedRequest, res: Response): Promise<void> {
  const timetable = await StudyTimetable.findById(req.params.id);
  if (!timetable) {
    throw new AppError('Study timetable not found.', 404, 'NOT_FOUND');
  }

  const dayNumber = Number(req.params.dayNumber);
  const day = timetable.dailySchedules.find((d) => d.dayNumber === dayNumber);
  if (!day) {
    throw new AppError('Day schedule not found.', 404, 'NOT_FOUND');
  }

  const task = day.tasks.find((t) => t._id.toString() === req.params.taskId);
  if (!task) {
    throw new AppError('Study task not found.', 404, 'NOT_FOUND');
  }

  const parsed = studyTaskSchema.partial().parse(req.body);
  if (parsed.subject !== undefined) task.subject = parsed.subject;
  if (parsed.topic !== undefined) task.topic = parsed.topic;
  if (parsed.description !== undefined) task.description = parsed.description;
  if (parsed.estimatedMinutes !== undefined) task.estimatedMinutes = parsed.estimatedMinutes;
  if (parsed.priority !== undefined) task.priority = parsed.priority;
  if (parsed.resourcePath !== undefined) task.resourcePath = parsed.resourcePath;

  await timetable.save();
  res.json({ success: true, data: sanitizeTimetable(timetable) });
}

export async function deleteDailyTask(req: AuthenticatedRequest, res: Response): Promise<void> {
  const timetable = await StudyTimetable.findById(req.params.id);
  if (!timetable) {
    throw new AppError('Study timetable not found.', 404, 'NOT_FOUND');
  }

  const dayNumber = Number(req.params.dayNumber);
  const day = timetable.dailySchedules.find((d) => d.dayNumber === dayNumber);
  if (!day) {
    throw new AppError('Day schedule not found.', 404, 'NOT_FOUND');
  }

  const before = day.tasks.length;
  day.tasks = day.tasks.filter((t) => t._id.toString() !== req.params.taskId);
  if (day.tasks.length === before) {
    throw new AppError('Study task not found.', 404, 'NOT_FOUND');
  }

  await timetable.save();
  res.json({ success: true, data: sanitizeTimetable(timetable) });
}
