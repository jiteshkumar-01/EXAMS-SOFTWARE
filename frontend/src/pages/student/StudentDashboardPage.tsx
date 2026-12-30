import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  BookOpen,
  Calendar,
  ChevronRight,
  Clock,
  FileText,
  Lock,
  Play,
  Search,
  XCircle
} from 'lucide-react';
import { StudentLayout } from '../../components/layout/StudentLayout';
import { Badge, statusToVariant } from '../../components/ui/Badge';
import { EmptyState } from '../../components/ui/EmptyState';
import { CardSkeleton } from '../../components/ui/Skeleton';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import { api, ApiError } from '../../services/api';
import { MockTest, TestAttempt } from '../../types';
import { formatCountdown, formatDateTime } from '../../utils/format';

export function StudentDashboardPage() {
  const { user } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();

  const [tests, setTests] = useState<MockTest[]>([]);
  const [attempts, setAttempts] = useState<TestAttempt[]>([]);
  const [wrongSummaries, setWrongSummaries] = useState<
    Array<{
      attemptId: string;
      attemptCode: string;
      testTitle: string;
      submittedAt: string;
      wrongCount: number;
    }>
  >([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [subjectFilter, setSubjectFilter] = useState('all');
  const [currentPage, setCurrentPage] = useState(1);
  const [startingId, setStartingId] = useState<string | null>(null);
  const TESTS_PER_PAGE = 6;

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [testList, attemptList, wrongList] = await Promise.all([
        api.get<MockTest[]>('/api/student/tests'),
        api.get<TestAttempt[]>('/api/student/attempts'),
        api
          .get<
            Array<{
              attemptId: string;
              attemptCode: string;
              testTitle: string;
              submittedAt: string;
              wrongCount: number;
            }>
          >('/api/student/wrong-questions')
          .catch(() => [])
      ]);
      setTests(testList);
      setAttempts(attemptList);
      setWrongSummaries(wrongList);
    } catch (err) {
      toast('error', 'Error', err instanceof ApiError ? err.message : 'Failed to load tests');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const subjects = useMemo(() => {
    const set = new Set(tests.map((t) => t.subject).filter(Boolean));
    return Array.from(set).sort();
  }, [tests]);

  const filteredTests = useMemo(() => {
    return tests.filter((t) => {
      if (subjectFilter !== 'all' && t.subject !== subjectFilter) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        return (
          t.title.toLowerCase().includes(q) ||
          t.subject.toLowerCase().includes(q) ||
          (t.description || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [tests, subjectFilter, search]);

  useEffect(() => {
    setCurrentPage(1);
  }, [search, subjectFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredTests.length / TESTS_PER_PAGE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedTests = useMemo(() => {
    const start = (safePage - 1) * TESTS_PER_PAGE;
    return filteredTests.slice(start, start + TESTS_PER_PAGE);
  }, [filteredTests, safePage]);

  const activeAttempts = attempts.filter((a) => a.status === 'in_progress');
  const lockedAttempts = attempts.filter((a) => a.status === 'locked');
  const completedCount = attempts.filter((a) => a.status === 'completed').length;

  const handleStartOrResume = (test: MockTest) => {
    navigate(`/student/tests/${test._id}/instructions`);
  };

  return (
    <StudentLayout title="Student Dashboard">
      <div className="space-y-6">
        {/* Welcome Banner */}
        <div className="rounded-lg border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-neutral-900">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="text-lg font-semibold text-neutral-900 dark:text-neutral-100">
                Welcome back, {user?.name}
              </h2>
              <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
                Select a published mock test below. Solve questions in your physical notebook while
                viewing the secure exam PDF.
              </p>
            </div>
            <div className="grid grid-cols-3 gap-2 sm:flex sm:items-center sm:gap-3 text-xs">
              <div className="rounded-md border border-neutral-200 px-2.5 py-2 text-center sm:text-left sm:px-3 dark:border-neutral-800">
                <span className="block text-[11px] text-neutral-500">Available</span>
                <span className="text-base font-semibold">{tests.filter((t) => t.isAvailableNow).length}</span>
              </div>
              <div className="rounded-md border border-neutral-200 px-2.5 py-2 text-center sm:text-left sm:px-3 dark:border-neutral-800">
                <span className="block text-[11px] text-neutral-500">Completed</span>
                <span className="text-base font-semibold text-emerald-600">{completedCount}</span>
              </div>
              <div className="rounded-md border border-neutral-200 px-2.5 py-2 text-center sm:text-left sm:px-3 dark:border-neutral-800">
                <span className="block text-[11px] text-neutral-500">Locked</span>
                <span className="text-base font-semibold text-red-600">{lockedAttempts.length}</span>
              </div>
            </div>
          </div>
        </div>

        {/* Locked / Active Alerts */}
        {lockedAttempts.length > 0 && (
          <div className="rounded-lg border border-red-200 bg-red-50 p-4 dark:border-red-900/50 dark:bg-red-950/40">
            <div className="flex items-start gap-3">
              <Lock className="h-4 w-4 text-red-600 mt-0.5 shrink-0" />
              <div className="flex-1 text-xs">
                <p className="font-semibold text-red-800 dark:text-red-300">
                  You have {lockedAttempts.length} locked exam attempt(s)
                </p>
                <p className="mt-0.5 text-red-700 dark:text-red-400">
                  An administrator must review and unlock your attempt before you can resume.
                </p>
              </div>
            </div>
          </div>
        )}

        {activeAttempts.length > 0 && (
          <div className="rounded-lg border border-brand-200 bg-brand-50 p-4 dark:border-brand-900/50 dark:bg-brand-950/30">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2.5 text-xs">
                <AlertTriangle className="h-4 w-4 text-brand-600 mt-0.5 shrink-0" />
                <div>
                  <p className="font-semibold text-neutral-900 dark:text-neutral-100">
                    Active Examination in Progress
                  </p>
                  <p className="text-neutral-600 dark:text-neutral-400">
                    Your server-controlled timer is running. Resume immediately.
                  </p>
                </div>
              </div>
              <button
                onClick={() => navigate(`/student/exam/${activeAttempts[0]._id}`)}
                className="rounded-md bg-brand-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-brand-700 shrink-0"
              >
                Resume Exam
              </button>
            </div>
          </div>
        )}

        {/* Wrong Questions – Day Wise Quick Access */}
        <div className="rounded-lg border border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-neutral-900">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-md bg-red-50 text-red-600 dark:bg-red-950/60 dark:text-red-400">
                <XCircle className="h-4 w-4" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
                  Wrong Questions – Day Wise
                </h3>
                <p className="text-[11px] text-neutral-500">
                  Review all incorrectly answered questions grouped by mock test and date.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => navigate('/student/wrong-questions')}
              className="inline-flex items-center gap-1 rounded-md border border-neutral-300 bg-white px-3 py-1.5 text-xs font-medium text-neutral-700 hover:bg-neutral-50 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-200 dark:hover:bg-neutral-700"
            >
              Open All
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {wrongSummaries.length > 0 && (
            <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {wrongSummaries.slice(0, 3).map((item) => (
                <button
                  key={item.attemptId}
                  type="button"
                  onClick={() => navigate(`/student/wrong-questions/${item.attemptId}`)}
                  className="flex items-center justify-between gap-2 rounded-md border border-neutral-200 bg-neutral-50/70 px-3 py-2 text-left text-xs transition-colors hover:border-brand-500 dark:border-neutral-800 dark:bg-neutral-950/60 dark:hover:border-brand-500"
                >
                  <div className="min-w-0">
                    <p className="truncate font-medium text-neutral-900 dark:text-neutral-100">
                      {item.testTitle}
                    </p>
                    <p className="text-[11px] text-neutral-500">
                      {new Date(item.submittedAt).toLocaleDateString(undefined, {
                        day: '2-digit',
                        month: 'short',
                        year: 'numeric'
                      })}
                    </p>
                  </div>
                  <Badge variant={item.wrongCount > 0 ? 'red' : 'green'}>
                    {item.wrongCount} Wrong
                  </Badge>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Search & Filter */}
        <div className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1 max-w-md">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-neutral-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search mock tests by title or subject..."
              className="w-full rounded-md border border-neutral-200 bg-white py-1.5 pl-9 pr-3 text-sm dark:border-neutral-800 dark:bg-neutral-900"
            />
          </div>
          <select
            value={subjectFilter}
            onChange={(e) => setSubjectFilter(e.target.value)}
            className="rounded-md border border-neutral-200 bg-white px-3 py-1.5 text-sm dark:border-neutral-800 dark:bg-neutral-900"
          >
            <option value="all">All Subjects</option>
            {subjects.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>

        {/* Tests Grid */}
        {loading ? (
          <CardSkeleton count={4} />
        ) : filteredTests.length === 0 ? (
          <EmptyState
            icon={<BookOpen className="h-5 w-5" />}
            title="No mock tests available"
            description="Check back later when an administrator publishes new mock tests."
          />
        ) : (
          <>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
              {paginatedTests.map((test) => {
              const maxAttempts = test.maxAttempts || 1;
              const attemptsUsed = test.attemptsUsed ?? 0;
              const attemptsRemaining =
                test.attemptsRemaining ?? Math.max(0, maxAttempts - attemptsUsed);
              const exhausted = attemptsUsed >= maxAttempts && !test.activeAttempt;
              const isLocked = test.activeAttempt?.status === 'locked';
              const isInProgress = test.activeAttempt?.status === 'in_progress';

              return (
                <div
                  key={test._id}
                  className="flex flex-col justify-between rounded-lg border border-neutral-200 bg-white p-5 shadow-2xs dark:border-neutral-800 dark:bg-neutral-900"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="max-w-[65%] truncate rounded bg-neutral-100 px-2 py-0.5 text-[11px] font-medium text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300">
                        {test.subject}
                      </span>
                      {isLocked ? (
                        <Badge variant="red">Locked</Badge>
                      ) : isInProgress ? (
                        <Badge variant="orange">In Progress</Badge>
                      ) : exhausted ? (
                        <Badge variant="neutral">Limit Reached</Badge>
                      ) : test.isUpcoming ? (
                        <Badge variant="amber">Upcoming</Badge>
                      ) : test.isExpired ? (
                        <Badge variant="neutral">Expired</Badge>
                      ) : (
                        <Badge variant={statusToVariant(test.status)}>Available</Badge>
                      )}
                    </div>

                    <h3 className="mt-3 line-clamp-2 text-sm font-semibold text-neutral-900 dark:text-neutral-100">
                      {test.title}
                    </h3>
                    {test.description && (
                      <p className="mt-1 line-clamp-2 text-xs text-neutral-500 dark:text-neutral-400">
                        {test.description}
                      </p>
                    )}

                    <div className="mt-4 grid grid-cols-2 gap-2 border-t border-neutral-100 pt-3 text-xs text-neutral-600 dark:border-neutral-800 dark:text-neutral-400">
                      <span className="flex items-center gap-1.5">
                        <FileText className="h-3.5 w-3.5 shrink-0 text-neutral-400" />
                        {test.pdf.pageCount} pages
                      </span>
                      <span className="flex items-center gap-1.5">
                        <Clock className="h-3.5 w-3.5 shrink-0 text-neutral-400" />
                        {test.durationMinutes} min
                      </span>
                      <span className="col-span-2 flex items-center gap-1.5 text-[11px]">
                        <Calendar className="h-3.5 w-3.5 shrink-0 text-neutral-400" />
                        <span className="truncate">
                          {test.availableFrom
                            ? `From ${formatDateTime(test.availableFrom)}`
                            : 'Available anytime'}
                        </span>
                      </span>
                    </div>

                    {/* Attempt Tracking Summary */}
                    <div className="mt-3 grid grid-cols-3 gap-1.5 rounded-md border border-neutral-100 bg-neutral-50 p-2 text-center text-[11px] dark:border-neutral-800 dark:bg-neutral-950">
                      <div>
                        <span className="block text-[10px] text-neutral-500">Max Attempts</span>
                        <span className="font-mono font-semibold text-neutral-900 dark:text-neutral-100">
                          {maxAttempts}
                        </span>
                      </div>
                      <div>
                        <span className="block text-[10px] text-neutral-500">Used</span>
                        <span className="font-mono font-semibold text-neutral-900 dark:text-neutral-100">
                          {attemptsUsed}
                        </span>
                      </div>
                      <div>
                        <span className="block text-[10px] text-neutral-500">Remaining</span>
                        <span
                          className={`font-mono font-semibold ${
                            attemptsRemaining > 0
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-red-600 dark:text-red-400'
                          }`}
                        >
                          {attemptsRemaining}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="mt-4 pt-2">
                    {isLocked ? (
                      <button
                        onClick={() => navigate(`/student/exam/${test.activeAttempt!._id}`)}
                        className="w-full rounded-md border border-red-200 bg-red-50 py-2.5 text-xs font-medium text-red-700 hover:bg-red-100 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300"
                      >
                        <Lock className="inline h-3.5 w-3.5 mr-1.5" />
                        View Lock Status
                      </button>
                    ) : isInProgress ? (
                      <button
                        onClick={() => handleStartOrResume(test)}
                        className="w-full rounded-md bg-brand-600 py-2.5 text-xs font-medium text-white hover:bg-brand-700"
                      >
                        Continue ({formatCountdown(test.activeAttempt!.remainingSeconds)} left)
                      </button>
                    ) : (
                      <button
                        disabled={!test.isAvailableNow || exhausted || startingId === test._id}
                        onClick={() => handleStartOrResume(test)}
                        className="w-full rounded-md bg-neutral-900 py-2.5 px-3 text-xs font-medium text-white hover:bg-neutral-800 disabled:cursor-not-allowed disabled:opacity-45 dark:bg-brand-600 dark:hover:bg-brand-700"
                      >
                        <Play className="inline h-3.5 w-3.5 mr-1.5" />
                        {startingId === test._id
                          ? 'Starting...'
                          : exhausted
                          ? 'Maximum Attempts Reached'
                          : test.isUpcoming
                          ? 'Not Yet Open'
                          : attemptsUsed > 0 && attemptsRemaining > 0
                          ? `Start Mock Test (${attemptsRemaining} Attempt${attemptsRemaining > 1 ? 's' : ''} Remaining)`
                          : 'Start Mock Test'}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
            </div>

            {/* Pagination Controls */}
            {filteredTests.length > TESTS_PER_PAGE && (
              <div className="flex flex-col sm:flex-row items-center justify-between gap-3 rounded-lg border border-neutral-200 bg-white px-4 py-3 text-xs dark:border-neutral-800 dark:bg-neutral-900">
                <span className="text-neutral-500 dark:text-neutral-400">
                  Showing {(safePage - 1) * TESTS_PER_PAGE + 1}–
                  {Math.min(safePage * TESTS_PER_PAGE, filteredTests.length)} of{' '}
                  <strong className="text-neutral-900 dark:text-neutral-100">
                    {filteredTests.length}
                  </strong>{' '}
                  mock tests
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={safePage <= 1}
                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                    className="rounded-md border border-neutral-200 bg-white px-3 py-1.5 font-medium text-neutral-700 hover:bg-neutral-50 disabled:cursor-not-allowed disabled:opacity-45 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-200 dark:hover:bg-neutral-700"
                  >
                    Previous
                  </button>
                  <span className="px-2 font-mono font-semibold text-neutral-800 dark:text-neutral-200">
                    Page {safePage} of {totalPages}
                  </span>
                  <button
                    type="button"
                    disabled={safePage >= totalPages}
                    onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                    className="rounded-md border border-neutral-200 bg-white px-3 py-1.5 font-medium text-neutral-700 hover:bg-neutral-50 disabled:cursor-not-allowed disabled:opacity-45 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-200 dark:hover:bg-neutral-700"
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </StudentLayout>
  );
}
