import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  FileText,
  Flame,
  Play,
  X
} from 'lucide-react';
import { PdfViewerModal } from '../../components/ui/PdfViewerModal';
import { StudentLayout } from '../../components/layout/StudentLayout';
import { Badge } from '../../components/ui/Badge';
import { EmptyState } from '../../components/ui/EmptyState';
import { CardSkeleton } from '../../components/ui/Skeleton';
import { useToast } from '../../contexts/ToastContext';
import { api, ApiError } from '../../services/api';
import { StudentTimetableSummary, StudyTimetable } from '../../types';
import { formatDate } from '../../utils/format';

interface TimetableDetailResponse {
  timetable: StudyTimetable;
  progress: {
    completedTaskIds: string[];
    totalTasks: number;
    completionPercent: number;
  };
  currentDayNumber: number;
  isUpcoming: boolean;
  isExpired: boolean;
}

export function StudentStudyPlannerPage() {
  const { toast } = useToast();

  const [timetables, setTimetables] = useState<StudentTimetableSummary[]>([]);
  const [loadingList, setLoadingList] = useState(true);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<TimetableDetailResponse | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [activeDay, setActiveDay] = useState<number>(1);
  const [togglingTaskId, setTogglingTaskId] = useState<string | null>(null);
  const [pdfOpen, setPdfOpen] = useState(false);

  const loadList = useCallback(async () => {
    setLoadingList(true);
    try {
      const list = await api.get<StudentTimetableSummary[]>('/api/student/timetables');
      setTimetables(list);
    } catch (err) {
      toast('error', 'Failed to load study plans', err instanceof ApiError ? err.message : 'Error');
    } finally {
      setLoadingList(false);
    }
  }, [toast]);

  const loadDetail = useCallback(
    async (id: string, jumpToCurrent = true) => {
      setLoadingDetail(true);
      try {
        const res = await api.get<TimetableDetailResponse>(`/api/student/timetables/${id}`);
        setDetail(res);
        if (jumpToCurrent) {
          setActiveDay(res.currentDayNumber || 1);
        }
      } catch (err) {
        toast('error', 'Failed to load timetable', err instanceof ApiError ? err.message : 'Error');
      } finally {
        setLoadingDetail(false);
      }
    },
    [toast]
  );

  useEffect(() => {
    loadList();
  }, [loadList]);

  const handleOpenPlan = (id: string) => {
    setSelectedId(id);
    loadDetail(id, true);
  };

  const handleBackToList = () => {
    setSelectedId(null);
    setDetail(null);
    loadList();
  };

  const handleToggleTask = async (taskId: string, dayNumber: number, currentlyCompleted: boolean) => {
    if (!selectedId || !detail) return;
    setTogglingTaskId(taskId);
    try {
      const updatedProgress = await api.post<TimetableDetailResponse['progress']>(
        `/api/student/timetables/${selectedId}/progress`,
        {
          taskId,
          dayNumber,
          completed: !currentlyCompleted
        }
      );
      setDetail((prev) => (prev ? { ...prev, progress: updatedProgress } : prev));
    } catch (err) {
      toast('error', 'Failed to update progress', err instanceof ApiError ? err.message : 'Error');
    } finally {
      setTogglingTaskId(null);
    }
  };

  const completedSet = useMemo(
    () => new Set(detail?.progress.completedTaskIds || []),
    [detail?.progress.completedTaskIds]
  );

  const todaySchedule = useMemo(() => {
    if (!detail) return null;
    return (
      detail.timetable.dailySchedules.find((d) => d.dayNumber === detail.currentDayNumber) || null
    );
  }, [detail]);

  const activeDaySchedule = useMemo(() => {
    if (!detail) return null;
    return detail.timetable.dailySchedules.find((d) => d.dayNumber === activeDay) || null;
  }, [detail, activeDay]);

  if (loadingList && !selectedId) {
    return (
      <StudentLayout title="Study Planner">
        <CardSkeleton count={3} />
      </StudentLayout>
    );
  }

  // STEP 1: Select Examination Timetable
  if (!selectedId) {
    return (
      <StudentLayout title="Study Planner">
        <div className="space-y-6">
          <div>
            <h2 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
              Select Examination Study Plan
            </h2>
            <p className="text-xs text-neutral-500">
              Choose a published exam study timetable to view your daily targets and track your progress.
            </p>
          </div>

          {timetables.length === 0 ? (
            <EmptyState
              icon={<CalendarDays className="h-6 w-6" />}
              title="No published study plans yet"
              description="Study timetables published by your administrator will appear here."
            />
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {timetables.map((t) => (
                <div
                  key={t._id}
                  className="flex flex-col justify-between rounded-xl border border-neutral-200 bg-white p-5 transition-colors hover:border-brand-500 dark:border-neutral-800 dark:bg-neutral-900 dark:hover:border-brand-500"
                >
                  <div className="space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Badge variant="amber">{t.examCategory}</Badge>
                      {t.isExpired ? (
                        <Badge variant="neutral">Completed Window</Badge>
                      ) : t.isUpcoming ? (
                        <Badge variant="blue">Upcoming</Badge>
                      ) : (
                        <Badge variant="green">Day {t.currentDayNumber} Active</Badge>
                      )}
                    </div>

                    <h3 className="text-sm font-bold text-neutral-900 dark:text-neutral-100">
                      {t.title}
                    </h3>

                    {t.description && (
                      <p className="text-xs text-neutral-500 line-clamp-2">{t.description}</p>
                    )}

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-neutral-500">
                      <span>{t.totalDays}-Day Study Plan</span>
                      <span>
                        {formatDate(t.startDate)} – {formatDate(t.endDate)}
                      </span>
                    </div>

                    {/* Progress bar */}
                    <div className="pt-1 space-y-1">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-neutral-500">
                          {t.completedTasksCount} / {t.totalTasks} tasks
                        </span>
                        <span className="font-mono font-semibold text-brand-600">
                          {t.completionPercent}%
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-neutral-100 dark:bg-neutral-800">
                        <div
                          className="h-full rounded-full bg-brand-600 transition-all"
                          style={{ width: `${t.completionPercent}%` }}
                        />
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleOpenPlan(t._id)}
                    className="mt-4 inline-flex w-full items-center justify-center gap-1.5 rounded-md bg-brand-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-brand-700"
                  >
                    <BookOpen className="h-3.5 w-3.5" />
                    View Plan
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </StudentLayout>
    );
  }

  if (loadingDetail || !detail) {
    return (
      <StudentLayout title="Study Planner">
        <CardSkeleton count={3} />
      </StudentLayout>
    );
  }

  const { timetable, progress, currentDayNumber, isExpired, isUpcoming } = detail;
  const todayTasks = todaySchedule?.tasks || [];
  const todayCompleted = todayTasks.filter((t) => completedSet.has(t._id)).length;
  const todayRemaining = Math.max(0, todayTasks.length - todayCompleted);
  const todayTotalMinutes = todayTasks.reduce((sum, t) => sum + (t.estimatedMinutes || 0), 0);

  const activeTasks = activeDaySchedule?.tasks || [];
  const activeDayCompleted = activeTasks.filter((t) => completedSet.has(t._id)).length;
  const activeDayPercent =
    activeTasks.length > 0 ? Math.round((activeDayCompleted / activeTasks.length) * 100) : 0;

  return (
    <StudentLayout title={`Study Planner — ${timetable.examCategory}`}>
      <div className="space-y-6">
        {/* Top Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={handleBackToList}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-neutral-600 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-neutral-100"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            All Study Plans
          </button>

          <div className="flex flex-wrap items-center gap-2">
            {timetable.hasPdf && (
              <button
                type="button"
                onClick={() => setPdfOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-md border border-neutral-300 bg-white px-3 py-1.5 text-xs font-medium text-neutral-700 hover:bg-neutral-50 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-200"
              >
                <FileText className="h-3.5 w-3.5 text-brand-600" />
                View Full PDF Plan
              </button>
            )}
            <button
              type="button"
              onClick={() => setActiveDay(currentDayNumber)}
              className="inline-flex items-center gap-1.5 rounded-md bg-brand-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-brand-700"
            >
              <Play className="h-3.5 w-3.5" />
              Continue Learning (Day {currentDayNumber})
            </button>
          </div>
        </div>

        {/* STEP 2: Timetable Details Header */}
        <div className="rounded-xl border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-neutral-900">
          <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="amber">{timetable.examCategory}</Badge>
                {isExpired && <Badge variant="neutral">Expired Plan (Read &amp; Track)</Badge>}
                {isUpcoming && <Badge variant="blue">Starts {formatDate(timetable.startDate)}</Badge>}
              </div>
              <h2 className="text-lg font-bold text-neutral-900 dark:text-neutral-100">
                {timetable.title}
              </h2>
              <p className="text-xs text-neutral-500">
                {formatDate(timetable.startDate)} – {formatDate(timetable.endDate)} ·{' '}
                {timetable.totalDays} Days
              </p>
            </div>

            <div className="w-full md:w-64 space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-neutral-500">Overall Completion</span>
                <span className="font-mono font-bold text-brand-600">
                  {progress.completionPercent}%
                </span>
              </div>
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-neutral-100 dark:bg-neutral-800">
                <div
                  className="h-full rounded-full bg-brand-600 transition-all"
                  style={{ width: `${progress.completionPercent}%` }}
                />
              </div>
              <p className="text-[11px] text-neutral-500">
                {progress.completedTaskIds.length} of {progress.totalTasks} tasks completed
              </p>
            </div>
          </div>
        </div>

        {/* TODAY'S STUDY TARGET */}
        <div className="rounded-xl border-2 border-brand-500/80 bg-brand-50/40 p-5 dark:border-brand-600/70 dark:bg-brand-950/20">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-brand-600 text-white">
                <Flame className="h-5 w-5" />
              </div>
              <div>
                <span className="text-[11px] font-bold uppercase tracking-wider text-brand-700 dark:text-brand-400">
                  TODAY&apos;S STUDY TARGET
                </span>
                <h3 className="text-sm font-bold text-neutral-900 dark:text-neutral-100">
                  Day {currentDayNumber}
                  {todaySchedule?.date ? ` — ${formatDate(todaySchedule.date)}` : ''}
                </h3>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 text-xs">
              <span className="inline-flex items-center gap-1 rounded-md bg-white px-2.5 py-1 font-medium text-neutral-700 shadow-xs dark:bg-neutral-900 dark:text-neutral-200">
                <Clock className="h-3.5 w-3.5 text-brand-600" />
                {todayTotalMinutes} min total
              </span>
              <span className="inline-flex items-center gap-1 rounded-md bg-emerald-100 px-2.5 py-1 font-medium text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                <CheckCircle2 className="h-3.5 w-3.5" />
                {todayCompleted} completed
              </span>
              <span className="rounded-md bg-neutral-200 px-2.5 py-1 font-medium text-neutral-800 dark:bg-neutral-800 dark:text-neutral-200">
                {todayRemaining} remaining
              </span>
            </div>
          </div>

          {todayTasks.length === 0 ? (
            <p className="text-xs text-neutral-600 dark:text-neutral-400">
              No manual tasks scheduled for Day {currentDayNumber}.
              {timetable.hasPdf ? ' Open the Full PDF Plan above to review today’s syllabus.' : ''}
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {todayTasks.map((task) => {
                const done = completedSet.has(task._id);
                return (
                  <label
                    key={task._id}
                    className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition-colors ${
                      done
                        ? 'border-emerald-300 bg-emerald-50/70 dark:border-emerald-800 dark:bg-emerald-950/30'
                        : 'border-neutral-200 bg-white hover:border-brand-400 dark:border-neutral-800 dark:bg-neutral-900'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={done}
                      disabled={togglingTaskId === task._id}
                      onChange={() => handleToggleTask(task._id, currentDayNumber, done)}
                      className="mt-1 h-4 w-4 rounded accent-brand-600"
                    />
                    <div className="min-w-0 flex-1 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-brand-700 dark:text-brand-400">
                          {task.subject}
                        </span>
                        <span className="font-mono text-[11px] text-neutral-500">
                          {task.estimatedMinutes} min
                        </span>
                      </div>
                      <p
                        className={`mt-0.5 font-medium ${
                          done
                            ? 'line-through text-neutral-500'
                            : 'text-neutral-900 dark:text-neutral-100'
                        }`}
                      >
                        {task.topic}
                      </p>
                    </div>
                  </label>
                );
              })}
            </div>
          )}
        </div>

        {/* STEP 3: Daily Study Plan Browser */}
        <div className="rounded-xl border border-neutral-200 bg-white overflow-hidden dark:border-neutral-800 dark:bg-neutral-900">
          <div className="border-b border-neutral-200 p-4 space-y-3.5 dark:border-neutral-800">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <h3 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
                Daily Study Plan
              </h3>
              <div className="grid grid-cols-2 sm:flex items-center gap-2 text-xs">
                <button
                  type="button"
                  disabled={activeDay <= 1}
                  onClick={() => setActiveDay((d) => Math.max(1, d - 1))}
                  className="inline-flex items-center justify-center gap-1 rounded-md border border-neutral-300 bg-white px-3 py-2 sm:py-1.5 font-medium hover:bg-neutral-50 disabled:opacity-40 dark:border-neutral-700 dark:bg-neutral-800 dark:hover:bg-neutral-700"
                >
                  <ChevronLeft className="h-3.5 w-3.5 shrink-0" />
                  Previous Day
                </button>
                <button
                  type="button"
                  disabled={activeDay >= timetable.totalDays}
                  onClick={() => setActiveDay((d) => Math.min(timetable.totalDays, d + 1))}
                  className="inline-flex items-center justify-center gap-1 rounded-md border border-neutral-300 bg-white px-3 py-2 sm:py-1.5 font-medium hover:bg-neutral-50 disabled:opacity-40 dark:border-neutral-700 dark:bg-neutral-800 dark:hover:bg-neutral-700"
                >
                  Next Day
                  <ChevronRight className="h-3.5 w-3.5 shrink-0" />
                </button>
              </div>
            </div>

            {/* Responsive Day Grid (6/row desktop, 4/row tablet, 3-4/row mobile) */}
            <div className="days-grid">
              {Array.from({ length: timetable.totalDays }, (_, i) => i + 1).map((dayNum) => {
                const dayObj = timetable.dailySchedules.find((d) => d.dayNumber === dayNum);
                const dTasks = dayObj?.tasks || [];
                const dDone = dTasks.filter((t) => completedSet.has(t._id)).length;
                const allDone = dTasks.length > 0 && dDone === dTasks.length;
                const isToday = dayNum === currentDayNumber;
                const isActive = dayNum === activeDay;

                return (
                  <button
                    key={dayNum}
                    type="button"
                    onClick={() => setActiveDay(dayNum)}
                    className={`day-button rounded-md text-xs font-medium transition-colors ${
                      isActive
                        ? 'bg-brand-600 text-white shadow-xs'
                        : allDone
                        ? 'border border-emerald-500/40 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-700/60 dark:bg-emerald-950/40 dark:text-emerald-300'
                        : isToday
                        ? 'border border-brand-500/60 bg-brand-50 text-brand-700 hover:bg-brand-100 dark:border-brand-700 dark:bg-brand-950/30 dark:text-brand-300'
                        : 'border border-neutral-200 bg-neutral-50 text-neutral-700 hover:bg-neutral-100 dark:border-neutral-800 dark:bg-neutral-800/80 dark:text-neutral-300 dark:hover:bg-neutral-800'
                    }`}
                  >
                    <span>Day {dayNum}</span>
                    {allDone && <CheckCircle2 className="h-3 w-3 shrink-0" />}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Active Day Header */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-neutral-50 px-4 py-3 text-xs dark:bg-neutral-950">
            <div className="flex flex-wrap items-center gap-2 font-semibold">
              <span>
                DAY {activeDay}
                {activeDaySchedule?.date ? ` – ${formatDate(activeDaySchedule.date)}` : ''}
              </span>
              {activeDay === currentDayNumber && <Badge variant="amber">Today</Badge>}
            </div>
            <div className="flex flex-wrap items-center gap-3 text-neutral-500">
              <span>
                {activeDayCompleted} / {activeTasks.length} completed
              </span>
              <span className="font-mono font-semibold text-brand-600">{activeDayPercent}%</span>
            </div>
          </div>

          {/* Active Day Tasks (Mobile Cards + Desktop Table) */}
          {activeTasks.length === 0 ? (
            <div className="p-8 text-center text-xs text-neutral-500">
              No tasks added for Day {activeDay}.
            </div>
          ) : (
            <>
              {/* Mobile Task Cards */}
              <div className="divide-y divide-neutral-100 md:hidden dark:divide-neutral-800">
                {activeTasks.map((task) => {
                  const done = completedSet.has(task._id);
                  return (
                    <label
                      key={task._id}
                      className={`flex cursor-pointer items-start gap-3 p-4 text-xs ${
                        done ? 'bg-emerald-50/30 dark:bg-emerald-950/10' : ''
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={done}
                        disabled={togglingTaskId === task._id}
                        onChange={() => handleToggleTask(task._id, activeDay, done)}
                        className="mt-0.5 h-4 w-4 shrink-0 rounded accent-brand-600"
                      />
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold text-brand-600 dark:text-brand-400">
                            {task.subject}
                          </span>
                          <span className="font-mono text-[11px] text-neutral-500">
                            {task.estimatedMinutes} min
                          </span>
                        </div>
                        <p className={done ? 'line-through text-neutral-500' : 'font-medium'}>
                          {task.topic}
                        </p>
                        {task.description && (
                          <p className="text-[11px] text-neutral-500">{task.description}</p>
                        )}
                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                          <Badge
                            variant={
                              task.priority === 'high'
                                ? 'red'
                                : task.priority === 'low'
                                ? 'neutral'
                                : 'blue'
                            }
                          >
                            {task.priority}
                          </Badge>
                          <Badge variant={done ? 'green' : 'amber'}>
                            {done ? 'Completed' : 'Pending'}
                          </Badge>
                        </div>
                      </div>
                    </label>
                  );
                })}
              </div>

              {/* Desktop Table */}
              <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-neutral-200 bg-neutral-50 text-neutral-500 dark:border-neutral-800 dark:bg-neutral-950">
                  <tr>
                    <th className="w-10 px-4 py-2.5">Done</th>
                    <th className="px-4 py-2.5 font-medium">Subject</th>
                    <th className="px-4 py-2.5 font-medium">Topic</th>
                    <th className="px-4 py-2.5 font-medium">Time</th>
                    <th className="px-4 py-2.5 font-medium">Priority</th>
                    <th className="px-4 py-2.5 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                  {activeTasks.map((task) => {
                    const done = completedSet.has(task._id);
                    return (
                      <tr
                        key={task._id}
                        className={done ? 'bg-emerald-50/30 dark:bg-emerald-950/10' : ''}
                      >
                        <td className="px-4 py-3">
                          <input
                            type="checkbox"
                            checked={done}
                            disabled={togglingTaskId === task._id}
                            onChange={() => handleToggleTask(task._id, activeDay, done)}
                            className="h-4 w-4 cursor-pointer rounded accent-brand-600"
                          />
                        </td>
                        <td className="px-4 py-3 font-medium">{task.subject}</td>
                        <td className="px-4 py-3">
                          <p className={done ? 'line-through text-neutral-500' : 'font-medium'}>
                            {task.topic}
                          </p>
                          {task.description && (
                            <p className="mt-0.5 text-[11px] text-neutral-500">{task.description}</p>
                          )}
                        </td>
                        <td className="px-4 py-3 font-mono">{task.estimatedMinutes} min</td>
                        <td className="px-4 py-3">
                          <Badge
                            variant={
                              task.priority === 'high'
                                ? 'red'
                                : task.priority === 'low'
                                ? 'neutral'
                                : 'blue'
                            }
                          >
                            {task.priority}
                          </Badge>
                        </td>
                        <td className="px-4 py-3">
                          <Badge variant={done ? 'green' : 'amber'}>
                            {done ? 'Completed' : 'Pending'}
                          </Badge>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Private PDF Viewer Modal */}
      <PdfViewerModal
        open={pdfOpen && Boolean(timetable.hasPdf)}
        onClose={() => setPdfOpen(false)}
        title={`${timetable.title} — Study Plan PDF`}
        pdfUrl={`/api/student/timetables/${timetable._id}/pdf`}
        downloadFileName={timetable.pdf?.originalName || `${timetable.title}.pdf`}
      />
    </StudentLayout>
  );
}
