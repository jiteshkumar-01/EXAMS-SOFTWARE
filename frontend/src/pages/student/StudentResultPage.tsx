import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Award,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Eye,
  Lock,
  MinusCircle,
  Trophy,
  X,
  XCircle
} from 'lucide-react';
import { StudentLayout } from '../../components/layout/StudentLayout';
import { Badge } from '../../components/ui/Badge';
import { CardSkeleton } from '../../components/ui/Skeleton';
import { api } from '../../services/api';
import { AnswerOption, AttemptResult, MockTest } from '../../types';
import { formatCountdown, formatDateTime, normalizeDevanagariText } from '../../utils/format';

interface ResultResponse {
  resultsReleased: boolean;
  releaseMode?: string;
  availableUntil?: string;
  attempt: {
    _id: string;
    attemptCode: string;
    attemptNumber?: number;
    durationUsedSeconds: number;
    violationCount: number;
    result?: AttemptResult;
  };
  attemptSummary?: {
    maxAttempts: number;
    attemptsUsed: number;
    attemptsRemaining: number;
  };
  performanceLock?: {
    _id: string;
    bestScore: number;
    maxScore: number;
    percentage: number;
    attemptsUsed: number;
    locked: boolean;
    lockReason: string;
    lockedAt: string;
  } | null;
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
    language?: 'en' | 'hi' | 'bilingual';
    selectedOption: AnswerOption | null;
    correctAnswer: AnswerOption | null;
    acceptedAnswers?: AnswerOption[];
  }>;
}

type QuestionFilter = 'all' | 'incorrect' | 'correct' | 'skipped';

function getQuestionStatus(q: ResultResponse['questions'][number]) {
  const accepted = new Set<string>(q.acceptedAnswers || []);
  if (q.correctAnswer) accepted.add(q.correctAnswer);
  if (q.isBonus) return { kind: 'bonus' as const, accepted };
  if (!q.selectedOption) return { kind: 'skipped' as const, accepted };
  if (accepted.has(q.selectedOption)) return { kind: 'correct' as const, accepted };
  return { kind: 'incorrect' as const, accepted };
}

