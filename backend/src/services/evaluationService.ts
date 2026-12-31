import { Question } from '../models/Question.js';
import { ITest, Test } from '../models/Test.js';
import { IAttemptResult, ISectionResult, ITestAttempt, TestAttempt } from '../models/TestAttempt.js';
import { StudentTestLock } from '../models/StudentTestLock.js';

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function isResultReleased(test: Pick<ITest, 'examConfig' | 'availableUntil'>, now: Date = new Date()): boolean {
  const mode = test.examConfig?.resultReleaseMode || 'immediate';
  if (mode === 'immediate') return true;
  if (mode === 'manual') return Boolean(test.examConfig?.resultsReleased);
  if (mode === 'after_window') {
    if (test.examConfig?.resultsReleased) return true;
    if (test.availableUntil && now > new Date(test.availableUntil)) return true;
    return false;
  }
  return true;
}

export async function evaluateAttempt(
  attempt: ITestAttempt,
  test: ITest,
  archivePrevious = false
): Promise<IAttemptResult> {
  if (archivePrevious && attempt.result && attempt.result.evaluatedAt) {
    attempt.evaluationHistory = attempt.evaluationHistory || [];
    attempt.evaluationHistory.push(attempt.result);
  }

  const questions = await Question.find({ testId: attempt.testId })
    .sort({ displayOrder: 1, questionNumber: 1 })
    .lean();

  const responseMap = new Map(
    (attempt.responses || []).map((r) => [r.questionId.toString(), r])
  );

  let activeCount = 0;
  let attempted = 0;
  let correct = 0;
  let incorrect = 0;
  let unattempted = 0;
  let positiveMarks = 0;
  let negativeMarksDeducted = 0;
  let totalScore = 0;
  let maxScore = 0;
  let hasAnswerKey = false;

  const sectionMap = new Map<string, ISectionResult>();

  for (const q of questions) {
    if (q.isExcluded) continue;
    activeCount++;

    const accepted = new Set<string>(q.acceptedAnswers || []);
    if (q.correctAnswer) accepted.add(q.correctAnswer);
    if (accepted.size > 0 || q.isBonus) hasAnswerKey = true;

    maxScore += q.marks;

    const sec = sectionMap.get(q.section) || {
      section: q.section,
      total: 0,
      attempted: 0,
      correct: 0,
      incorrect: 0,
      unattempted: 0,
      score: 0,
      maxScore: 0
    };
    sec.total += 1;
    sec.maxScore = round2(sec.maxScore + q.marks);

    const resp = responseMap.get(q._id.toString());
    const sel = resp?.selectedOption || null;

    if (q.isBonus) {
      if (sel) {
        attempted++;
        sec.attempted++;
      } else {
        unattempted++;
        sec.unattempted++;
      }
      correct++;
      sec.correct++;
      positiveMarks = round2(positiveMarks + q.marks);
      totalScore = round2(totalScore + q.marks);
      sec.score = round2(sec.score + q.marks);
    } else if (!sel) {
      unattempted++;
      sec.unattempted++;
      const unatt = q.unattemptedMarks ?? test.examConfig?.unattemptedMarks ?? 0;
      if (unatt !== 0) {
        totalScore = round2(totalScore + unatt);
        sec.score = round2(sec.score + unatt);
      }
    } else {
      attempted++;
      sec.attempted++;
      if (accepted.size > 0) {
        if (accepted.has(sel)) {
          correct++;
          sec.correct++;
          positiveMarks = round2(positiveMarks + q.marks);
          totalScore = round2(totalScore + q.marks);
          sec.score = round2(sec.score + q.marks);
        } else {
          incorrect++;
          sec.incorrect++;
          negativeMarksDeducted = round2(negativeMarksDeducted + q.negativeMarks);
          totalScore = round2(totalScore - q.negativeMarks);
          sec.score = round2(sec.score - q.negativeMarks);
        }
      }
    }

    sectionMap.set(q.section, sec);
  }

  const accuracyPercent =
    attempted > 0 && hasAnswerKey ? Math.round((correct / attempted) * 1000) / 10 : 0;

  const qualifying = test.examConfig?.qualifyingScore;
  const passed =
    qualifying !== null && qualifying !== undefined && hasAnswerKey
      ? totalScore >= qualifying
      : null;

  const result: IAttemptResult = {
    totalQuestions: activeCount,
    attempted,
    correct,
    incorrect,
    unattempted,
    positiveMarks: round2(positiveMarks),
    negativeMarksDeducted: round2(negativeMarksDeducted),
    totalScore: round2(totalScore),
    maxScore: round2(maxScore),
    accuracyPercent,
    passed,
    hasAnswerKey,
    evaluatedAt: new Date(),
    sectionWise: Array.from(sectionMap.values())
  };

  attempt.result = result;

  // Priority 10: Permanently lock this mock test for the student if score > 60% (strictly greater than 60%)
  if (result.hasAnswerKey && result.maxScore > 0) {
    const rawPercentage = (result.totalScore / result.maxScore) * 100;
    const percentage = Math.round((rawPercentage + Number.EPSILON) * 100) / 100;
    if (rawPercentage > 60) {
      const attemptsUsed = await TestAttempt.countDocuments({
        studentId: attempt.studentId,
        testId: attempt.testId
      });
      await StudentTestLock.findOneAndUpdate(
        { studentId: attempt.studentId, testId: attempt.testId },
        {
          $set: {
            attemptId: attempt._id,
            bestScore: result.totalScore,
            maxScore: result.maxScore,
            percentage,
            attemptsUsed: Math.max(1, attemptsUsed),
            locked: true,
            lockReason: 'SCORE_ABOVE_60'
          },
          $setOnInsert: {
            lockedAt: new Date()
          }
        },
        { upsert: true, new: true }
      );
    }
  }

  return result;
}

