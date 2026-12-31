import bcrypt from 'bcryptjs';
import { Response } from 'express';
import { AuthenticatedRequest } from '../middleware/auth.js';
import { User } from '../models/User.js';
import { Test } from '../models/Test.js';
import { TestAttempt } from '../models/TestAttempt.js';
import { ViolationLog } from '../models/ViolationLog.js';
import { AdminAuditLog } from '../models/AdminAuditLog.js';
import { StudentTestLock } from '../models/StudentTestLock.js';
import { AppError } from '../utils/errors.js';
import { adminResetPasswordSchema, adminUnlockSchema } from '../validators/schemas.js';
import { computeRemainingSeconds } from '../services/attemptService.js';
import { emitToAdmins, emitToStudent } from '../services/socketService.js';

export async function getDashboard(_req: AuthenticatedRequest, res: Response): Promise<void> {
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);

  const sixMonthsAgo = new Date();
  sixMonthsAgo.setMonth(sixMonthsAgo.getMonth() - 5);
  sixMonthsAgo.setDate(1);
  sixMonthsAgo.setHours(0, 0, 0, 0);

  const [
    totalStudents,
    totalTests,
    publishedTests,
    draftTests,
    activeAttempts,
    completedAttempts,
    lockedAttempts,
    todayActivityCount,
    recentRegistrations,
    recentAttempts,
    participationRaw,
    monthlyRaw,
    statusBreakdownRaw
  ] = await Promise.all([
    User.countDocuments({ role: 'student' }),
    Test.countDocuments(),
    Test.countDocuments({ status: { $in: ['published', 'active'] } }),
    Test.countDocuments({ status: 'draft' }),
    TestAttempt.countDocuments({ status: 'in_progress' }),
    TestAttempt.countDocuments({ status: 'completed' }),
    TestAttempt.countDocuments({ status: 'locked' }),
    TestAttempt.countDocuments({ createdAt: { $gte: startOfToday } }),
    User.find({ role: 'student' })
      .select('name email studentCode isActive createdAt')
      .sort({ createdAt: -1 })
      .limit(5)
      .lean(),
    TestAttempt.find()
      .populate('studentId', 'name email studentCode')
      .populate('testId', 'title subject testCode')
      .sort({ updatedAt: -1 })
      .limit(10)
      .lean(),
    TestAttempt.aggregate([
      { $group: { _id: '$testId', attempts: { $sum: 1 }, completed: { $sum: { $cond: [{ $eq: ['$status', 'completed'] }, 1, 0] } } } },
      { $sort: { attempts: -1 } },
      { $limit: 6 },
      { $lookup: { from: 'tests', localField: '_id', foreignField: '_id', as: 'test' } },
      { $unwind: '$test' },
      { $project: { title: '$test.title', subject: '$test.subject', attempts: 1, completed: 1 } }
    ]),
    TestAttempt.aggregate([
      { $match: { createdAt: { $gte: sixMonthsAgo } } },
      {
        $group: {
          _id: { year: { $year: '$createdAt' }, month: { $month: '$createdAt' } },
          count: { $sum: 1 }
        }
      },
      { $sort: { '_id.year': 1, '_id.month': 1 } }
    ]),
    TestAttempt.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }])
  ]);

  res.json({
    success: true,
    data: {
      stats: {
        totalStudents,
        totalTests,
        publishedTests,
        draftTests,
        activeTests: activeAttempts,
        completedAttempts,
        lockedAttempts,
        todayActivityCount
      },
      recentRegistrations,
      recentActivity: recentAttempts,
      charts: {
        participation: participationRaw,
        monthlyActivity: monthlyRaw.map((m) => ({
          label: `${m._id.year}-${String(m._id.month).padStart(2, '0')}`,
          count: m.count
        })),
        statusBreakdown: statusBreakdownRaw.map((s) => ({ status: s._id, count: s.count }))
      }
    }
  });
}

