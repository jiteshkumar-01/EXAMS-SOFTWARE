import { ITestAttempt } from '../models/TestAttempt.js';
import { emitToAdmins, emitToStudent } from './socketService.js';

export function computeRemainingSeconds(attempt: ITestAttempt, now: Date = new Date()): number {
  if (attempt.status !== 'in_progress') {
    return Math.max(0, attempt.remainingSeconds);
  }
  const elapsedSinceResume = Math.max(
    0,
    Math.floor((now.getTime() - new Date(attempt.lastResumedAt).getTime()) / 1000)
  );
  return Math.max(0, attempt.remainingSeconds - elapsedSinceResume);
}

export async function syncAndAutoExpireAttempt(
  attempt: ITestAttempt,
  totalDurationSeconds: number,
  now: Date = new Date()
): Promise<{ expired: boolean; remainingSeconds: number }> {
  const remaining = computeRemainingSeconds(attempt, now);

  if (attempt.status === 'in_progress' && remaining <= 0) {
    attempt.status = 'completed';
    attempt.remainingSeconds = 0;
    attempt.submittedAt = now;
    attempt.durationUsedSeconds = totalDurationSeconds;
    await attempt.save();

    emitToAdmins('attempt:submitted', {
      attemptId: attempt._id.toString(),
      attemptCode: attempt.attemptCode,
      studentId: attempt.studentId.toString(),
      testId: attempt.testId.toString(),
      autoSubmitted: true,
      submittedAt: now
    });
    emitToStudent(attempt.studentId.toString(), 'attempt:state_changed', {
      attemptId: attempt._id.toString(),
      status: 'completed'
    });

    return { expired: true, remainingSeconds: 0 };
  }

  return { expired: false, remainingSeconds: remaining };
}

export async function lockAttemptWithReason(
  attempt: ITestAttempt,
  reason: string,
  now: Date = new Date()
): Promise<number> {
  const remaining = computeRemainingSeconds(attempt, now);
  attempt.remainingSeconds = remaining;
  attempt.status = 'locked';
  attempt.lockReason = reason;
  attempt.lockedAt = now;
  attempt.fullscreenActive = false;
  await attempt.save();

  emitToAdmins('attempt:locked', {
    attemptId: attempt._id.toString(),
    attemptCode: attempt.attemptCode,
    studentId: attempt.studentId.toString(),
    testId: attempt.testId.toString(),
    lockReason: reason,
    lockedAt: now,
    remainingSeconds: remaining,
    violationCount: attempt.violationCount
  });

  emitToStudent(attempt.studentId.toString(), 'attempt:state_changed', {
    attemptId: attempt._id.toString(),
    status: 'locked',
    lockReason: reason,
    remainingSeconds: remaining
  });

  return remaining;
}