export function StudentResultPage() {
  const { id } = useParams<{ id: string }>();
  const [data, setData] = useState<ResultResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<QuestionFilter>('all');
  const [reviewIndex, setReviewIndex] = useState<number | null>(null);

  useEffect(() => {
    if (!id) return;
    api
      .get<ResultResponse>(`/api/student/attempts/${id}/result`)
      .then(setData)
      .finally(() => setLoading(false));
  }, [id]);

  const filterCounts = useMemo(() => {
    const list = data?.questions || [];
    let correct = 0;
    let incorrect = 0;
    let skipped = 0;
    for (const q of list) {
      const st = getQuestionStatus(q);
      if (st.kind === 'correct' || st.kind === 'bonus') correct++;
      else if (st.kind === 'incorrect') incorrect++;
      else skipped++;
    }
    return { all: list.length, correct, incorrect, skipped };
  }, [data?.questions]);

  const filteredQuestions = useMemo(() => {
    const list = data?.questions || [];
    if (filter === 'all') return list;
    return list.filter((q) => {
      const st = getQuestionStatus(q);
      if (filter === 'correct') return st.kind === 'correct' || st.kind === 'bonus';
      if (filter === 'incorrect') return st.kind === 'incorrect';
      return st.kind === 'skipped';
    });
  }, [data?.questions, filter]);

  const activeReviewQuestion =
    reviewIndex !== null && reviewIndex >= 0 && reviewIndex < filteredQuestions.length
      ? filteredQuestions[reviewIndex]
      : null;

  const handleCloseReview = useCallback(() => setReviewIndex(null), []);
  const handlePrevReview = useCallback(() => {
    setReviewIndex((prev) => (prev !== null && prev > 0 ? prev - 1 : prev));
  }, []);
  const handleNextReview = useCallback(() => {
    setReviewIndex((prev) =>
      prev !== null && prev < filteredQuestions.length - 1 ? prev + 1 : prev
    );
  }, [filteredQuestions.length]);

  useEffect(() => {
    if (reviewIndex === null) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') handleCloseReview();
      else if (e.key === 'ArrowLeft') handlePrevReview();
      else if (e.key === 'ArrowRight') handleNextReview();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [reviewIndex, handleCloseReview, handlePrevReview, handleNextReview]);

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
          <div className="flex flex-wrap items-center gap-3">
            {data.attemptSummary && (
              <span className="rounded-md border border-neutral-200 bg-white px-2.5 py-1 text-[11px] font-medium text-neutral-700 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-300">
                Attempt #{attempt.attemptNumber || data.attemptSummary.attemptsUsed} · Max:{' '}
                {data.attemptSummary.maxAttempts} · Used: {data.attemptSummary.attemptsUsed} ·
                Remaining: {data.attemptSummary.attemptsRemaining}
              </span>
            )}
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

        {/* Performance Lock (>60%) Banner */}
        {data.performanceLock?.locked && (
          <div className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-xs text-amber-900 space-y-2 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <Lock className="h-4 w-4 text-amber-600 shrink-0" />
              Mock Test Locked
            </div>
            <p>
              You have scored more than 60% in this mock test. As per the examination policy, this
              mock test is now locked for you and cannot be attempted again.
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1 text-[11px]">
              <div>
                <span className="text-neutral-500 block">Mock Test</span>
                <span className="font-semibold">{test.title}</span>
              </div>
              <div>
                <span className="text-neutral-500 block">Final Percentage</span>
                <span className="font-mono font-semibold">{data.performanceLock.percentage}%</span>
              </div>
              <div>
                <span className="text-neutral-500 block">Total Marks Obtained</span>
                <span className="font-mono font-semibold">
                  {data.performanceLock.bestScore} / {data.performanceLock.maxScore}
                </span>
              </div>
              <div>
                <span className="text-neutral-500 block">Reason for Locking</span>
                <span className="font-semibold">Locked – Score Above 60%</span>
              </div>
            </div>
          </div>
        )}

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
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-neutral-200 px-4 py-3 dark:border-neutral-800">
              <div>
                <h3 className="text-sm font-semibold">Question-Wise Analysis &amp; Solutions</h3>
                <p className="text-[11px] text-neutral-500">
                  Click the eye icon on any question to inspect the full question and options.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                {(
                  [
                    { key: 'all', label: 'All Questions', count: filterCounts.all },
                    { key: 'incorrect', label: 'Incorrect Questions', count: filterCounts.incorrect },
                    { key: 'correct', label: 'Correct Questions', count: filterCounts.correct },
                    { key: 'skipped', label: 'Skipped Questions', count: filterCounts.skipped }
                  ] as const
                ).map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => {
                      setFilter(item.key);
                      setReviewIndex(null);
                    }}
                    className={`rounded-md px-2.5 py-1.5 font-medium transition-colors ${
                      filter === item.key
                        ? 'bg-brand-600 text-white'
                        : 'border border-neutral-200 bg-neutral-50 text-neutral-700 hover:bg-neutral-100 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-300 dark:hover:bg-neutral-700'
                    }`}
                  >
                    {item.label} ({item.count})
                  </button>
                ))}
              </div>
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
                    <th className="px-4 py-2.5 font-medium text-right">Review</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                  {filteredQuestions.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-neutral-500">
                        No questions match the selected filter.
                      </td>
                    </tr>
                  ) : (
                    filteredQuestions.map((q, idx) => {
                      const { kind, accepted } = getQuestionStatus(q);
                      const marksObtained =
                        kind === 'bonus'
                          ? `+${q.marks}`
                          : kind === 'skipped'
                          ? '0'
                          : kind === 'correct'
                          ? `+${q.marks}`
                          : `-${q.negativeMarks}`;

                      return (
                        <tr
                          key={q._id}
                          onClick={() => setReviewIndex(idx)}
                          className={`cursor-pointer transition-colors hover:bg-neutral-50 dark:hover:bg-neutral-800/50 ${
                            kind === 'incorrect'
                              ? 'bg-red-50/30 dark:bg-red-950/10'
                              : ''
                          }`}
                        >
                          <td className="px-4 py-2.5 font-mono font-semibold">Q.{q.questionNumber}</td>
                          <td className="px-4 py-2.5">{q.section}</td>
                          <td className="px-4 py-2.5 font-mono">
                            {q.selectedOption ? (
                              <span
                                className={
                                  kind === 'incorrect'
                                    ? 'font-semibold text-red-600 dark:text-red-400'
                                    : kind === 'correct'
                                    ? 'font-semibold text-emerald-600 dark:text-emerald-400'
                                    : ''
                                }
                              >
                                {q.selectedOption}
                              </span>
                            ) : (
                              <span className="text-neutral-400">Skipped</span>
                            )}
                          </td>
                          <td className="px-4 py-2.5 font-mono font-semibold text-emerald-600 dark:text-emerald-400">
                            {q.isBonus ? 'BONUS' : Array.from(accepted).join(', ') || '—'}
                          </td>
                          <td className="px-4 py-2.5">
                            {kind === 'bonus' ? (
                              <Badge variant="blue">Bonus</Badge>
                            ) : kind === 'skipped' ? (
                              <Badge variant="neutral">Skipped</Badge>
                            ) : kind === 'correct' ? (
                              <Badge variant="green">Correct</Badge>
                            ) : (
                              <Badge variant="red">Incorrect</Badge>
                            )}
                          </td>
                          <td className="px-4 py-2.5 font-mono">{marksObtained}</td>
                          <td className="px-4 py-2.5 text-right">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setReviewIndex(idx);
                              }}
                              aria-label={`View Question ${q.questionNumber}`}
                              title="View Question"
                              className="inline-flex items-center gap-1 rounded-md border border-neutral-200 bg-white px-2.5 py-1 text-xs font-medium text-neutral-700 hover:border-brand-500 hover:text-brand-600 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-200 dark:hover:border-brand-500 dark:hover:text-brand-400"
                            >
                              <Eye className="h-3.5 w-3.5" />
                              <span className="hidden sm:inline">View</span>
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* Question Review Modal */}
      {activeReviewQuestion && (() => {
        const q = activeReviewQuestion;
        const { kind, accepted } = getQuestionStatus(q);
        const marksObtained =
          kind === 'bonus'
            ? `+${q.marks}`
            : kind === 'skipped'
            ? '0'
            : kind === 'correct'
            ? `+${q.marks}`
            : `-${q.negativeMarks}`;

        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-neutral-950/70 p-4 backdrop-blur-xs"
            onClick={handleCloseReview}
          >
            <div
              className="flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-2xl dark:border-neutral-800 dark:bg-neutral-900"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Modal Header */}
              <div className="flex items-center justify-between border-b border-neutral-200 px-5 py-3.5 dark:border-neutral-800">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-sm font-bold text-brand-600">
                    Question {q.questionNumber}
                  </span>
                  <Badge variant="neutral">{q.section}</Badge>
                  {kind === 'bonus' ? (
                    <Badge variant="blue">Bonus</Badge>
                  ) : kind === 'skipped' ? (
                    <Badge variant="neutral">Skipped</Badge>
                  ) : kind === 'correct' ? (
                    <Badge variant="green">Correct</Badge>
                  ) : (
                    <Badge variant="red">Incorrect</Badge>
                  )}
                  <span className="font-mono text-xs text-neutral-500">
                    Marks: {marksObtained}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleCloseReview}
                  aria-label="Close Review"
                  className="rounded-md p-1.5 text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900 dark:hover:bg-neutral-800 dark:hover:text-neutral-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {/* Modal Body + Side Question Palette */}
              <div className="flex flex-1 min-h-0 flex-col md:flex-row overflow-hidden">
                <div className="flex-1 overflow-y-auto p-5 space-y-5">
                  <div className="rounded-lg border border-neutral-200 bg-neutral-50/70 p-4 dark:border-neutral-800 dark:bg-neutral-950/60">
                    <p
                      lang={q.language === 'hi' ? 'hi' : undefined}
                      className="font-sans text-sm leading-relaxed text-neutral-900 dark:text-neutral-100 whitespace-pre-line"
                    >
                      {normalizeDevanagariText(q.questionText)}
                    </p>
                    {q.hasImage && (
                      <div className="mt-3">
                        <img
                          src={`/api/student/attempts/${attempt._id}/question-image/${q._id}`}
                          alt={`Question ${q.questionNumber} diagram`}
                          className="max-h-72 rounded-md border border-neutral-200 bg-white dark:border-neutral-700"
                        />
                      </div>
                    )}
                  </div>

                  {/* Options */}
                  <div className="space-y-2.5">
                    {(['A', 'B', 'C', 'D'] as AnswerOption[]).map((opt) => {
                      const isCorrectOpt = accepted.has(opt);
                      const isSelectedOpt = q.selectedOption === opt;
                      const isWrongSelected = isSelectedOpt && !isCorrectOpt && !q.isBonus;

                      let cardClass =
                        'border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-900';
                      if (isCorrectOpt) {
                        cardClass =
                          'border-emerald-500 bg-emerald-50/80 dark:border-emerald-600 dark:bg-emerald-950/40';
                      } else if (isWrongSelected) {
                        cardClass =
                          'border-red-500 bg-red-50/80 dark:border-red-600 dark:bg-red-950/40';
                      }

                      return (
                        <div
                          key={opt}
                          className={`flex items-start justify-between gap-3 rounded-lg border p-3.5 text-sm ${cardClass}`}
                        >
                          <div className="flex items-start gap-3">
                            <span
                              className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md font-mono text-xs font-bold ${
                                isCorrectOpt
                                  ? 'bg-emerald-600 text-white'
                                  : isWrongSelected
                                  ? 'bg-red-600 text-white'
                                  : 'bg-neutral-100 text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300'
                              }`}
                            >
                              {opt}
                            </span>
                            <span
                              lang={q.language === 'hi' ? 'hi' : undefined}
                              className="font-sans pt-0.5 text-neutral-900 dark:text-neutral-100 whitespace-pre-line"
                            >
                              {normalizeDevanagariText(q.options[opt]) || '—'}
                            </span>
                          </div>
                          <div className="flex shrink-0 items-center gap-1.5">
                            {isSelectedOpt && (
                              <Badge variant={isCorrectOpt || q.isBonus ? 'green' : 'red'}>
                                Your Answer
                              </Badge>
                            )}
                            {isCorrectOpt && (
                              <Badge variant="green">Correct Answer</Badge>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Answer Summary for Skipped / Incorrect */}
                  <div className="flex flex-wrap items-center gap-4 rounded-lg border border-neutral-200 bg-neutral-50 px-4 py-2.5 text-xs dark:border-neutral-800 dark:bg-neutral-950">
                    <div>
                      <span className="text-neutral-500">Your Answer: </span>
                      <span className="font-mono font-semibold">
                        {q.selectedOption ? q.selectedOption : 'Skipped (Not Attempted)'}
                      </span>
                    </div>
                    <div>
                      <span className="text-neutral-500">Correct Answer: </span>
                      <span className="font-mono font-semibold text-emerald-600 dark:text-emerald-400">
                        {q.isBonus ? 'BONUS' : Array.from(accepted).join(', ') || 'Not Available'}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Side Question Palette */}
                <aside className="w-full md:w-72 shrink-0 border-t md:border-t-0 md:border-l border-neutral-200 bg-neutral-50/70 p-4 flex flex-col gap-3 dark:border-neutral-800 dark:bg-neutral-950/60 overflow-hidden">
                  <div className="flex items-center justify-between border-b border-neutral-200 pb-2 dark:border-neutral-800 shrink-0">
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-neutral-500">
                      Question Palette
                    </h4>
                    <span className="font-mono text-[11px] text-neutral-500">
                      {filteredQuestions.length} Qs
                    </span>
                  </div>
                  <div className="grid grid-cols-5 gap-2 overflow-y-auto p-1.5 max-h-40 md:max-h-none md:flex-1 content-start">
                    {filteredQuestions.map((item, idx) => {
                      const itemStatus = getQuestionStatus(item).kind;
                      const isCurrent = idx === reviewIndex;
                      let paletteCls =
                        'border-neutral-300 bg-white text-neutral-700 hover:bg-neutral-100 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-300 dark:hover:bg-neutral-700/70';
                      if (itemStatus === 'bonus') {
                        paletteCls = 'border-blue-600 bg-blue-600 text-white';
                      } else if (itemStatus === 'correct') {
                        paletteCls = 'border-emerald-600 bg-emerald-600 text-white';
                      } else if (itemStatus === 'incorrect') {
                        paletteCls = 'border-red-600 bg-red-600 text-white';
                      }

                      return (
                        <button
                          key={item._id}
                          type="button"
                          onClick={() => setReviewIndex(idx)}
                          title={`Question ${item.questionNumber}`}
                          className={`flex h-9 w-full items-center justify-center rounded-md border text-xs font-semibold leading-none tabular-nums transition-all ${paletteCls} ${
                            isCurrent
                              ? 'ring-2 ring-brand-500 ring-offset-2 dark:ring-offset-neutral-900 shadow-sm font-bold z-10'
                              : ''
                          }`}
                        >
                          {item.questionNumber}
                        </button>
                      );
                    })}
                  </div>
                </aside>
              </div>

              {/* Modal Footer */}
              <div className="flex items-center justify-between border-t border-neutral-200 bg-neutral-50 px-5 py-3 dark:border-neutral-800 dark:bg-neutral-950">
                <span className="text-xs text-neutral-500">
                  Showing {reviewIndex! + 1} of {filteredQuestions.length}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handlePrevReview}
                    disabled={reviewIndex === 0}
                    className="inline-flex items-center gap-1 rounded-md border border-neutral-300 bg-white px-3 py-1.5 text-xs font-medium text-neutral-700 hover:bg-neutral-100 disabled:opacity-40 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-200"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                    Previous Question
                  </button>
                  <button
                    type="button"
                    onClick={handleNextReview}
                    disabled={reviewIndex === filteredQuestions.length - 1}
                    className="inline-flex items-center gap-1 rounded-md border border-neutral-300 bg-white px-3 py-1.5 text-xs font-medium text-neutral-700 hover:bg-neutral-100 disabled:opacity-40 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-200"
                  >
                    Next Question
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={handleCloseReview}
                    className="rounded-md bg-brand-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-brand-700"
                  >
                    Close Review
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}
    </StudentLayout>
  );
}