export async function getStudents(req: AuthenticatedRequest, res: Response): Promise<void> {
  const { search = '', status = 'all' } = req.query as { search?: string; status?: string };
  const filter: Record<string, unknown> = { role: 'student' };

  if (status === 'active') filter.isActive = true;
  if (status === 'inactive') filter.isActive = false;

  if (search.trim()) {
    const regex = new RegExp(search.trim(), 'i');
    filter.$or = [{ name: regex }, { email: regex }, { studentCode: regex }];
  }

  const students = await User.find(filter).select('-passwordHash').sort({ createdAt: -1 }).lean();

  const studentIds = students.map((s) => s._id);
  const attemptStats = await TestAttempt.aggregate([
    { $match: { studentId: { $in: studentIds } } },
    {
      $group: {
        _id: '$studentId',
        totalAttempts: { $sum: 1 },
        completed: { $sum: { $cond: [{ $eq: ['$status', 'completed'] }, 1, 0] } },
        locked: { $sum: { $cond: [{ $eq: ['$status', 'locked'] }, 1, 0] } },
        violations: { $sum: '$violationCount' }
      }
    }
  ]);

  const statMap = new Map(attemptStats.map((s) => [s._id.toString(), s]));

  const enriched = students.map((s) => ({
    ...s,
    id: s._id.toString(),
    stats: statMap.get(s._id.toString()) || { totalAttempts: 0, completed: 0, locked: 0, violations: 0 }
  }));

  res.json({ success: true, data: enriched });
}

export async function getStudentDetails(req: AuthenticatedRequest, res: Response): Promise<void> {
  const student = await User.findOne({ _id: req.params.id, role: 'student' }).select('-passwordHash').lean();
  if (!student) {
    throw new AppError('Student not found', 404, 'NOT_FOUND');
  }

  const [attempts, violations] = await Promise.all([
    TestAttempt.find({ studentId: student._id })
      .populate('testId', 'title subject testCode durationMinutes')
      .sort({ createdAt: -1 })
      .lean(),
    ViolationLog.find({ studentId: student._id })
      .populate('testId', 'title testCode')
      .sort({ occurredAt: -1 })
      .limit(50)
      .lean()
  ]);

  res.json({
    success: true,
    data: {
      student: { ...student, id: student._id.toString() },
      attempts,
      violations
    }
  });
}

export async function toggleStudentStatus(req: AuthenticatedRequest, res: Response): Promise<void> {
  const student = await User.findOne({ _id: req.params.id, role: 'student' });
  if (!student) {
    throw new AppError('Student not found', 404, 'NOT_FOUND');
  }

  student.isActive = !student.isActive;
  await student.save();

  await AdminAuditLog.create({
    adminId: req.user!.id,
    action: student.isActive ? 'ACTIVATE_STUDENT' : 'DEACTIVATE_STUDENT',
    targetType: 'user',
    targetId: student._id,
    details: { email: student.email, isActive: student.isActive },
    ipAddress: req.ip
  });

  res.json({
    success: true,
    data: { id: student._id.toString(), isActive: student.isActive }
  });
}

export async function resetStudentPassword(req: AuthenticatedRequest, res: Response): Promise<void> {
  const { newPassword } = adminResetPasswordSchema.parse(req.body);
  const student = await User.findOne({ _id: req.params.id, role: 'student' });
  if (!student) {
    throw new AppError('Student not found', 404, 'NOT_FOUND');
  }

  student.passwordHash = await bcrypt.hash(newPassword, 12);
  await student.save();

  await AdminAuditLog.create({
    adminId: req.user!.id,
    action: 'RESET_STUDENT_PASSWORD',
    targetType: 'user',
    targetId: student._id,
    details: { email: student.email },
    ipAddress: req.ip
  });

  res.json({ success: true, message: 'Student password reset successfully.' });
}

