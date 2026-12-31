import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Eye,
  ImageOff,
  RefreshCw,
  Search,
  X,
  XCircle
} from 'lucide-react';
import { StudentLayout } from '../../components/layout/StudentLayout';
import { Badge } from '../../components/ui/Badge';
import { EmptyState } from '../../components/ui/EmptyState';
import { DEFAULT_PAGE_SIZE, Pagination } from '../../components/ui/Pagination';
import { CardSkeleton } from '../../components/ui/Skeleton';
import { useToast } from '../../contexts/ToastContext';
import { api, ApiError } from '../../services/api';
import { AnswerOption } from '../../types';
import { formatDate, formatDateTime, normalizeDevanagariText } from '../../utils/format';

interface WrongQuestionSummary {
  attemptId: string;
  attemptCode: string;
  testId: string;
  testTitle: string;
  subject: string;
  testCode: string;
  submittedAt: string;
  wrongCount: number;
  totalQuestions: number;
  score: number | null;
  maxScore: number | null;
}

interface WrongQuestionItem {
  _id: string;
  questionNumber: number;
  section: string;
  questionText: string;
  hasImage: boolean;
  options: Record<AnswerOption, string>;
  marks: number;
  negativeMarks: number;
  language: 'en' | 'hi' | 'bilingual';
  selectedOption: AnswerOption;
  correctAnswer: AnswerOption | null;
  acceptedAnswers: AnswerOption[];
  explanation?: string;
}

interface AttemptWrongQuestionsResponse {
  resultsReleased: boolean;
  revealSolutions: boolean;
  attempt: {
    _id: string;
    attemptCode: string;
    submittedAt: string;
    score?: number | null;
    maxScore?: number | null;
  };
  test: {
    _id: string;
    title: string;
    subject: string;
    testCode: string;
  };
  wrongQuestions: WrongQuestionItem[];
}

function formatDayLabel(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString(undefined, {
    day: '2-digit',
    month: 'short',
    year: 'numeric'
  });
}

