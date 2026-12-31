import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  Award,
  BarChart3,
  BookOpen,
  CalendarDays,
  CheckCircle2,
  ClipboardCheck,
  History,
  Lock,
  Sparkles,
  Target,
  TrendingDown,
  TrendingUp,
  Trophy,
  XCircle
} from 'lucide-react';
import { StudentLayout } from '../../components/layout/StudentLayout';
import { Badge, statusToVariant } from '../../components/ui/Badge';
import { EmptyState } from '../../components/ui/EmptyState';
import { DEFAULT_PAGE_SIZE, Pagination } from '../../components/ui/Pagination';
import { CardSkeleton } from '../../components/ui/Skeleton';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import { api, ApiError } from '../../services/api';
import { TestAttempt } from '../../types';
import { formatDateTime } from '../../utils/format';

interface DashboardResponse {
  activeAttempts: TestAttempt[];
  lockedAttempts: TestAttempt[];
  attemptHistory: TestAttempt[];
  stats: {
    totalMockTests: number;
    availableMockTests: number;
    testsAttempted: number;
    totalAttempts: number;
    testsCompleted: number;
    averageScorePercent: number | null;
    bestScorePercent: number | null;
    lockedMockTests: number;
  };
  scoreProgression: Array<{
    attemptId: string;
    attemptCode: string;
    testTitle: string;
    subject: string;
    submittedAt: string;
    score: number;
    maxScore: number;
    percentage: number;
    accuracyPercent: number;
  }>;
  subjectPerformance: Array<{
    subject: string;
    total: number;
    attempted: number;
    correct: number;
    incorrect: number;
    score: number;
    maxScore: number;
    accuracyPercent: number;
    scorePercent: number;
  }>;
  studyProgress: {
    totalTimetables: number;
    totalTasks: number;
    completedTasks: number;
    percent: number;
    timetables: Array<{
      _id: string;
      title: string;
      examCategory: string;
      totalDays: number;
      totalTasks: number;
      completedTasks: number;
      percent: number;
    }>;
  };
}

function getGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

