import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Award,
  CheckCircle2,
  Clock,
  Lock,
  MinusCircle,
  Trophy,
  XCircle
} from 'lucide-react';
import { StudentLayout } from '../../components/layout/StudentLayout';
import { Badge } from '../../components/ui/Badge';
import { CardSkeleton } from '../../components/ui/Skeleton';
import { api } from '../../services/api';
import { AnswerOption, AttemptResult, MockTest } from '../../types';
import { formatCountdown, formatDateTime } from '../../utils/format';

interface ResultResponse {
  resultsReleased: boolean;
  releaseMode?: string;
  availableUntil?: string;
  attempt: {
    _id: string;
    attemptCode: string;
    durationUsedSeconds: number;
    violationCount: number;
    result?: AttemptResult;
  };
  test: MockTest;
  revealSolutions: boolean;
  ranking: {
    rank: number | null;
    totalRanked: number;
    percentile: number | null;
  } | null;
  questions: Array<{
    _id: string;
    questionNumber: number;
    section: string;
    questionText: string;
    hasImage: boolean;
    options: Record<AnswerOption, string>;
    marks: number;
    negativeMarks: number;
    isBonus?: boolean;
    selectedOption: AnswerOption | null;
    correctAnswer: AnswerOption | null;
    acceptedAnswers?: AnswerOption[];
    explanation: string | null;
  }>;
}