function getDayKey(iso?: string): string {
  if (!iso) return 'unknown';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'unknown';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`;
}

function QuestionDiagram({ src, alt }: { src: string; alt: string }) {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <div className="mt-3 inline-flex items-center gap-2 rounded-md border border-dashed border-neutral-300 bg-neutral-100 px-3 py-2 text-xs text-neutral-500 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-400">
        <ImageOff className="h-4 w-4 shrink-0" />
        <span>Diagram unavailable</span>
      </div>
    );
  }

  return (
    <div className="mt-3">
      <img
        src={src}
        alt={alt}
        onError={() => setFailed(true)}
        className="max-h-72 max-w-full rounded-md border border-neutral-200 bg-white object-contain dark:border-neutral-700"
      />
    </div>
  );
}

export function StudentWrongQuestionsPage() {
  const { attemptId } = useParams<{ attemptId: string }>();
  const navigate = useNavigate();
  const { toast } = useToast();

  const [summaries, setSummaries] = useState<WrongQuestionSummary[]>([]);
  const [detail, setDetail] = useState<AttemptWrongQuestionsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const [summaryPage, setSummaryPage] = useState(1);
  const [detailPage, setDetailPage] = useState(1);

  const loadList = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const data = await api.get<WrongQuestionSummary[]>('/api/student/wrong-questions');
      setSummaries(data);
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Failed to load wrong questions';
      setErrorMsg(msg);
      toast('error', 'Failed to load wrong questions', msg);
    } finally {
      setLoading(false);
    }
  }, [toast]);

  const loadDetail = useCallback(
    async (id: string) => {
      setLoading(true);
      setErrorMsg(null);
      try {
        const data = await api.get<AttemptWrongQuestionsResponse>(`/api/student/wrong-questions/${id}`);
        setDetail(data);
      } catch (err) {
        const msg = err instanceof ApiError ? err.message : 'Failed to load wrong questions';
        setErrorMsg(msg);
        setDetail(null);
        toast('error', 'Failed to load wrong questions', msg);
      } finally {
        setLoading(false);
      }
    },
    [toast]
  );

  useEffect(() => {
    setDetailPage(1);
    if (attemptId) {
      loadDetail(attemptId);
    } else {
      setDetail(null);
      loadList();
    }
  }, [attemptId, loadDetail, loadList]);

  useEffect(() => {
    setSummaryPage(1);
  }, [search]);

  const filteredSummaries = useMemo(() => {
    if (!search.trim()) return summaries;
    const q = search.trim().toLowerCase();
    return summaries.filter(
      (s) =>
        s.testTitle.toLowerCase().includes(q) ||
        s.subject.toLowerCase().includes(q) ||
        s.attemptCode.toLowerCase().includes(q) ||
        formatDayLabel(s.submittedAt).toLowerCase().includes(q)
    );
  }, [summaries, search]);

  const totalSummaryPages = Math.max(1, Math.ceil(filteredSummaries.length / DEFAULT_PAGE_SIZE));
  const safeSummaryPage = Math.min(summaryPage, totalSummaryPages);
  const paginatedSummaries = useMemo(() => {
    const start = (safeSummaryPage - 1) * DEFAULT_PAGE_SIZE;
    return filteredSummaries.slice(start, start + DEFAULT_PAGE_SIZE);
  }, [filteredSummaries, safeSummaryPage]);

  const groupedByDay = useMemo(() => {
    const groups: Array<{ dayKey: string; dayLabel: string; items: WrongQuestionSummary[] }> = [];
    const map = new Map<string, { dayKey: string; dayLabel: string; items: WrongQuestionSummary[] }>();

    for (const item of paginatedSummaries) {
      const key = getDayKey(item.submittedAt);
      let group = map.get(key);
      if (!group) {
        group = { dayKey: key, dayLabel: formatDayLabel(item.submittedAt), items: [] };
        map.set(key, group);
        groups.push(group);
      }
      group.items.push(item);
    }
    return groups;
  }, [paginatedSummaries]);

  if (attemptId) {
    if (loading) {
      return (
        <StudentLayout title="Wrong Questions – Day Wise">
          <CardSkeleton count={4} />
        </StudentLayout>
      );
    }

    if (errorMsg || !detail) {
      return (
        <StudentLayout title="Wrong Questions – Day Wise">
          <div className="space-y-4">
            <button
              type="button"
              onClick={() => navigate('/student/wrong-questions')}
              className="inline-flex items-center gap-1.5 rounded-md border border-neutral-300 bg-white px-3 py-1.5 text-xs font-medium text-neutral-700 hover:bg-neutral-50 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-200 dark:hover:bg-neutral-800"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Mock Tests
            </button>
            <EmptyState
              icon={<AlertCircle className="h-7 w-7 text-red-500" />}
              title="Unable to load wrong questions"
              description={errorMsg || 'This mock test attempt could not be found or is unavailable.'}
              action={
                <button
                  type="button"
                  onClick={() => loadDetail(attemptId)}
                  className="inline-flex items-center gap-1.5 rounded-md bg-brand-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-brand-700"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Retry
                </button>
              }
            />
          </div>
        </StudentLayout>
      );
    }

    const wrongQuestions = detail.wrongQuestions || [];
    const totalDetailPages = Math.max(1, Math.ceil(wrongQuestions.length / DEFAULT_PAGE_SIZE));
    const safeDetailPage = Math.min(detailPage, totalDetailPages);
    const detailStartIdx = (safeDetailPage - 1) * DEFAULT_PAGE_SIZE;
    const paginatedWrongQuestions = wrongQuestions.slice(
      detailStartIdx,
      detailStartIdx + DEFAULT_PAGE_SIZE
    );

    return (
      <StudentLayout title={`Wrong Questions — ${detail.test.title}`}>
        <div className="space-y-5 min-w-0">
          {/* Top Bar */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg border border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-neutral-900">
            <div className="flex flex-wrap items-start sm:items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => navigate('/student/wrong-questions')}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-neutral-300 bg-white px-3 py-1.5 text-xs font-medium text-neutral-700 hover:bg-neutral-50 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-200 dark:hover:bg-neutral-700"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Back to Mock Tests
              </button>
              <div className="min-w-0">
                <h2 className="text-base font-semibold text-neutral-900 dark:text-neutral-100 break-words">
                  {detail.test.title}
                </h2>
                <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-neutral-500">
                  <span className="inline-flex items-center gap-1">
                    <Calendar className="h-3.5 w-3.5" />
                    {formatDayLabel(detail.attempt.submittedAt)}
                  </span>
                  <span>·</span>
                  <span>{detail.test.subject}</span>
                  <span>·</span>
                  <span className="font-mono">{detail.attempt.attemptCode}</span>
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              <Badge variant={wrongQuestions.length > 0 ? 'red' : 'green'}>
                Total Wrong Questions: {wrongQuestions.length}
              </Badge>
            </div>
          </div>

          {/* Wrong Questions List */}
          {!detail.resultsReleased || !detail.revealSolutions ? (
            <EmptyState
              icon={<XCircle className="h-7 w-7" />}
              title="Solutions not released yet"
              description="Wrong questions will appear once results and answer keys are released for this test."
            />
          ) : wrongQuestions.length === 0 ? (
            <EmptyState
              icon={<CheckCircle2 className="h-7 w-7 text-emerald-500" />}
              title="No Wrong Answers!"
              description="You did not have any incorrectly answered questions in this mock test attempt."
            />
          ) : (
            <div className="space-y-4">
              {paginatedWrongQuestions.map((q, idx) => {
                const globalIdx = detailStartIdx + idx;
                const accepted = new Set<string>(q.acceptedAnswers || []);
                if (q.correctAnswer) accepted.add(q.correctAnswer);
                const isHindi = q.language === 'hi' || q.language === 'bilingual';

                return (
                  <div
                    key={q._id}
                    className="rounded-lg border border-neutral-200 bg-white p-4 sm:p-5 space-y-4 dark:border-neutral-800 dark:bg-neutral-900"
                  >
                    {/* Question Header */}
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-100 pb-3 dark:border-neutral-800">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center rounded-md bg-brand-600 px-2.5 py-1 font-mono text-xs font-bold text-white">
                          Q.{q.questionNumber}
                        </span>
                        <Badge variant="neutral">{q.section}</Badge>
                      </div>
                      <div className="flex items-center gap-2.5">
                        <span className="font-mono text-xs font-medium text-red-600 dark:text-red-400">
                          -{q.negativeMarks} Marks
                        </span>
                        <button
                          type="button"
                          onClick={() => setActiveIndex(globalIdx)}
                          className="inline-flex items-center gap-1.5 rounded-md border border-brand-500/40 bg-brand-50 px-2.5 py-1 text-xs font-medium text-brand-700 hover:bg-brand-100 dark:border-brand-500/40 dark:bg-brand-950/50 dark:text-brand-300 dark:hover:bg-brand-950"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          View Question
                        </button>
                      </div>
                    </div>

                    {/* Complete Original Question */}
                    <div className="rounded-lg border border-neutral-200 bg-neutral-50/70 p-3.5 sm:p-4 dark:border-neutral-800 dark:bg-neutral-950/60">
                      <p
                        lang={q.language === 'hi' ? 'hi' : undefined}
                        className={`text-sm leading-relaxed text-neutral-900 dark:text-neutral-100 whitespace-pre-line break-words ${
                          isHindi ? 'font-devanagari' : 'font-sans'
                        }`}
                      >
                        {normalizeDevanagariText(q.questionText)}
                      </p>
                      {q.hasImage && (
                        <QuestionDiagram
                          src={`/api/student/attempts/${detail.attempt._id}/question-image/${q._id}`}
                          alt={`Question ${q.questionNumber} diagram`}
                        />
                      )}
                    </div>

                    {/* All Four Options */}
                    <div className="space-y-2">
                      {(['A', 'B', 'C', 'D'] as AnswerOption[]).map((opt) => {
                        const isCorrectOpt = accepted.has(opt);
                        const isWrongSelected = q.selectedOption === opt && !isCorrectOpt;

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
                            className={`flex flex-wrap items-start justify-between gap-2.5 rounded-lg border p-3 text-sm ${cardClass}`}
                          >
                            <div className="flex min-w-0 flex-1 items-start gap-2.5 sm:gap-3">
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
                                className={`min-w-0 flex-1 pt-0.5 text-neutral-900 dark:text-neutral-100 whitespace-pre-line break-words ${
                                  isHindi ? 'font-devanagari' : 'font-sans'
                                }`}
                              >
                                {normalizeDevanagariText(q.options[opt]) || '—'}
                              </span>
                            </div>
                            <div className="flex shrink-0 items-center gap-1.5">
                              {isWrongSelected && <Badge variant="red">Your Answer</Badge>}
                              {isCorrectOpt && <Badge variant="green">Correct Answer</Badge>}
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {/* Selected vs Correct Answer Summary */}
                    <div className="flex flex-wrap items-center gap-4 rounded-lg border border-neutral-200 bg-neutral-50 px-3.5 py-2.5 text-xs dark:border-neutral-800 dark:bg-neutral-950">
                      <div>
                        <span className="text-neutral-500">Your Answer: </span>
                        <span className="font-mono font-semibold text-red-600 dark:text-red-400">
                          {q.selectedOption}
                        </span>
                      </div>
                      <div>
                        <span className="text-neutral-500">Correct Answer: </span>
                        <span className="font-mono font-semibold text-emerald-600 dark:text-emerald-400">
                          {Array.from(accepted).join(', ')}
                        </span>
                      </div>
                    </div>

                    {q.explanation && (
                      <div className="rounded-lg border border-brand-200 bg-brand-50/50 p-3 text-xs dark:border-brand-900/40 dark:bg-brand-950/30">
                        <span className="font-semibold text-brand-700 dark:text-brand-300">
                          Explanation:{' '}
                        </span>
                        <span className="whitespace-pre-line text-neutral-700 dark:text-neutral-200">
                          {normalizeDevanagariText(q.explanation)}
                        </span>
                      </div>
                    )}
                  </div>
                );
              })}
              <Pagination
                page={safeDetailPage}
                limit={DEFAULT_PAGE_SIZE}
                total={wrongQuestions.length}
                onPageChange={setDetailPage}
                itemLabel="wrong questions"
                className="rounded-lg border border-neutral-200 dark:border-neutral-800"
              />
            </div>
          )}

          {/* Full Question Detail Modal */}
          {activeIndex !== null && wrongQuestions[activeIndex] && (() => {
            const q = wrongQuestions[activeIndex];
            const accepted = new Set<string>(q.acceptedAnswers || []);
            if (q.correctAnswer) accepted.add(q.correctAnswer);
            const isHindi = q.language === 'hi' || q.language === 'bilingual';
            return (
              <div
                className="fixed inset-0 z-50 flex items-center justify-center bg-neutral-950/75 sm:p-4"
                onClick={() => setActiveIndex(null)}
              >
                <div
                  className="flex h-[100dvh] w-full flex-col overflow-hidden bg-white dark:bg-neutral-900 sm:h-auto sm:max-h-[90vh] sm:max-w-3xl sm:rounded-xl sm:border sm:border-neutral-200 dark:sm:border-neutral-800"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="flex items-center justify-between gap-2 border-b border-neutral-200 px-4 py-3 dark:border-neutral-800">
                    <div className="min-w-0">
                      <p className="truncate text-xs font-medium text-neutral-500">
                        {detail.test.title} · {q.section}
                      </p>
                      <h3 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
                        Question {q.questionNumber} ({activeIndex + 1} of {wrongQuestions.length})
                      </h3>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveIndex(null)}
                      aria-label="Close question modal"
                      className="rounded-md p-1.5 hover:bg-neutral-100 dark:hover:bg-neutral-800"
                    >
                      <X className="h-5 w-5" />
                    </button>
                  </div>

                  <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
                    <div className="rounded-lg border border-neutral-200 bg-neutral-50 p-4 dark:border-neutral-800 dark:bg-neutral-950">
                      <p
                        lang={q.language === 'hi' ? 'hi' : undefined}
                        className={`text-sm sm:text-base leading-relaxed whitespace-pre-line break-words ${
                          isHindi ? 'font-devanagari' : 'font-sans'
                        }`}
                      >
                        {normalizeDevanagariText(q.questionText)}
                      </p>
                      {q.hasImage && (
                        <QuestionDiagram
                          src={`/api/student/attempts/${detail.attempt._id}/question-image/${q._id}`}
                          alt={`Question ${q.questionNumber} diagram`}
                        />
                      )}
                    </div>

                    <div className="space-y-2">
                      {(['A', 'B', 'C', 'D'] as AnswerOption[]).map((opt) => {
                        const isCorrectOpt = accepted.has(opt);
                        const isWrongSelected = q.selectedOption === opt && !isCorrectOpt;
                        return (
                          <div
                            key={opt}
                            className={`flex flex-wrap items-start justify-between gap-2 rounded-lg border p-3 text-sm ${
                              isCorrectOpt
                                ? 'border-emerald-500 bg-emerald-50/80 dark:border-emerald-600 dark:bg-emerald-950/40'
                                : isWrongSelected
                                ? 'border-red-500 bg-red-50/80 dark:border-red-600 dark:bg-red-950/40'
                                : 'border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-900'
                            }`}
                          >
                            <div className="flex min-w-0 flex-1 items-start gap-2.5">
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
                                className={`min-w-0 flex-1 pt-0.5 whitespace-pre-line break-words ${
                                  isHindi ? 'font-devanagari' : 'font-sans'
                                }`}
                              >
                                {normalizeDevanagariText(q.options[opt]) || '—'}
                              </span>
                            </div>
                            <div className="flex shrink-0 items-center gap-1.5">
                              {isWrongSelected && <Badge variant="red">Your Answer</Badge>}
                              {isCorrectOpt && <Badge variant="green">Correct Answer</Badge>}
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {q.explanation && (
                      <div className="rounded-lg border border-brand-200 bg-brand-50/50 p-3.5 text-xs dark:border-brand-900/40 dark:bg-brand-950/30">
                        <p className="font-semibold text-brand-700 dark:text-brand-300 mb-1">
                          Explanation
                        </p>
                        <p className="whitespace-pre-line text-neutral-700 dark:text-neutral-200">
                          {normalizeDevanagariText(q.explanation)}
                        </p>
                      </div>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-2 border-t border-neutral-200 bg-neutral-50 px-4 py-3 dark:border-neutral-800 dark:bg-neutral-950">
                    <button
                      type="button"
                      disabled={activeIndex === 0}
                      onClick={() => setActiveIndex((i) => (i !== null && i > 0 ? i - 1 : i))}
                      className="inline-flex items-center gap-1 rounded-md border border-neutral-300 bg-white px-3 py-1.5 text-xs font-medium disabled:opacity-40 dark:border-neutral-700 dark:bg-neutral-900"
                    >
                      <ChevronLeft className="h-3.5 w-3.5" />
                      Previous
                    </button>
                    <button
                      type="button"
                      disabled={activeIndex >= wrongQuestions.length - 1}
                      onClick={() =>
                        setActiveIndex((i) =>
                          i !== null && i < wrongQuestions.length - 1 ? i + 1 : i
                        )
                      }
                      className="inline-flex items-center gap-1 rounded-md bg-brand-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-brand-700 disabled:opacity-40"
                    >
                      Next
                      <ChevronRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })()}
        </div>
      </StudentLayout>
    );
  }

  // List View: Wrong Questions – Day Wise
  return (
    <StudentLayout title="Wrong Questions – Day Wise">
      <div className="space-y-5 min-w-0">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg border border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-neutral-900">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
              Wrong Questions – Day Wise
            </h2>
            <p className="mt-0.5 text-xs text-neutral-500">
              Click any completed mock test below to review all incorrectly answered questions together.
            </p>
          </div>
          <div className="relative w-full sm:w-72 shrink-0">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-neutral-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search mock test or date..."
              className="w-full rounded-md border border-neutral-300 bg-white pl-9 pr-3 py-2 text-xs focus:border-brand-500 focus:outline-none dark:border-neutral-700 dark:bg-neutral-950"
            />
          </div>
        </div>

        {loading ? (
          <CardSkeleton count={4} />
        ) : errorMsg ? (
          <EmptyState
            icon={<AlertCircle className="h-7 w-7 text-red-500" />}
            title="Failed to load mock tests"
            description={errorMsg}
            action={
              <button
                type="button"
                onClick={loadList}
                className="inline-flex items-center gap-1.5 rounded-md bg-brand-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-brand-700"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Retry
              </button>
            }
          />
        ) : groupedByDay.length === 0 ? (
          <EmptyState
            icon={<XCircle className="h-7 w-7" />}
            title="No completed mock tests found"
            description="Complete a mock test with released solutions to review your day-wise wrong questions here."
          />
        ) : (
          <div className="space-y-6">
            {groupedByDay.map((group) => (
              <section key={group.dayKey} className="space-y-2.5">
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-neutral-500">
                  <Calendar className="h-3.5 w-3.5 text-brand-600" />
                  <span>{group.dayLabel}</span>
                </div>
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  {group.items.map((item) => (
                    <button
                      key={item.attemptId}
                      type="button"
                      onClick={() => navigate(`/student/wrong-questions/${item.attemptId}`)}
                      className="flex items-center justify-between gap-3 rounded-lg border border-neutral-200 bg-white p-4 text-left transition-all hover:border-brand-500 hover:shadow-xs dark:border-neutral-800 dark:bg-neutral-900 dark:hover:border-brand-500"
                    >
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span className="text-sm font-semibold text-neutral-900 dark:text-neutral-100 break-words">
                            {item.testTitle}
                          </span>
                          <span className="text-xs text-neutral-400">–</span>
                          <span className="text-xs font-medium text-brand-600 dark:text-brand-400">
                            {formatDate(item.submittedAt)}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-neutral-500">
                          <span>{item.subject}</span>
                          <span>·</span>
                          <span className="font-mono">{item.attemptCode}</span>
                          <span>·</span>
                          <span>{formatDateTime(item.submittedAt)}</span>
                          {item.score !== null && item.maxScore !== null && (
                            <>
                              <span>·</span>
                              <span className="font-mono">
                                Score: {item.score}/{item.maxScore}
                              </span>
                            </>
                          )}
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        <Badge variant={item.wrongCount > 0 ? 'red' : 'green'}>
                          {item.wrongCount} Wrong
                        </Badge>
                        <ChevronRight className="h-4 w-4 text-neutral-400" />
                      </div>
                    </button>
                  ))}
                </div>
              </section>
            ))}

            <Pagination
              page={safeSummaryPage}
              limit={DEFAULT_PAGE_SIZE}
              total={filteredSummaries.length}
              onPageChange={setSummaryPage}
              itemLabel="mock tests"
              className="rounded-lg border border-neutral-200 dark:border-neutral-800"
            />
          </div>
        )}
      </div>
    </StudentLayout>
  );
}