export function StudentDashboardPage() {
  const { user } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();

  const [data, setData] = useState<DashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [activityPage, setActivityPage] = useState(1);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get<DashboardResponse>('/api/student/dashboard');
      setData(res);
    } catch (err) {
      toast('error', 'Error', err instanceof ApiError ? err.message : 'Failed to load dashboard');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  const todayFormatted = useMemo(
    () =>
      new Date().toLocaleDateString(undefined, {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        year: 'numeric'
      }),
    []
  );

  const recentAttempts = data?.attemptHistory || [];
  const totalActivityPages = Math.max(1, Math.ceil(recentAttempts.length / DEFAULT_PAGE_SIZE));
  const safeActivityPage = Math.min(activityPage, totalActivityPages);
  const paginatedActivity = useMemo(() => {
    const start = (safeActivityPage - 1) * DEFAULT_PAGE_SIZE;
    return recentAttempts.slice(start, start + DEFAULT_PAGE_SIZE);
  }, [recentAttempts, safeActivityPage]);

  const progression = data?.scoreProgression || [];
  const trendDelta = useMemo(() => {
    if (progression.length < 2) return null;
    const latest = progression[progression.length - 1].percentage;
    const prev = progression[progression.length - 2].percentage;
    return Math.round((latest - prev + Number.EPSILON) * 100) / 100;
  }, [progression]);

  const motivationalMessage = useMemo(() => {
    if (!data || data.stats.testsCompleted === 0) {
      return 'Every top rank begins with your first timed mock test. Stay focused and consistent.';
    }
    if ((data.stats.averageScorePercent ?? 0) >= 60) {
      return 'Strong consistency! Keep sharpening your accuracy and reviewing weak areas.';
    }
    return 'Analyze your wrong questions after each attempt — steady daily improvement builds winning scores.';
  }, [data]);

  return (
    <StudentLayout title="Student Dashboard">
      {loading ? (
        <CardSkeleton count={6} />
      ) : !data ? (
        <EmptyState
          icon={<BarChart3 className="h-6 w-6" />}
          title="Unable to load dashboard"
          description="Please refresh the page to load your examination analytics."
          action={
            <button
              type="button"
              onClick={loadDashboard}
              className="rounded-md bg-brand-600 px-4 py-2 text-xs font-medium text-white hover:bg-brand-700"
            >
              Retry
            </button>
          }
        />
      ) : (
        <div className="space-y-6 min-w-0">
          {/* A. WELCOME SECTION */}
          <section className="relative overflow-hidden rounded-xl border border-neutral-200 bg-gradient-to-br from-white via-white to-brand-50/60 p-5 sm:p-6 dark:border-neutral-800 dark:from-neutral-900 dark:via-neutral-900 dark:to-brand-950/30">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="min-w-0 space-y-1.5">
                <div className="inline-flex items-center gap-1.5 rounded-full border border-brand-200 bg-brand-50 px-2.5 py-0.5 text-[11px] font-medium text-brand-700 dark:border-brand-800/60 dark:bg-brand-950/60 dark:text-brand-300">
                  <Sparkles className="h-3 w-3 shrink-0" />
                  <span>{todayFormatted}</span>
                </div>
                <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-neutral-900 dark:text-neutral-100 break-words">
                  {getGreeting()}, {user?.name}
                </h2>
                <p className="max-w-2xl text-xs sm:text-sm text-neutral-600 dark:text-neutral-400">
                  {motivationalMessage}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                <Link
                  to="/student/tests"
                  className="inline-flex items-center gap-2 rounded-lg bg-brand-600 px-4 py-2.5 text-xs font-semibold text-white shadow-sm hover:bg-brand-700 transition-colors"
                >
                  <BookOpen className="h-4 w-4 shrink-0" />
                  Explore Mock Tests
                  <ArrowRight className="h-3.5 w-3.5 shrink-0" />
                </Link>
                <Link
                  to="/student/history"
                  className="inline-flex items-center gap-2 rounded-lg border border-neutral-200 bg-white px-4 py-2.5 text-xs font-semibold text-neutral-700 hover:bg-neutral-50 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-200 dark:hover:bg-neutral-700 transition-colors"
                >
                  <History className="h-4 w-4 shrink-0" />
                  Attempt History
                </Link>
              </div>
            </div>
          </section>

          {/* Active / Violation-Locked Exam Alerts */}
          {data.activeAttempts.length > 0 && (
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
                  onClick={() => navigate(`/student/exam/${data.activeAttempts[0]._id}`)}
                  className="rounded-md bg-brand-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-brand-700 shrink-0"
                >
                  Resume Exam
                </button>
              </div>
            </div>
          )}

          {data.lockedAttempts.length > 0 && (
            <div className="rounded-lg border border-red-200 bg-red-50 p-4 dark:border-red-900/50 dark:bg-red-950/40">
              <div className="flex items-start gap-3">
                <Lock className="h-4 w-4 text-red-600 mt-0.5 shrink-0" />
                <div className="flex-1 text-xs">
                  <p className="font-semibold text-red-800 dark:text-red-300">
                    You have {data.lockedAttempts.length} violation-locked exam attempt(s)
                  </p>
                  <p className="mt-0.5 text-red-700 dark:text-red-400">
                    An administrator must review and unlock your attempt before you can resume.
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* B. PERFORMANCE OVERVIEW (6 STAT CARDS FROM REAL DB) */}
          <section aria-label="Performance Overview">
            <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-3 sm:gap-4">
              <StatCard
                label="Total Mock Tests"
                value={String(data.stats.totalMockTests)}
                subtext={`${data.stats.availableMockTests} available now`}
                icon={<BookOpen className="h-4 w-4 text-brand-500" />}
              />
              <StatCard
                label="Tests Attempted"
                value={String(data.stats.testsAttempted)}
                subtext={`${data.stats.totalAttempts} total attempts`}
                icon={<Target className="h-4 w-4 text-sky-500" />}
              />
              <StatCard
                label="Tests Completed"
                value={String(data.stats.testsCompleted)}
                subtext="Evaluated submissions"
                icon={<ClipboardCheck className="h-4 w-4 text-emerald-500" />}
              />
              <StatCard
                label="Average Score"
                value={
                  data.stats.averageScorePercent !== null
                    ? `${data.stats.averageScorePercent}%`
                    : '—'
                }
                subtext={progression.length > 0 ? `Across ${progression.length} tests` : 'No evaluated tests'}
                icon={<BarChart3 className="h-4 w-4 text-indigo-500" />}
              />
              <StatCard
                label="Best Score"
                value={
                  data.stats.bestScorePercent !== null ? `${data.stats.bestScorePercent}%` : '—'
                }
                subtext="Personal best"
                icon={<Trophy className="h-4 w-4 text-amber-500" />}
              />
              <StatCard
                label="Locked Mock Tests"
                value={String(data.stats.lockedMockTests)}
                subtext="Scored > 60%"
                icon={<Lock className="h-4 w-4 text-amber-600" />}
              />
            </div>
          </section>

          {/* C. PERFORMANCE ANALYTICS */}
          <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Score Progression Over Time */}
            <div className="lg:col-span-7 rounded-xl border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-neutral-900 min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                <div>
                  <h3 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
                    Score Progression Over Time
                  </h3>
                  <p className="text-xs text-neutral-500">
                    Percentage trend across your evaluated mock test attempts
                  </p>
                </div>
                {trendDelta !== null && (
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                      trendDelta >= 0
                        ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                        : 'bg-red-50 text-red-700 dark:bg-red-950/60 dark:text-red-300'
                    }`}
                  >
                    {trendDelta >= 0 ? (
                      <TrendingUp className="h-3.5 w-3.5" />
                    ) : (
                      <TrendingDown className="h-3.5 w-3.5" />
                    )}
                    {trendDelta >= 0 ? `+${trendDelta}%` : `${trendDelta}%`} vs previous
                  </span>
                )}
              </div>

              {progression.length === 0 ? (
                <EmptyState
                  icon={<TrendingUp className="h-5 w-5" />}
                  title="No score progression yet"
                  description="Complete at least one mock test with a released answer key to visualize your score trend."
                />
              ) : (
                <ScoreProgressionChart items={progression} />
              )}
            </div>

            {/* Subject-wise Performance */}
            <div className="lg:col-span-5 rounded-xl border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-neutral-900 min-w-0">
              <div className="mb-4">
                <h3 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
                  Subject-wise Performance
                </h3>
                <p className="text-xs text-neutral-500">
                  Accuracy and marks breakdown by examination section
                </p>
              </div>

              {data.subjectPerformance.length === 0 ? (
                <EmptyState
                  icon={<Award className="h-5 w-5" />}
                  title="No subject analytics yet"
                  description="Subject-wise accuracy will appear here once you complete an evaluated mock test."
                />
              ) : (
                <div className="space-y-3.5">
                  {data.subjectPerformance.map((sec) => (
                    <div key={sec.subject} className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-medium text-neutral-800 dark:text-neutral-200 truncate">
                          {sec.subject}
                        </span>
                        <span className="shrink-0 font-mono text-[11px] text-neutral-500">
                          {sec.correct}/{sec.attempted} acc ({sec.accuracyPercent}%)
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-neutral-100 dark:bg-neutral-800">
                        <div
                          className="h-full rounded-full bg-brand-600 transition-all"
                          style={{ width: `${Math.min(100, Math.max(0, sec.accuracyPercent))}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>

          {/* E. QUICK ACTIONS & F. STUDY PROGRESS */}
          <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Quick Actions */}
            <div className="lg:col-span-7 rounded-xl border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-neutral-900 min-w-0">
              <h3 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100 mb-3">
                Quick Actions
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <QuickActionCard
                  to="/student/tests"
                  title="Explore Mock Tests"
                  subtitle={`${data.stats.availableMockTests} tests ready to attempt`}
                  icon={<BookOpen className="h-4 w-4 text-brand-600" />}
                />
                <QuickActionCard
                  to="/student/study-planner"
                  title="Continue Study Planner"
                  subtitle={
                    data.studyProgress.totalTasks > 0
                      ? `${data.studyProgress.completedTasks}/${data.studyProgress.totalTasks} tasks done`
                      : 'View published study schedules'
                  }
                  icon={<CalendarDays className="h-4 w-4 text-sky-600" />}
                />
                <QuickActionCard
                  to="/student/wrong-questions"
                  title="Review Wrong Questions"
                  subtitle="Inspect mistakes day-wise"
                  icon={<XCircle className="h-4 w-4 text-red-500" />}
                />
                <QuickActionCard
                  to="/student/history"
                  title="View Attempt History"
                  subtitle={`${data.stats.totalAttempts} recorded attempt(s)`}
                  icon={<History className="h-4 w-4 text-emerald-600" />}
                />
              </div>
            </div>

            {/* Study Progress */}
            <div className="lg:col-span-5 rounded-xl border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-neutral-900 min-w-0">
              <div className="flex items-center justify-between gap-2 mb-3">
                <div>
                  <h3 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
                    Study Progress
                  </h3>
                  <p className="text-xs text-neutral-500">
                    Completion across published study timetables
                  </p>
                </div>
                {data.studyProgress.totalTasks > 0 && (
                  <span className="font-mono text-sm font-bold text-brand-600">
                    {data.studyProgress.percent}%
                  </span>
                )}
              </div>

              {data.studyProgress.totalTasks === 0 ? (
                <EmptyState
                  icon={<CheckCircle2 className="h-5 w-5" />}
                  title="No study timetable assigned"
                  description="Published study plans will track your daily task completion here."
                />
              ) : (
                <div className="space-y-4">
                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-neutral-100 dark:bg-neutral-800">
                    <div
                      className="h-full rounded-full bg-emerald-500 transition-all"
                      style={{ width: `${data.studyProgress.percent}%` }}
                    />
                  </div>
                  <div className="space-y-2.5">
                    {data.studyProgress.timetables.map((tt) => (
                      <Link
                        key={tt._id}
                        to="/student/study-planner"
                        className="block rounded-lg border border-neutral-100 bg-neutral-50/70 p-3 hover:border-brand-300 dark:border-neutral-800 dark:bg-neutral-950/60 dark:hover:border-brand-700 transition-colors"
                      >
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-medium text-neutral-900 dark:text-neutral-100 truncate">
                            {tt.title}
                          </span>
                          <span className="shrink-0 font-mono text-[11px] text-neutral-500">
                            {tt.completedTasks}/{tt.totalTasks} tasks ({tt.percent}%)
                          </span>
                        </div>
                      </Link>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </section>

          {/* D. RECENT ACTIVITY */}
          <section className="rounded-xl border border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-900 overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-200 px-5 py-4 dark:border-neutral-800">
              <div>
                <h3 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
                  Recent Activity
                </h3>
                <p className="text-xs text-neutral-500">
                  Your latest mock test attempts, scores, and scorecard links
                </p>
              </div>
              <Link
                to="/student/history"
                className="text-xs font-medium text-brand-600 hover:underline"
              >
                Full History →
              </Link>
            </div>

            {recentAttempts.length === 0 ? (
              <div className="p-6">
                <EmptyState
                  icon={<History className="h-5 w-5" />}
                  title="No recent activity"
                  description="Start your first mock test to see your attempt history and scorecards here."
                  action={
                    <Link
                      to="/student/tests"
                      className="rounded-md bg-brand-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-brand-700"
                    >
                      Browse Mock Tests
                    </Link>
                  }
                />
              </div>
            ) : (
              <>
                {/* Mobile Card List */}
                <div className="divide-y divide-neutral-100 md:hidden dark:divide-neutral-800">
                  {paginatedActivity.map((a) => {
                    const test = typeof a.testId === 'object' ? a.testId : null;
                    const score = a.result?.hasAnswerKey
                      ? `${a.result.totalScore}/${a.result.maxScore}`
                      : '—';
                    return (
                      <div key={a._id} className="p-4 space-y-2.5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold text-neutral-900 dark:text-neutral-100">
                              {test?.title || 'Mock Test'}
                            </p>
                            <p className="text-[11px] text-neutral-500">
                              {formatDateTime(a.submittedAt || a.startedAt)} ·{' '}
                              <span className="font-mono">{score}</span>
                            </p>
                          </div>
                          <Badge variant={statusToVariant(a.status)}>
                            {a.status.replace('_', ' ')}
                          </Badge>
                        </div>
                        {a.status === 'completed' ? (
                          <Link
                            to={`/student/results/${a._id}`}
                            className="inline-flex items-center gap-1 rounded border border-neutral-200 px-3 py-1.5 text-xs font-medium hover:bg-neutral-50 dark:border-neutral-700 dark:hover:bg-neutral-800"
                          >
                            View Scorecard
                          </Link>
                        ) : (
                          <Link
                            to={`/student/exam/${a._id}`}
                            className="inline-flex items-center gap-1 rounded bg-brand-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-brand-700"
                          >
                            {a.status === 'locked' ? 'View Status' : 'Resume'}
                          </Link>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Desktop Table */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-neutral-200 bg-neutral-50 text-neutral-500 dark:border-neutral-800 dark:bg-neutral-950">
                      <tr>
                        <th className="px-4 py-3 font-medium">Mock Test</th>
                        <th className="px-4 py-3 font-medium">Attempt</th>
                        <th className="px-4 py-3 font-medium">Date</th>
                        <th className="px-4 py-3 font-medium">Score</th>
                        <th className="px-4 py-3 font-medium">Status</th>
                        <th className="px-4 py-3 font-medium text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                      {paginatedActivity.map((a) => {
                        const test = typeof a.testId === 'object' ? a.testId : null;
                        const pct =
                          a.result?.hasAnswerKey && a.result.maxScore > 0
                            ? Math.round((a.result.totalScore / a.result.maxScore) * 1000) / 10
                            : null;
                        return (
                          <tr key={a._id} className="hover:bg-neutral-50/60 dark:hover:bg-neutral-800/40">
                            <td className="px-4 py-3">
                              <p className="font-medium text-neutral-900 dark:text-neutral-100">
                                {test?.title || 'Mock Test'}
                              </p>
                              <p className="text-[11px] text-neutral-500">{test?.subject}</p>
                            </td>
                            <td className="px-4 py-3 font-mono text-[11px]">#{a.attemptNumber}</td>
                            <td className="px-4 py-3 text-neutral-500">
                              {formatDateTime(a.submittedAt || a.startedAt)}
                            </td>
                            <td className="px-4 py-3 font-mono">
                              {a.result?.hasAnswerKey ? (
                                <span>
                                  {a.result.totalScore}/{a.result.maxScore}{' '}
                                  {pct !== null && (
                                    <span className="text-neutral-500">({pct}%)</span>
                                  )}
                                </span>
                              ) : (
                                '—'
                              )}
                            </td>
                            <td className="px-4 py-3">
                              <Badge variant={statusToVariant(a.status)}>
                                {a.status.replace('_', ' ')}
                              </Badge>
                            </td>
                            <td className="px-4 py-3 text-right">
                              {a.status === 'completed' ? (
                                <Link
                                  to={`/student/results/${a._id}`}
                                  className="rounded border border-neutral-200 px-2.5 py-1 text-[11px] font-medium hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800"
                                >
                                  View Scorecard
                                </Link>
                              ) : (
                                <Link
                                  to={`/student/exam/${a._id}`}
                                  className="rounded bg-brand-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-brand-700"
                                >
                                  {a.status === 'locked' ? 'View Status' : 'Resume'}
                                </Link>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <Pagination
                  page={safeActivityPage}
                  limit={DEFAULT_PAGE_SIZE}
                  total={recentAttempts.length}
                  onPageChange={setActivityPage}
                  itemLabel="attempts"
                />
              </>
            )}
          </section>
        </div>
      )}
    </StudentLayout>
  );
}

function StatCard({
  label,
  value,
  subtext,
  icon
}: {
  label: string;
  value: string;
  subtext: string;
  icon: React.ReactNode;
}) {
  return (
    <div className="rounded-xl border border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-neutral-900 min-w-0">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-medium text-neutral-500 dark:text-neutral-400 truncate">
          {label}
        </span>
        <span className="shrink-0 rounded-md bg-neutral-100 p-1.5 dark:bg-neutral-800">{icon}</span>
      </div>
      <p className="mt-2 text-xl sm:text-2xl font-bold tracking-tight text-neutral-900 dark:text-neutral-100 tabular-nums">
        {value}
      </p>
      <p className="mt-0.5 truncate text-[11px] text-neutral-500 dark:text-neutral-400">{subtext}</p>
    </div>
  );
}

function QuickActionCard({
  to,
  title,
  subtitle,
  icon
}: {
  to: string;
  title: string;
  subtitle: string;
  icon: React.ReactNode;
}) {
  return (
    <Link
      to={to}
      className="flex items-center justify-between gap-3 rounded-lg border border-neutral-200 bg-neutral-50/70 p-3.5 hover:border-brand-400 hover:bg-white dark:border-neutral-800 dark:bg-neutral-950/60 dark:hover:border-brand-600 dark:hover:bg-neutral-900 transition-colors min-w-0"
    >
      <div className="flex items-center gap-3 min-w-0">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-900">
          {icon}
        </div>
        <div className="min-w-0">
          <p className="truncate text-xs font-semibold text-neutral-900 dark:text-neutral-100">
            {title}
          </p>
          <p className="truncate text-[11px] text-neutral-500">{subtitle}</p>
        </div>
      </div>
      <ArrowRight className="h-4 w-4 shrink-0 text-neutral-400" />
    </Link>
  );
}

function ScoreProgressionChart({
  items
}: {
  items: DashboardResponse['scoreProgression'];
}) {
  const recent = items.slice(-10);
  const w = 520;
  const h = 160;
  const padX = 28;
  const padY = 18;
  const innerW = w - padX * 2;
  const innerH = h - padY * 2;

  const points = recent.map((item, idx) => {
    const x = recent.length === 1 ? w / 2 : padX + (idx / (recent.length - 1)) * innerW;
    const clampedPct = Math.max(0, Math.min(100, item.percentage));
    const y = padY + innerH - (clampedPct / 100) * innerH;
    return { x, y, item };
  });

  const polyline = points.map((p) => `${p.x},${p.y}`).join(' ');

  return (
    <div className="space-y-3">
      <div className="w-full overflow-hidden">
        <svg
          viewBox={`0 0 ${w} ${h}`}
          className="w-full h-40 overflow-visible"
          role="img"
          aria-label="Score progression chart"
        >
          {[0, 25, 50, 60, 75, 100].map((tick) => {
            const y = padY + innerH - (tick / 100) * innerH;
            return (
              <g key={tick}>
                <line
                  x1={padX}
                  x2={w - padX}
                  y1={y}
                  y2={y}
                  stroke="currentColor"
                  strokeDasharray={tick === 60 ? '4 4' : undefined}
                  className={
                    tick === 60
                      ? 'text-amber-500/60'
                      : 'text-neutral-200 dark:text-neutral-800'
                  }
                  strokeWidth={1}
                />
                <text
                  x={padX - 6}
                  y={y + 3}
                  textAnchor="end"
                  className="fill-neutral-400 text-[9px] font-mono"
                >
                  {tick}%
                </text>
              </g>
            );
          })}
          {points.length > 1 && (
            <polyline
              fill="none"
              stroke="#ea580c"
              strokeWidth={2.5}
              strokeLinecap="round"
              strokeLinejoin="round"
              points={polyline}
            />
          )}
          {points.map((p) => (
            <g key={p.item.attemptId}>
              <circle
                cx={p.x}
                cy={p.y}
                r={4.5}
                className="fill-brand-600 stroke-white dark:stroke-neutral-900"
                strokeWidth={2}
              />
              <title>{`${p.item.testTitle}: ${p.item.percentage}% (${p.item.score}/${p.item.maxScore})`}</title>
            </g>
          ))}
        </svg>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-neutral-500">
        <span>Showing last {recent.length} evaluated attempt(s)</span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-0.5 w-4 border-t border-dashed border-amber-500" />
          60% Lock Threshold
        </span>
      </div>
    </div>
  );
}