export function StudentResultPage() {
  const { id } = useParams<{ id: string }>();
  const [data, setData] = useState<ResultResponse | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!id) return;
    api
      .get<ResultResponse>(`/api/student/attempts/${id}/result`)
      .then(setData)
      .finally(() => setLoading(false));
  }, [id]);

  if (loading || !data) {
    return (
      <StudentLayout title="Examination Scorecard">
        <CardSkeleton count={4} />
      </StudentLayout>
    );
  }

  const { attempt, test, revealSolutions, questions, resultsReleased, ranking } = data;

  if (!resultsReleased || !attempt.result) {
    return (
      <StudentLayout title={`Result Pending — ${test.title}`}>
        <div className="max-w-lg mx-auto rounded-lg border border-neutral-200 bg-white p-6 text-center space-y-4 dark:border-neutral-800 dark:bg-neutral-900">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-amber-50 text-amber-600 dark:bg-amber-950/60">
            <Lock className="h-6 w-6" />
          </div>
          <h2 className="text-lg font-semibold">Results Pending Release</h2>
          <p className="text-xs text-neutral-500">
            Your responses for <strong>{test.title}</strong> ({attempt.attemptCode}) have been
            securely recorded and evaluated.
            {data.releaseMode === 'after_window' && data.availableUntil
              ? ` Results will be released automatically after ${formatDateTime(data.availableUntil)}.`
              : ' An administrator will release the results shortly.'}
          </p>
          <Link
            to="/student/history"
            className="inline-block rounded-md bg-brand-600 px-4 py-2 text-xs font-medium text-white"
          >
            Back to Attempt History
          </Link>
        </div>
      </StudentLayout>
    );
  }

  const r = attempt.result;

  return (
    <StudentLayout title={`Scorecard — ${test.title}`}>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            to="/student/history"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-neutral-600 hover:text-neutral-900 dark:text-neutral-400"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Attempt History
          </Link>
          <div className="flex items-center gap-3">
            {r.passed !== null && r.passed !== undefined && (
              <Badge variant={r.passed ? 'green' : 'red'}>
                {r.passed ? 'Qualified' : 'Not Qualified'}
              </Badge>
            )}
            <Link
              to={`/student/tests/${test._id}/leaderboard`}
              className="inline-flex items-center gap-1.5 rounded-md bg-neutral-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-neutral-800 dark:bg-brand-600"
            >
              <Trophy className="h-3.5 w-3.5" />
              View Leaderboard
            </Link>
          </div>
        </div>

        {/* Score Summary Cards */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <div className="rounded-lg border border-brand-200 bg-brand-50/60 p-4 dark:border-brand-900 dark:bg-brand-950/30">
            <span className="flex items-center gap-1 text-xs text-brand-700 dark:text-brand-300">
              <Award className="h-3.5 w-3.5" /> Final Score
            </span>
            <p className="mt-1.5 text-2xl font-bold text-neutral-900 dark:text-neutral-100">
              {r.hasAnswerKey ? `${r.totalScore} / ${r.maxScore}` : 'Pending Key'}
            </p>
            {r.hasAnswerKey && (
              <span className="text-[11px] text-neutral-500">
                +{r.positiveMarks ?? 0} / -{r.negativeMarksDeducted}
              </span>
            )}
          </div>
          <div className="rounded-lg border border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-neutral-900">
            <span className="text-xs text-neutral-500">Rank &amp; Percentile</span>
            <p className="mt-1.5 text-2xl font-semibold">
              {ranking?.rank ? `#${ranking.rank}` : '—'}
            </p>
            <span className="text-[11px] text-neutral-500">
              {ranking?.percentile !== null && ranking?.percentile !== undefined
                ? `${ranking.percentile}%ile of ${ranking.totalRanked}`
                : 'Unranked'}
            </span>
          </div>
          <div className="rounded-lg border border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-neutral-900">
            <span className="text-xs text-neutral-500">Accuracy</span>
            <p className="mt-1.5 text-2xl font-semibold">
              {r.hasAnswerKey ? `${r.accuracyPercent}%` : '—'}
            </p>
          </div>
          <div className="rounded-lg border border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-neutral-900">
            <span className="flex items-center gap-1 text-xs text-emerald-600">
              <CheckCircle2 className="h-3.5 w-3.5" /> Correct
            </span>
            <p className="mt-1.5 text-2xl font-semibold text-emerald-600">{r.correct}</p>
          </div>
          <div className="rounded-lg border border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-neutral-900">
            <span className="flex items-center gap-1 text-xs text-red-600">
              <XCircle className="h-3.5 w-3.5" /> Incorrect
            </span>
            <p className="mt-1.5 text-2xl font-semibold text-red-600">{r.incorrect}</p>
          </div>
          <div className="rounded-lg border border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-neutral-900">
            <span className="flex items-center gap-1 text-xs text-neutral-500">
              <Clock className="h-3.5 w-3.5" /> Time Taken
            </span>
            <p className="mt-1.5 text-xl font-mono font-semibold">
              {formatCountdown(attempt.durationUsedSeconds)}
            </p>
            <span className="flex items-center gap-1 text-[11px] text-neutral-500">
              <MinusCircle className="h-3 w-3" /> {r.unattempted} skipped
            </span>
          </div>
        </div>

        {/* Section-Wise Breakdown */}
        <div className="rounded-lg border border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-900 overflow-hidden">
          <div className="border-b border-neutral-200 px-4 py-3 dark:border-neutral-800">
            <h3 className="text-sm font-semibold">Section-Wise Performance</h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-neutral-200 bg-neutral-50 text-neutral-500 dark:border-neutral-800 dark:bg-neutral-950">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Section</th>
                  <th className="px-4 py-2.5 font-medium">Questions</th>
                  <th className="px-4 py-2.5 font-medium">Attempted</th>
                  <th className="px-4 py-2.5 font-medium">Correct</th>
                  <th className="px-4 py-2.5 font-medium">Incorrect</th>
                  <th className="px-4 py-2.5 font-medium">Score</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                {r.sectionWise.map((s) => (
                  <tr key={s.section}>
                    <td className="px-4 py-2.5 font-medium">{s.section}</td>
                    <td className="px-4 py-2.5">{s.total}</td>
                    <td className="px-4 py-2.5">{s.attempted}</td>
                    <td className="px-4 py-2.5 text-emerald-600">{s.correct}</td>
                    <td className="px-4 py-2.5 text-red-600">{s.incorrect}</td>
                    <td className="px-4 py-2.5 font-mono font-semibold">
                      {r.hasAnswerKey ? `${s.score} / ${s.maxScore}` : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Question-wise Analysis Table */}
        {revealSolutions && (
          <div className="rounded-lg border border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-900 overflow-hidden">
            <div className="border-b border-neutral-200 px-4 py-3 dark:border-neutral-800">
              <h3 className="text-sm font-semibold">Question-Wise Analysis &amp; Solutions</h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-neutral-200 bg-neutral-50 text-neutral-500 dark:border-neutral-800 dark:bg-neutral-950">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Q. No</th>
                    <th className="px-4 py-2.5 font-medium">Section</th>
                    <th className="px-4 py-2.5 font-medium">Your Answer</th>
                    <th className="px-4 py-2.5 font-medium">Correct Answer</th>
                    <th className="px-4 py-2.5 font-medium">Status</th>
                    <th className="px-4 py-2.5 font-medium">Marks</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                  {questions.map((q) => {
                    const accepted = new Set<string>(q.acceptedAnswers || []);
                    if (q.correctAnswer) accepted.add(q.correctAnswer);
                    const isCorrect = q.isBonus || (q.selectedOption && accepted.has(q.selectedOption));
                    const marksObtained = q.isBonus
                      ? `+${q.marks}`
                      : !q.selectedOption
                      ? '0'
                      : isCorrect
                      ? `+${q.marks}`
                      : `-${q.negativeMarks}`;

                    return (
                      <tr key={q._id}>
                        <td className="px-4 py-2.5 font-mono font-semibold">Q.{q.questionNumber}</td>
                        <td className="px-4 py-2.5">{q.section}</td>
                        <td className="px-4 py-2.5 font-mono">{q.selectedOption || '—'}</td>
                        <td className="px-4 py-2.5 font-mono font-semibold text-emerald-600">
                          {q.isBonus ? 'BONUS' : Array.from(accepted).join(', ') || '—'}
                        </td>
                        <td className="px-4 py-2.5">
                          {q.isBonus ? (
                            <Badge variant="blue">Bonus</Badge>
                          ) : !q.selectedOption ? (
                            <Badge variant="neutral">Unattempted</Badge>
                          ) : isCorrect ? (
                            <Badge variant="green">Correct</Badge>
                          ) : (
                            <Badge variant="red">Incorrect</Badge>
                          )}
                        </td>
                        <td className="px-4 py-2.5 font-mono">{marksObtained}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </StudentLayout>
  );
}
