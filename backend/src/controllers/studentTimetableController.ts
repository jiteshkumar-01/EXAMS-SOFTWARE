import { Response } from 'express';
import { Types } from 'mongoose';
import { AuthenticatedRequest } from '../middleware/auth.js';
import { StudyTimetable, IStudyTimetable } from '../models/StudyTimetable.js';
import { StudentStudyProgress } from '../models/StudentStudyProgress.js';
import { AppError } from '../utils/errors.js';
import { streamStoredFile } from '../services/pdfService.js';
import { toggleTaskProgressSchema } from '../validators/schemas.js';

function sanitizeTimetableForStudent(t: IStudyTimetable | Record<string, unknown>) {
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

function computeScheduleTiming(startDate: Date, endDate: Date, totalDays: number, now: Date) {
  const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const startUtc = Date.UTC(startDate.getUTCFullYear(), startDate.getUTCMonth(), startDate.getUTCDate());
  const endUtc = Date.UTC(endDate.getUTCFullYear(), endDate.getUTCMonth(), endDate.getUTCDate());

  const diffFromStart = Math.floor((todayUtc - startUtc) / (1000 * 60 * 60 * 24)) + 1;
  const isUpcoming = todayUtc < startUtc;
  const isExpired = todayUtc > endUtc;
  const currentDayNumber = isUpcoming
    ? 1
    : Math.max(1, Math.min(totalDays, diffFromStart));

  return { currentDayNumber, isUpcoming, isExpired };
}

function countTotalTasks(timetable: { dailySchedules?: Array<{ tasks?: unknown[] }> }): number {
  return (timetable.dailySchedules || []).reduce(
    (sum, d) => sum + (d.tasks ? d.tasks.length : 0),
    0
  );
}

export async function listPublishedTimetables(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  const studentId = req.user!.id;
  const [timetables, progresses] = await Promise.all([
    StudyTimetable.find({ isPublished: true }).sort({ startDate: -1, createdAt: -1 }).lean(),
    StudentStudyProgress.find({ studentId }).lean()
  ]);

  const progressMap = new Map(progresses.map((p) => [p.timetableId.toString(), p]));
  const now = new Date();

  const data = timetables.map((t) => {
    const totalTasks = countTotalTasks(t);
    const prog = progressMap.get(t._id.toString());
    const completedCount = prog ? prog.completedTasks.length : 0;
    const completionPercent =
      totalTasks > 0 ? Math.min(100, Math.round((completedCount / totalTasks) * 100)) : 0;
    const timing = computeScheduleTiming(
      new Date(t.startDate),
      new Date(t.endDate),
      t.totalDays,
      now
    );

    return {
      ...sanitizeTimetableForStudent(t),
      totalTasks,
      completedTasksCount: completedCount,
      completionPercent,
      ...timing
    };
  });

  res.json({ success: true, data });
}

export async function getPublishedTimetableDetails(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  const timetable = await StudyTimetable.findOne({
    _id: req.params.id,
    isPublished: true
  }).lean();

  if (!timetable) {
    throw new AppError('Study timetable not found or not published.', 404, 'NOT_FOUND');
  }

  const progress = await StudentStudyProgress.findOne({
    studentId: req.user!.id,
    timetableId: timetable._id
  }).lean();

  const timing = computeScheduleTiming(
    new Date(timetable.startDate),
    new Date(timetable.endDate),
    timetable.totalDays,
    new Date()
  );

  const completedTaskIds = (progress?.completedTasks || []).map((c) => c.taskId.toString());
  const totalTasks = countTotalTasks(timetable);
  const completionPercent =
    totalTasks > 0 ? Math.min(100, Math.round((completedTaskIds.length / totalTasks) * 100)) : 0;

  res.json({
    success: true,
    data: {
      timetable: sanitizeTimetableForStudent(timetable),
      progress: {
        completedTaskIds,
        completedTasks: progress?.completedTasks || [],
        completedAt: progress?.completedAt || null,
        totalTasks,
        completionPercent
      },
      ...timing
    }
  });
}

export async function getTodayStudySchedule(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  const timetable = await StudyTimetable.findOne({
    _id: req.params.id,
    isPublished: true
  }).lean();

  if (!timetable) {
    throw new AppError('Study timetable not found or not published.', 404, 'NOT_FOUND');
  }

  const timing = computeScheduleTiming(
    new Date(timetable.startDate),
    new Date(timetable.endDate),
    timetable.totalDays,
    new Date()
  );

  const todaySchedule =
    (timetable.dailySchedules || []).find((d) => d.dayNumber === timing.currentDayNumber) || null;

  const progress = await StudentStudyProgress.findOne({
    studentId: req.user!.id,
    timetableId: timetable._id
  }).lean();

  const completedSet = new Set(
    (progress?.completedTasks || []).map((c) => c.taskId.toString())
  );

  const tasks = (todaySchedule?.tasks || []).map((task) => ({
    ...task,
    completed: completedSet.has(task._id.toString())
  }));

  const totalMinutes = tasks.reduce((sum, t) => sum + (t.estimatedMinutes || 0), 0);
  const completedCount = tasks.filter((t) => t.completed).length;

  res.json({
    success: true,
    data: {
      timetableId: timetable._id,
      title: timetable.title,
      examCategory: timetable.examCategory,
      ...timing,
      daySchedule: todaySchedule ? { ...todaySchedule, tasks } : null,
      summary: {
        totalTasks: tasks.length,
        completedTasks: completedCount,
        remainingTasks: Math.max(0, tasks.length - completedCount),
        totalMinutes
      }
    }
  });
}

export async function getStudentTimetableProgress(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  const timetable = await StudyTimetable.findOne({
    _id: req.params.id,
    isPublished: true
  }).lean();

  if (!timetable) {
    throw new AppError('Study timetable not found or not published.', 404, 'NOT_FOUND');
  }

  const progress = await StudentStudyProgress.findOne({
    studentId: req.user!.id,
    timetableId: timetable._id
  }).lean();

  const completedTaskIds = (progress?.completedTasks || []).map((c) => c.taskId.toString());
  const totalTasks = countTotalTasks(timetable);
  const completionPercent =
    totalTasks > 0 ? Math.min(100, Math.round((completedTaskIds.length / totalTasks) * 100)) : 0;

  res.json({
    success: true,
    data: {
      completedTaskIds,
      completedTasks: progress?.completedTasks || [],
      completedAt: progress?.completedAt || null,
      totalTasks,
      completionPercent
    }
  });
}

export async function updateStudentTaskProgress(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  const parsed = toggleTaskProgressSchema.parse(req.body);
  const timetable = await StudyTimetable.findOne({
    _id: req.params.id,
    isPublished: true
  }).lean();

  if (!timetable) {
    throw new AppError('Study timetable not found or not published.', 404, 'NOT_FOUND');
  }

  // Verify the task belongs to this timetable
  const validTaskIds = new Set<string>();
  for (const day of timetable.dailySchedules || []) {
    for (const t of day.tasks || []) {
      validTaskIds.add(t._id.toString());
    }
  }
  if (!validTaskIds.has(parsed.taskId)) {
    throw new AppError('Task does not belong to this study timetable.', 400, 'INVALID_TASK');
  }

  let progress = await StudentStudyProgress.findOne({
    studentId: req.user!.id,
    timetableId: timetable._id
  });

  if (!progress) {
    progress = new StudentStudyProgress({
      studentId: req.user!.id,
      timetableId: timetable._id,
      completedTasks: []
    });
  }

  const existingIdx = progress.completedTasks.findIndex(
    (c) => c.taskId.toString() === parsed.taskId
  );

  if (parsed.completed && existingIdx === -1) {
    progress.completedTasks.push({
      taskId: new Types.ObjectId(parsed.taskId),
      dayNumber: parsed.dayNumber,
      completedAt: new Date()
    });
  } else if (!parsed.completed && existingIdx !== -1) {
    progress.completedTasks.splice(existingIdx, 1);
  }

  const totalTasks = validTaskIds.size;
  if (totalTasks > 0 && progress.completedTasks.length >= totalTasks) {
    progress.completedAt = progress.completedAt || new Date();
  } else {
    progress.completedAt = undefined;
  }

  await progress.save();

  const completedTaskIds = progress.completedTasks.map((c) => c.taskId.toString());
  const completionPercent =
    totalTasks > 0 ? Math.min(100, Math.round((completedTaskIds.length / totalTasks) * 100)) : 0;

  res.json({
    success: true,
    data: {
      completedTaskIds,
      completedTasks: progress.completedTasks,
      completedAt: progress.completedAt || null,
      totalTasks,
      completionPercent
    }
  });
}

export async function streamStudentTimetablePdf(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  const timetable = await StudyTimetable.findOne({
    _id: req.params.id,
    isPublished: true
  }).lean();

  if (!timetable || !timetable.pdf) {
    throw new AppError('Study plan PDF not found.', 404, 'PDF_NOT_FOUND');
  }

  const safeFilename = encodeURIComponent(timetable.pdf.originalName || 'study-plan.pdf');
  const disposition = req.query.download === '1' ? 'attachment' : 'inline';

  const streamed = await streamStoredFile(timetable.pdf, res, {
    'Content-Type': 'application/pdf',
    'Content-Disposition': `${disposition}; filename*=UTF-8''${safeFilename}`,
    'Cache-Control': 'no-store, no-cache, must-revalidate, private',
    'X-Content-Type-Options': 'nosniff'
  });

  if (!streamed) {
    throw new AppError('Study plan PDF not found.', 404, 'PDF_NOT_FOUND');
  }
}