export async function recalculateTestAttempts(testId: string): Promise<number> {
  const test = await Test.findById(testId);
  if (!test) return 0;

  const attempts = await TestAttempt.find({ testId: test._id, status: 'completed' });
  let count = 0;
  for (const att of attempts) {
    await evaluateAttempt(att, test, true);
    await att.save();
    count++;
  }
  return count;
}

function formatDisplayName(
  name: string,
  studentCode: string | undefined,
  policy: string
): string {
  if (policy === 'student_code') return studentCode || 'Candidate';
  if (policy === 'masked') {
    const parts = name.trim().split(/\s+/);
    return parts
      .map((p) => (p.length <= 2 ? p[0] + '*' : p[0] + '*'.repeat(Math.min(4, p.length - 1))))
      .join(' ');
  }
  return name;
}

export interface LeaderboardEntry {
  rank: number;
  studentId: string;
  attemptId: string;
  displayName: string;
  totalScore: number;
  maxScore: number;
  accuracyPercent: number;
  correct: number;
  incorrect: number;
  durationUsedSeconds: number;
  submittedAt?: Date;
  isCurrentUser: boolean;
}

export async function computeTestLeaderboard(
  test: ITest,
  currentStudentId?: string
): Promise<{
  entries: LeaderboardEntry[];
  myEntry: LeaderboardEntry | null;
  myPercentile: number | null;
  totalRanked: number;
}> {
  const attempts = await TestAttempt.find({
    testId: test._id,
    status: 'completed',
    'result.hasAnswerKey': true
  })
    .populate('studentId', 'name studentCode')
    .sort({ submittedAt: 1 })
    .lean();

  const policy = test.examConfig?.rankingPolicy || 'best';
  const displayPolicy = test.examConfig?.leaderboardDisplayPolicy || 'full_name';

  // Deduplicate per student according to rankingPolicy
  const chosenByStudent = new Map<string, (typeof attempts)[0]>();
  for (const att of attempts) {
    const stuObj = att.studentId as unknown as { _id: { toString(): string }; name: string; studentCode?: string };
    const sid = stuObj?._id?.toString() || String(att.studentId);
    const existing = chosenByStudent.get(sid);

    if (!existing) {
      chosenByStudent.set(sid, att);
      continue;
    }

    if (policy === 'latest') {
      chosenByStudent.set(sid, att);
    } else if (policy === 'best') {
      const currScore = att.result?.totalScore ?? -Infinity;
      const prevScore = existing.result?.totalScore ?? -Infinity;
      if (
        currScore > prevScore ||
        (currScore === prevScore && (att.result?.accuracyPercent ?? 0) > (existing.result?.accuracyPercent ?? 0)) ||
        (currScore === prevScore &&
          (att.result?.accuracyPercent ?? 0) === (existing.result?.accuracyPercent ?? 0) &&
          att.durationUsedSeconds < existing.durationUsedSeconds)
      ) {
        chosenByStudent.set(sid, att);
      }
    }
    // policy === 'first' keeps the earliest submitted attempt
  }

  const sorted = Array.from(chosenByStudent.values()).sort((a, b) => {
    const scoreDiff = (b.result?.totalScore ?? 0) - (a.result?.totalScore ?? 0);
    if (scoreDiff !== 0) return scoreDiff;
    const accDiff = (b.result?.accuracyPercent ?? 0) - (a.result?.accuracyPercent ?? 0);
    if (accDiff !== 0) return accDiff;
    return a.durationUsedSeconds - b.durationUsedSeconds;
  });

  // Competition ranking (1, 2, 2, 4)
  const entries: LeaderboardEntry[] = [];
  let prevKey = '';
  let currentRank = 0;

  for (let i = 0; i < sorted.length; i++) {
    const att = sorted[i];
    const stuObj = att.studentId as unknown as { _id: { toString(): string }; name: string; studentCode?: string };
    const sid = stuObj?._id?.toString() || String(att.studentId);
    const key = `${att.result?.totalScore ?? 0}|${att.result?.accuracyPercent ?? 0}|${att.durationUsedSeconds}`;

    if (key !== prevKey) {
      currentRank = i + 1;
      prevKey = key;
    }

    entries.push({
      rank: currentRank,
      studentId: sid,
      attemptId: att._id.toString(),
      displayName: formatDisplayName(stuObj?.name || 'Student', stuObj?.studentCode, displayPolicy),
      totalScore: att.result?.totalScore ?? 0,
      maxScore: att.result?.maxScore ?? 0,
      accuracyPercent: att.result?.accuracyPercent ?? 0,
      correct: att.result?.correct ?? 0,
      incorrect: att.result?.incorrect ?? 0,
      durationUsedSeconds: att.durationUsedSeconds,
      submittedAt: att.submittedAt,
      isCurrentUser: Boolean(currentStudentId && sid === currentStudentId)
    });
  }

  const myEntry = currentStudentId ? entries.find((e) => e.isCurrentUser) || null : null;
  const totalRanked = entries.length;
  const myPercentile =
    myEntry && totalRanked > 0
      ? totalRanked === 1
        ? 100
        : Math.round(((totalRanked - myEntry.rank) / totalRanked) * 1000) / 10
      : null;

  return { entries, myEntry, myPercentile, totalRanked };
}

