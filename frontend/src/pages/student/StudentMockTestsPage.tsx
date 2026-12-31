import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  BookOpen,
  Calendar,
  Clock,
  FileText,
  Lock,
  Play,
  Search
} from 'lucide-react';
import { StudentLayout } from '../../components/layout/StudentLayout';
import { Badge, statusToVariant } from '../../components/ui/Badge';
import { EmptyState } from '../../components/ui/EmptyState';
import { DEFAULT_PAGE_SIZE, Pagination } from '../../components/ui/Pagination';
import { CardSkeleton } from '../../components/ui/Skeleton';
import { useToast } from '../../contexts/ToastContext';
import { api, ApiError } from '../../services/api';
import { MockTest, TestAttempt } from '../../types';
import { formatCountdown, formatDateTime } from '../../utils/format';

export function StudentMockTestsPage() {
  const { toast } = useToast();
  const navigate = useNavigate();

  const [tests, setTests] = useState<MockTest[]>([]);
  const [attempts, setAttempts] = useState<TestAttempt[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [subjectFilter, setSubjectFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [currentPage, setCurrentPage] = useState(1);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [testList, attemptList] = await Promise.all([
        api.get<MockTest[]>('/api/student/tests'),
        api.get<TestAttempt[]>('/api/student/attempts')
      ]);
      setTests(testList);
      setAttempts(attemptList);
    } catch (err) {
      toast('error', 'Error', err instanceof ApiError ? err.message : 'Failed to load mock tests');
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
      const isPerfLocked = Boolean(t.performanceLock?.locked);
      const exhausted = !isPerfLocked && (t.attemptsUsed ?? 0) >= (t.maxAttempts || 1) && !t.activeAttempt;
      if (statusFilter === 'available' && (!t.isAvailableNow || isPerfLocked || exhausted)) return false;
      if (statusFilter === 'locked' && !isPerfLocked && t.activeAttempt?.status !== 'locked') return false;
      if (statusFilter === 'in_progress' && t.activeAttempt?.status !== 'in_progress') return false;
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
  }, [tests, subjectFilter, statusFilter, search]);

  useEffect(() => {
    setCurrentPage(1);
  }, [search, subjectFilter, statusFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredTests.length / DEFAULT_PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedTests = useMemo(() => {
    const start = (safePage - 1) * DEFAULT_PAGE_SIZE;
    return filteredTests.slice(start, start + DEFAULT_PAGE_SIZE);
  }, [filteredTests, safePage]);

  const activeAttempts = attempts.filter((a) => a.status === 'in_progress');
  const lockedCount = tests.filter((t) => t.performanceLock?.locked).length;
  const availableCount = tests.filter((t) => t.isAvailableNow && !t.performanceLock?.locked).length;

  const handleStartOrResume = (test: MockTest) => {
    navigate(`/student/tests/${test._id}/instructions`);
  };

  return (
    <StudentLayout title="Mock Tests">
      <div className="space-y-6 min-w-0">
        {/* Examination Directory Header */}
        <div className="rounded-lg border border-neutral-200 bg-white p-4 sm:p-5 dark:border-neutral-800 dark:bg-neutral-900">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-semibold text-neutral-900 dark:text-neutral-100">
                Examination Directory
              </h2>
              <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
                Browse all published mock tests, review attempt limits, check lock status, and launch your exam.
              </p>
            </div>
            <div className="grid grid-cols-3 gap-2 sm:flex sm:items-center sm:gap-3 text-xs shrink-0">
              <div className="rounded-md border border-neutral-200 px-3 py-2 text-center sm:text-left dark:border-neutral-800">
                <span className="block text-[11px] text-neutral-500">Total Tests</span>
                <span className="text-base font-semibold tabular-nums">{tests.length}</span>
              </div>
              <div className="rounded-md border border-neutral-200 px-3 py-2 text-center sm:text-left dark:border-neutral-800">
                <span className="block text-[11px] text-neutral-500">Available</span>
                <span className="text-base font-semibold text-emerald-600 tabular-nums">{availableCount}</span>
              </div>
              <div className="rounded-md border border-neutral-200 px-3 py-2 text-center sm:text-left dark:border-neutral-800">
                <span className="block text-[11px] text-neutral-500">Locked</span>
                <span className="text-base font-semibold text-amber-600 tabular-nums">{lockedCount}</span>
              </div>
            </div>
          </div>
        </div>

        {/* Active Exam Resume Banner */}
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
                type="button"
                onClick={() => navigate(`/student/exam/${activeAttempts[0]._id}`)}
                className="rounded-md bg-brand-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-brand-700 shrink-0"
              >
                Resume Exam
              </button>
            </div>
          </div>
        )}

        {/* Search & Filters */}
        <div className="flex flex-col sm:flex-row flex-wrap gap-2.5">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-neutral-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search mock tests by title or subject..."
              className="w-full rounded-md border border-neutral-200 bg-white py-2 pl-9 pr-3 text-sm dark:border-neutral-800 dark:bg-neutral-900"
            />
          </div>
          <select
            value={subjectFilter}
            onChange={(e) => setSubjectFilter(e.target.value)}
            aria-label="Filter by subject"
            className="rounded-md border border-neutral-200 bg-white px-3 py-2 text-sm dark:border-neutral-800 dark:bg-neutral-900"
          >
            <option value="all">All Subjects</option>
            {subjects.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filter by status"
            className="rounded-md border border-neutral-200 bg-white px-3 py-2 text-sm dark:border-neutral-800 dark:bg-neutral-900"
          >
            <option value="all">All Status</option>
            <option value="available">Available</option>
            <option value="in_progress">In Progress</option>
            <option value="locked">Locked</option>
          </select>
        </div>

        {/* Tests Grid */}
        {loading ? (
          <CardSkeleton count={6} />
        ) : filteredTests.length === 0 ? (
          <EmptyState
            icon={<BookOpen className="h-5 w-5" />}
            title="No mock tests match your filters"
            description="Try clearing your search or check back when an administrator publishes new mock tests."
          />
        ) : (
          <>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
              {paginatedTests.map((test) => {
                const maxAttempts = test.maxAttempts || 1;
                const attemptsUsed = test.attemptsUsed ?? 0;
                const perfLock = test.performanceLock;
                const isPerfLocked = Boolean(perfLock?.locked);
                const attemptsRemaining = isPerfLocked
                  ? 0
                  : test.attemptsRemaining ?? Math.max(0, maxAttempts - attemptsUsed);
                const exhausted = !isPerfLocked && attemptsUsed >= maxAttempts && !test.activeAttempt;
                const isLocked = test.activeAttempt?.status === 'locked';
                const isInProgress = test.activeAttempt?.status === 'in_progress';

                return (
                  <div
                    key={test._id}
                    className="flex flex-col justify-between rounded-lg border border-neutral-200 bg-white p-5 shadow-2xs dark:border-neutral-800 dark:bg-neutral-900 min-w-0"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="max-w-full truncate rounded bg-neutral-100 px-2 py-0.5 text-[11px] font-medium text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300">
                          {test.subject}
                        </span>
                        {isPerfLocked ? (
                          <Badge variant="amber">LOCKED — SCORE ABOVE 60%</Badge>
                        ) : isLocked ? (
                          <Badge variant="red">Violation Locked</Badge>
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

                      <h3 className="mt-3 line-clamp-2 text-sm font-semibold text-neutral-900 dark:text-neutral-100 break-words">
                        {test.title}
                      </h3>
                      {test.description && (
                        <p className="mt-1 line-clamp-2 text-xs text-neutral-500 dark:text-neutral-400 break-words">
                          {test.description}
                        </p>
                      )}

                      <div className="mt-4 grid grid-cols-2 gap-2 border-t border-neutral-100 pt-3 text-xs text-neutral-600 dark:border-neutral-800 dark:text-neutral-400">
                        <span className="flex items-center gap-1.5 min-w-0">
                          <FileText className="h-3.5 w-3.5 shrink-0 text-neutral-400" />
                          <span className="truncate">{test.pdf.pageCount} pages</span>
                        </span>
                        <span className="flex items-center gap-1.5 min-w-0">
                          <Clock className="h-3.5 w-3.5 shrink-0 text-neutral-400" />
                          <span className="truncate">{test.durationMinutes} min</span>
                        </span>
                        <span className="col-span-2 flex items-center gap-1.5 text-[11px] min-w-0">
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
                      {isPerfLocked && perfLock ? (
                        <div className="space-y-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-800/80 dark:bg-amber-950/40 dark:text-amber-200">
                          <div className="flex items-center gap-1.5 font-bold uppercase tracking-wide text-[11px]">
                            <Lock className="h-3.5 w-3.5 shrink-0" />
                            MOCK TEST LOCKED
                          </div>
                          <p className="text-[11px] leading-relaxed text-amber-800 dark:text-amber-300">
                            You have scored more than 60% in this mock test. According to the examination policy, this mock test is now locked and cannot be attempted again.
                          </p>
                          <div className="grid grid-cols-2 gap-1.5 border-t border-amber-200/80 pt-2 text-[11px] dark:border-amber-800/60">
                            <span>
                              Score: <strong className="font-mono">{perfLock.bestScore}/{perfLock.maxScore}</strong>
                            </span>
                            <span>
                              Percentage: <strong className="font-mono">{perfLock.percentage}%</strong>
                            </span>
                            <span>
                              Attempts Used: <strong className="font-mono">{perfLock.attemptsUsed}</strong>
                            </span>
                            <span className="truncate">
                              Reason: <strong>Score &gt; 60%</strong>
                            </span>
                          </div>
                          <button
                            type="button"
                            disabled
                            className="w-full cursor-not-allowed rounded-md bg-amber-200/60 py-2 text-[11px] font-semibold text-amber-900 opacity-75 dark:bg-amber-900/40 dark:text-amber-200"
                          >
                            Attempt Disabled
                          </button>
                        </div>
                      ) : isLocked ? (
                        <button
                          type="button"
                          onClick={() => navigate(`/student/exam/${test.activeAttempt!._id}`)}
                          className="w-full rounded-md border border-red-200 bg-red-50 py-2.5 text-xs font-medium text-red-700 hover:bg-red-100 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300"
                        >
                          <Lock className="inline h-3.5 w-3.5 mr-1.5" />
                          View Lock Status
                        </button>
                      ) : isInProgress ? (
                        <button
                          type="button"
                          onClick={() => handleStartOrResume(test)}
                          className="w-full rounded-md bg-brand-600 py-2.5 px-3 text-xs font-medium text-white hover:bg-brand-700"
                        >
                          Continue ({formatCountdown(test.activeAttempt!.remainingSeconds)} left)
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={!test.isAvailableNow || exhausted}
                          onClick={() => handleStartOrResume(test)}
                          className="w-full rounded-md bg-neutral-900 py-2.5 px-3 text-xs font-medium text-white hover:bg-neutral-800 disabled:cursor-not-allowed disabled:opacity-45 dark:bg-brand-600 dark:hover:bg-brand-700"
                        >
                          <Play className="inline h-3.5 w-3.5 mr-1.5" />
                          {exhausted
                            ? 'Maximum Attempts Reached'
                            : test.isUpcoming
                            ? 'Not Yet Open'
                            : attemptsUsed > 0 && attemptsRemaining > 0
                            ? `Reattempt (${attemptsRemaining} Left)`
                            : 'Start Mock Test'}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            <Pagination
              page={safePage}
              limit={DEFAULT_PAGE_SIZE}
              total={filteredTests.length}
              onPageChange={setCurrentPage}
              itemLabel="mock tests"
              className="rounded-lg border border-neutral-200 dark:border-neutral-800"
            />
          </>
        )}
      </div>
    </StudentLayout>
  );
}