export async function getAttempts(req: AuthenticatedRequest, res: Response): Promise<void> {
  const { status } = req.query as { status?: string };
  const filter: Record<string, unknown> = {};
  if (status && status !== 'all') {
    filter.status = status;
  }

  const attempts = await TestAttempt.find(filter)
    .populate('studentId', 'name email studentCode')
    .populate('testId', 'title subject testCode durationMinutes pdf.pageCount')
    .sort({ updatedAt: -1 })
    .limit(200)
    .lean();

  const now = new Date();
  const data = attempts.map((a) => ({
    ...a,
    liveRemainingSeconds:
      a.status === 'in_progress'
        ? computeRemainingSeconds(a as unknown as InstanceType<typeof TestAttempt>, now)
        : a.remainingSeconds
  }));

  res.json({ success: true, data });
}

export async function getLockedAttempts(_req: AuthenticatedRequest, res: Response): Promise<void> {
  const locked = await TestAttempt.find({ status: 'locked' })
    .populate('studentId', 'name email studentCode')
    .populate('testId', 'title subject testCode durationMinutes pdf.pageCount')
    .sort({ lockedAt: -1 })
    .lean();

  res.json({ success: true, data: locked });
}

export async function getPerformanceLocks(req: AuthenticatedRequest, res: Response): Promise<void> {
  const { search = '', page: rawPage, limit: rawLimit } = req.query as {
    search?: string;
    page?: string;
    limit?: string;
  };

  const locks = await StudentTestLock.find({ locked: true })
    .populate('studentId', 'name email studentCode')
    .populate('testId', 'title subject testCode maxAttempts')
    .sort({ lockedAt: -1 })
    .lean();

  const q = search.trim().toLowerCase();
  const filtered = q
    ? locks.filter((l) => {
        const s = l.studentId as unknown as { name?: string; email?: string; studentCode?: string } | null;
        const t = l.testId as unknown as { title?: string; testCode?: string } | null;
        const hay = `${s?.name || ''} ${s?.email || ''} ${s?.studentCode || ''} ${t?.title || ''} ${t?.testCode || ''}`.toLowerCase();
        return hay.includes(q);
      })
    : locks;

  if (rawPage !== undefined || rawLimit !== undefined) {
    const page = Math.max(1, Number(rawPage) || 1);
    const limit = Math.min(100, Math.max(1, Number(rawLimit) || 10));
    const total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const start = (page - 1) * limit;
    res.json({
      success: true,
      data: {
        items: filtered.slice(start, start + limit),
        total,
        page,
        limit,
        totalPages
      }
    });
    return;
  }

  res.json({ success: true, data: filtered });
}

export async function getAttemptDetails(req: AuthenticatedRequest, res: Response): Promise<void> {
  const attempt = await TestAttempt.findById(req.params.id)
    .populate('studentId', 'name email studentCode')
    .populate('testId', 'title subject testCode durationMinutes pdf.pageCount')
    .populate('unlockedBy', 'name email')
    .lean();

  if (!attempt) {
    throw new AppError('Attempt not found', 404, 'NOT_FOUND');
  }

  const violations = await ViolationLog.find({ attemptId: attempt._id }).sort({ occurredAt: -1 }).lean();

  res.json({
    success: true,
    data: {
      attempt,
      violations
    }
  });
}