export async function computeTestAnalytics(testId: string) {
  const test = await Test.findById(testId);
  if (!test) return null;

  const [questions, completedAttempts, leaderboard] = await Promise.all([
    Question.find({ testId: test._id }).sort({ displayOrder: 1, questionNumber: 1 }).lean(),
    TestAttempt.find({ testId: test._id, status: 'completed' }).lean(),
    computeTestLeaderboard(test)
  ]);

  const scores = completedAttempts.map((a) => a.result?.totalScore ?? 0);
  const totalParticipants = completedAttempts.length;
  const highestScore = scores.length > 0 ? Math.max(...scores) : 0;
  const lowestScore = scores.length > 0 ? Math.min(...scores) : 0;
  const averageScore =
    scores.length > 0 ? round2(scores.reduce((s, v) => s + v, 0) / scores.length) : 0;

  const qualifying = test.examConfig?.qualifyingScore;
  const passCount =
    qualifying !== null && qualifying !== undefined
      ? completedAttempts.filter((a) => (a.result?.totalScore ?? 0) >= qualifying).length
      : null;
  const passPercentage =
    passCount !== null && totalParticipants > 0
      ? Math.round((passCount / totalParticipants) * 1000) / 10
      : null;

  // Question-wise stats
  const qStats = questions.map((q) => {
    const accepted = new Set<string>(q.acceptedAnswers || []);
    if (q.correctAnswer) accepted.add(q.correctAnswer);

    let correctCount = 0;
    let incorrectCount = 0;
    let unattemptedCount = 0;

    for (const att of completedAttempts) {
      const resp = (att.responses || []).find((r) => r.questionId.toString() === q._id.toString());
      const sel = resp?.selectedOption;
      if (!sel) {
        unattemptedCount++;
      } else if (q.isBonus || accepted.has(sel)) {
        correctCount++;
      } else {
        incorrectCount++;
      }
    }

    const correctPct =
      totalParticipants > 0 ? Math.round((correctCount / totalParticipants) * 1000) / 10 : 0;
    const incorrectPct =
      totalParticipants > 0 ? Math.round((incorrectCount / totalParticipants) * 1000) / 10 : 0;

    return {
      questionId: q._id.toString(),
      questionNumber: q.questionNumber,
      section: q.section,
      questionText: q.questionText.slice(0, 120),
      correctCount,
      incorrectCount,
      unattemptedCount,
      correctPercent: correctPct,
      incorrectPercent: incorrectPct
    };
  });

  const mostDifficult = [...qStats]
    .sort((a, b) => b.incorrectPercent - a.incorrectPercent)
    .slice(0, 5);

  // Section-wise aggregate
  const secAgg = new Map<string, { section: string; avgScore: number; maxScore: number; count: number }>();
  for (const att of completedAttempts) {
    for (const sw of att.result?.sectionWise || []) {
      const curr = secAgg.get(sw.section) || {
        section: sw.section,
        avgScore: 0,
        maxScore: sw.maxScore,
        count: 0
      };
      curr.avgScore += sw.score;
      curr.count += 1;
      secAgg.set(sw.section, curr);
    }
  }
  const sectionPerformance = Array.from(secAgg.values()).map((s) => ({
    section: s.section,
    averageScore: s.count > 0 ? round2(s.avgScore / s.count) : 0,
    maxScore: s.maxScore
  }));

  return {
    test: {
      _id: test._id,
      title: test.title,
      testCode: test.testCode,
      totalQuestions: test.examConfig.totalQuestions,
      totalMarks: test.examConfig.totalMarks,
      qualifyingScore: test.examConfig.qualifyingScore
    },
    summary: {
      totalParticipants,
      highestScore,
      averageScore,
      lowestScore,
      passPercentage
    },
    questionStats: qStats,
    mostDifficultQuestions: mostDifficult,
    sectionPerformance,
    leaderboard: leaderboard.entries
  };
}