export async function unlockAttempt(req: AuthenticatedRequest, res: Response): Promise<void> {
  const { reason } = adminUnlockSchema.parse(req.body || {});
  const attempt = await TestAttempt.findById(req.params.id);
  if (!attempt) {
    throw new AppError('Attempt not found', 404, 'NOT_FOUND');
  }

  if (attempt.status !== 'locked') {
    throw new AppError('Only locked attempts can be unlocked.', 400, 'INVALID_ATTEMPT_STATE');
  }

  const now = new Date();
  attempt.status = 'in_progress';
  attempt.lastResumedAt = now;
  attempt.unlockedBy = req.user!.id as unknown as typeof attempt.unlockedBy;
  attempt.unlockedAt = now;
  attempt.lockReason = undefined;
  await attempt.save();

  await AdminAuditLog.create({
    adminId: req.user!.id,
    action: 'UNLOCK_ATTEMPT',
    targetType: 'attempt',
    targetId: attempt._id,
    details: {
      attemptCode: attempt.attemptCode,
      studentId: attempt.studentId.toString(),
      remainingSeconds: attempt.remainingSeconds,
      currentPage: attempt.currentPage,
      reason
    },
    ipAddress: req.ip
  });

  emitToAdmins('attempt:unlocked', {
    attemptId: attempt._id.toString(),
    attemptCode: attempt.attemptCode,
    studentId: attempt.studentId.toString(),
    remainingSeconds: attempt.remainingSeconds,
    unlockedAt: now
  });

  emitToStudent(attempt.studentId.toString(), 'attempt:state_changed', {
    attemptId: attempt._id.toString(),
    status: 'in_progress',
    remainingSeconds: attempt.remainingSeconds,
    currentPage: attempt.currentPage
  });

  res.json({ success: true, data: attempt });
}

export async function cancelAttempt(req: AuthenticatedRequest, res: Response): Promise<void> {
  const attempt = await TestAttempt.findById(req.params.id);
  if (!attempt) {
    throw new AppError('Attempt not found', 404, 'NOT_FOUND');
  }

  if (!['in_progress', 'locked'].includes(attempt.status)) {
    throw new AppError('Only active or locked attempts can be cancelled.', 400, 'INVALID_ATTEMPT_STATE');
  }

  attempt.status = 'cancelled';
  attempt.submittedAt = new Date();
  await attempt.save();

  await AdminAuditLog.create({
    adminId: req.user!.id,
    action: 'CANCEL_ATTEMPT',
    targetType: 'attempt',
    targetId: attempt._id,
    details: { attemptCode: attempt.attemptCode },
    ipAddress: req.ip
  });

  emitToAdmins('attempt:cancelled', { attemptId: attempt._id.toString(), status: 'cancelled' });
  emitToStudent(attempt.studentId.toString(), 'attempt:state_changed', {
    attemptId: attempt._id.toString(),
    status: 'cancelled'
  });

  res.json({ success: true, data: attempt });
}

export async function terminateAttempt(req: AuthenticatedRequest, res: Response): Promise<void> {
  const attempt = await TestAttempt.findById(req.params.id);
  if (!attempt) {
    throw new AppError('Attempt not found', 404, 'NOT_FOUND');
  }

  attempt.status = 'terminated';
  attempt.submittedAt = new Date();
  await attempt.save();

  await AdminAuditLog.create({
    adminId: req.user!.id,
    action: 'TERMINATE_ATTEMPT',
    targetType: 'attempt',
    targetId: attempt._id,
    details: { attemptCode: attempt.attemptCode },
    ipAddress: req.ip
  });

  emitToAdmins('attempt:cancelled', { attemptId: attempt._id.toString(), status: 'terminated' });
  emitToStudent(attempt.studentId.toString(), 'attempt:state_changed', {
    attemptId: attempt._id.toString(),
    status: 'terminated'
  });

  res.json({ success: true, data: attempt });
}

export async function getViolations(req: AuthenticatedRequest, res: Response): Promise<void> {
  const { type, attemptId } = req.query as { type?: string; attemptId?: string };
  const filter: Record<string, unknown> = {};
  if (type && type !== 'all') filter.type = type;
  if (attemptId) filter.attemptId = attemptId;

  const logs = await ViolationLog.find(filter)
    .populate('studentId', 'name email studentCode')
    .populate('testId', 'title testCode')
    .populate('attemptId', 'attemptCode status')
    .sort({ occurredAt: -1 })
    .limit(200)
    .lean();

  res.json({ success: true, data: logs });
}

export async function getAuditLogs(_req: AuthenticatedRequest, res: Response): Promise<void> {
  const logs = await AdminAuditLog.find()
    .populate('adminId', 'name email')
    .sort({ createdAt: -1 })
    .limit(100)
    .lean();

  res.json({ success: true, data: logs });
}
