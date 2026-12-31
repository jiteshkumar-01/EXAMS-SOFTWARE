import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CalendarDays,
  CheckCircle2,
  Copy,
  Edit3,
  FileText,
  Globe,
  Lock,
  Plus,
  Trash2,
  Upload,
  X
} from 'lucide-react';
import { AdminLayout } from '../../components/layout/AdminLayout';
import { PdfViewerModal } from '../../components/ui/PdfViewerModal';
import { Badge } from '../../components/ui/Badge';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { EmptyState } from '../../components/ui/EmptyState';
import { DEFAULT_PAGE_SIZE, Pagination } from '../../components/ui/Pagination';
import { TableSkeleton } from '../../components/ui/Skeleton';
import { useToast } from '../../contexts/ToastContext';
import { api, ApiError } from '../../services/api';
import { StudyTask, StudyTimetable, TaskPriority } from '../../types';
import { formatDate } from '../../utils/format';

export function AdminTimetablesPage() {
  const { toast } = useToast();

  const [timetables, setTimetables] = useState<StudyTimetable[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<StudyTimetable | null>(null);
  const [activeDay, setActiveDay] = useState<number>(1);
  const [page, setPage] = useState(1);
  const limit = DEFAULT_PAGE_SIZE;

  const pagedTimetables = useMemo(
    () => timetables.slice((page - 1) * limit, page * limit),
    [timetables, page, limit]
  );

  // Create / Edit modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingMetaId, setEditingMetaId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [examCategory, setExamCategory] = useState('');
  const [description, setDescription] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [isPublished, setIsPublished] = useState(false);
  const [savingMeta, setSavingMeta] = useState(false);

  // Task form state
  const [taskModalOpen, setTaskModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<StudyTask | null>(null);
  const [taskSubject, setTaskSubject] = useState('');
  const [taskTopic, setTaskTopic] = useState('');
  const [taskDescription, setTaskDescription] = useState('');
  const [taskMinutes, setTaskMinutes] = useState(45);
  const [taskPriority, setTaskPriority] = useState<TaskPriority>('medium');
  const [taskResource, setTaskResource] = useState('');
  const [savingTask, setSavingTask] = useState(false);

  // PDF Preview modal
  const [previewPdfId, setPreviewPdfId] = useState<string | null>(null);

  // Delete confirmation
  const [deleteTarget, setDeleteTarget] = useState<StudyTimetable | null>(null);

  const loadTimetables = useCallback(async () => {
    setLoading(true);
    try {
      const list = await api.get<StudyTimetable[]>('/api/admin/timetables');
      setTimetables(list);
      setSelected((prev) => (prev ? list.find((t) => t._id === prev._id) || null : null));
    } catch (err) {
      toast('error', 'Failed to load timetables', err instanceof ApiError ? err.message : 'Error');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadTimetables();
  }, [loadTimetables]);

  const openCreateModal = () => {
    setEditingMetaId(null);
    setTitle('');
    setExamCategory('');
    setDescription('');
    const today = new Date().toISOString().slice(0, 10);
    const tenDaysLater = new Date(Date.now() + 9 * 86400000).toISOString().slice(0, 10);
    setStartDate(today);
    setEndDate(tenDaysLater);
    setPdfFile(null);
    setIsPublished(false);
    setModalOpen(true);
  };

  const openEditMetaModal = (t: StudyTimetable) => {
    setEditingMetaId(t._id);
    setTitle(t.title);
    setExamCategory(t.examCategory);
    setDescription(t.description || '');
    setStartDate(t.startDate.slice(0, 10));
    setEndDate(t.endDate.slice(0, 10));
    setPdfFile(null);
    setIsPublished(t.isPublished);
    setModalOpen(true);
  };

  const handleSaveMeta = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingMeta(true);
    try {
      if (editingMetaId) {
        const updated = await api.put<StudyTimetable>(`/api/admin/timetables/${editingMetaId}`, {
          title,
          examCategory,
          description,
          startDate,
          endDate,
          isPublished
        });
        if (pdfFile) {
          const fd = new FormData();
          fd.append('pdf', pdfFile);
          await api.put<StudyTimetable>(`/api/admin/timetables/${editingMetaId}/pdf`, fd);
        }
        toast('success', 'Timetable updated');
        setSelected(updated);
      } else {
        const fd = new FormData();
        fd.append('title', title);
        fd.append('examCategory', examCategory);
        fd.append('description', description);
        fd.append('startDate', startDate);
        fd.append('endDate', endDate);
        fd.append('isPublished', String(isPublished));
        if (pdfFile) fd.append('pdf', pdfFile);
        const created = await api.post<StudyTimetable>('/api/admin/timetables', fd);
        toast('success', 'Study timetable created');
        setSelected(created);
        setActiveDay(1);
      }
      setModalOpen(false);
      await loadTimetables();
    } catch (err) {
      toast('error', 'Save failed', err instanceof ApiError ? err.message : 'Error');
    } finally {
      setSavingMeta(false);
    }
  };

  const handleTogglePublish = async (t: StudyTimetable) => {
    try {
      await api.post(`/api/admin/timetables/${t._id}/publish`, { isPublished: !t.isPublished });
      toast('success', !t.isPublished ? 'Timetable published to students' : 'Timetable unpublished');
      await loadTimetables();
    } catch (err) {
      toast('error', 'Publish toggle failed', err instanceof ApiError ? err.message : 'Error');
    }
  };

  const handleDuplicate = async (t: StudyTimetable) => {
    try {
      const copy = await api.post<StudyTimetable>(`/api/admin/timetables/${t._id}/duplicate`);
      toast('success', 'Timetable duplicated', copy.title);
      await loadTimetables();
      setSelected(copy);
    } catch (err) {
      toast('error', 'Duplicate failed', err instanceof ApiError ? err.message : 'Error');
    }
  };

  const handleDeleteTimetable = async () => {
    if (!deleteTarget) return;
    try {
      await api.delete(`/api/admin/timetables/${deleteTarget._id}`);
      toast('success', 'Timetable deleted');
      if (selected?._id === deleteTarget._id) setSelected(null);
      setDeleteTarget(null);
      await loadTimetables();
    } catch (err) {
      toast('error', 'Delete failed', err instanceof ApiError ? err.message : 'Error');
    }
  };

  const handleUploadOrReplacePdf = async (timetableId: string, file: File | null) => {
    if (!file) return;
    const fd = new FormData();
    fd.append('pdf', file);
    try {
      const updated = await api.put<StudyTimetable>(`/api/admin/timetables/${timetableId}/pdf`, fd);
      setSelected(updated);
      toast('success', 'Study plan PDF uploaded');
      await loadTimetables();
    } catch (err) {
      toast('error', 'PDF upload failed', err instanceof ApiError ? err.message : 'Error');
    }
  };

  const handleDeletePdf = async (timetableId: string) => {
    try {
      const updated = await api.delete<StudyTimetable>(`/api/admin/timetables/${timetableId}/pdf`);
      setSelected(updated);
      toast('success', 'Study plan PDF removed');
      await loadTimetables();
    } catch (err) {
      toast('error', 'Delete PDF failed', err instanceof ApiError ? err.message : 'Error');
    }
  };

  const openAddTaskModal = () => {
    setEditingTask(null);
    setTaskSubject('');
    setTaskTopic('');
    setTaskDescription('');
    setTaskMinutes(45);
    setTaskPriority('medium');
    setTaskResource('');
    setTaskModalOpen(true);
  };

  const openEditTaskModal = (task: StudyTask) => {
    setEditingTask(task);
    setTaskSubject(task.subject);
    setTaskTopic(task.topic);
    setTaskDescription(task.description || '');
    setTaskMinutes(task.estimatedMinutes);
    setTaskPriority(task.priority);
    setTaskResource(task.resourcePath || '');
    setTaskModalOpen(true);
  };

  const handleSaveTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    setSavingTask(true);
    try {
      const payload = {
        subject: taskSubject,
        topic: taskTopic,
        description: taskDescription,
        estimatedMinutes: Number(taskMinutes),
        priority: taskPriority,
        resourcePath: taskResource
      };

      let updated: StudyTimetable;
      if (editingTask) {
        updated = await api.put<StudyTimetable>(
          `/api/admin/timetables/${selected._id}/days/${activeDay}/tasks/${editingTask._id}`,
          payload
        );
        toast('success', 'Task updated');
      } else {
        updated = await api.post<StudyTimetable>(
          `/api/admin/timetables/${selected._id}/days/${activeDay}/tasks`,
          payload
        );
        toast('success', `Task added to Day ${activeDay}`);
      }
      setSelected(updated);
      setTaskModalOpen(false);
      await loadTimetables();
    } catch (err) {
      toast('error', 'Save task failed', err instanceof ApiError ? err.message : 'Error');
    } finally {
      setSavingTask(false);
    }
  };

  const handleDeleteTask = async (taskId: string) => {
    if (!selected) return;
    try {
      const updated = await api.delete<StudyTimetable>(
        `/api/admin/timetables/${selected._id}/days/${activeDay}/tasks/${taskId}`
      );
      setSelected(updated);
      toast('success', 'Task removed');
      await loadTimetables();
    } catch (err) {
      toast('error', 'Delete task failed', err instanceof ApiError ? err.message : 'Error');
    }
  };

  const activeDaySchedule = selected?.dailySchedules.find((d) => d.dayNumber === activeDay);

  return (
    <AdminLayout title="Manage Study Timetables">
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold">Exam Study Timetables</h2>
            <p className="text-xs text-neutral-500">
              Create unlimited exam-specific study plans with daily task schedules and optional PDFs.
            </p>
          </div>
          <button
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 rounded-md bg-brand-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-brand-700"
          >
            <Plus className="h-4 w-4" />
            Create Timetable
          </button>
        </div>

        {loading ? (
          <TableSkeleton rows={4} />
        ) : timetables.length === 0 ? (
          <EmptyState
            icon={<CalendarDays className="h-6 w-6" />}
            title="No study timetables yet"
            description="Create your first exam-specific study timetable (e.g., SSC GD 2027, SSC CGL 2027, RRB NTPC) with daily tasks or a PDF plan."
            action={
              <button
                onClick={openCreateModal}
                className="rounded-md bg-brand-600 px-4 py-2 text-xs font-medium text-white hover:bg-brand-700"
              >
                Create First Timetable
              </button>
            }
          />
        ) : (
          <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
            {/* Left: Timetable List */}
            <div className="xl:col-span-4 min-w-0 space-y-3">
              {pagedTimetables.map((t) => {
                const totalTasks = (t.dailySchedules || []).reduce(
                  (sum, d) => sum + (d.tasks?.length || 0),
                  0
                );
                const isSelected = selected?._id === t._id;
                return (
                  <div
                    key={t._id}
                    onClick={() => {
                      setSelected(t);
                      setActiveDay(1);
                    }}
                    className={`cursor-pointer rounded-xl border p-4 transition-colors ${
                      isSelected
                        ? 'border-brand-500 bg-brand-50/40 dark:border-brand-500 dark:bg-brand-950/20'
                        : 'border-neutral-200 bg-white hover:border-neutral-300 dark:border-neutral-800 dark:bg-neutral-900 dark:hover:border-neutral-700'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge variant="amber">{t.examCategory}</Badge>
                          <Badge variant={t.isPublished ? 'green' : 'neutral'}>
                            {t.isPublished ? 'Published' : 'Draft'}
                          </Badge>
                          {t.hasPdf && <Badge variant="blue">PDF</Badge>}
                        </div>
                        <h3 className="mt-2 text-sm font-semibold text-neutral-900 dark:text-neutral-100">
                          {t.title}
                        </h3>
                        <p className="mt-0.5 text-xs text-neutral-500">
                          {formatDate(t.startDate)} – {formatDate(t.endDate)} · {t.totalDays} days ·{' '}
                          {totalTasks} tasks
                        </p>
                      </div>
                    </div>

                    <div
                      className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-neutral-100 pt-2.5 text-xs dark:border-neutral-800"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        onClick={() => openEditMetaModal(t)}
                        className="inline-flex items-center gap-1 rounded border border-neutral-200 px-2 py-1 hover:bg-neutral-50 dark:border-neutral-700 dark:hover:bg-neutral-800"
                      >
                        <Edit3 className="h-3 w-3" /> Edit
                      </button>
                      <button
                        onClick={() => handleTogglePublish(t)}
                        className="inline-flex items-center gap-1 rounded border border-neutral-200 px-2 py-1 hover:bg-neutral-50 dark:border-neutral-700 dark:hover:bg-neutral-800"
                      >
                        {t.isPublished ? (
                          <>
                            <Lock className="h-3 w-3" /> Unpublish
                          </>
                        ) : (
                          <>
                            <Globe className="h-3 w-3 text-emerald-600" /> Publish
                          </>
                        )}
                      </button>
                      <button
                        onClick={() => handleDuplicate(t)}
                        className="inline-flex items-center gap-1 rounded border border-neutral-200 px-2 py-1 hover:bg-neutral-50 dark:border-neutral-700 dark:hover:bg-neutral-800"
                      >
                        <Copy className="h-3 w-3" /> Duplicate
                      </button>
                      <button
                        onClick={() => setDeleteTarget(t)}
                        className="inline-flex items-center gap-1 rounded border border-red-200 px-2 py-1 text-red-600 hover:bg-red-50 dark:border-red-900/50 dark:hover:bg-red-950/30"
                      >
                        <Trash2 className="h-3 w-3" /> Delete
                      </button>
                    </div>
                  </div>
                );
              })}
              {timetables.length > limit && (
                <div className="overflow-hidden rounded-lg border border-neutral-200 dark:border-neutral-800">
                  <Pagination
                    page={page}
                    limit={limit}
                    total={timetables.length}
                    onPageChange={setPage}
                    itemLabel="timetables"
                  />
                </div>
              )}
            </div>

            {/* Right: Daily Timetable Builder & PDF Manager */}
            <div className="xl:col-span-8 min-w-0">
              {!selected ? (
                <div className="rounded-xl border border-dashed border-neutral-300 bg-white p-8 text-center text-xs text-neutral-500 dark:border-neutral-800 dark:bg-neutral-900">
                  Select a timetable on the left to build daily study schedules or manage its PDF plan.
                </div>
              ) : (
                <div className="rounded-xl border border-neutral-200 bg-white p-5 space-y-5 dark:border-neutral-800 dark:bg-neutral-900">
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-neutral-200 pb-4 dark:border-neutral-800">
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="text-base font-semibold">{selected.title}</h3>
                        <Badge variant={selected.isPublished ? 'green' : 'neutral'}>
                          {selected.isPublished ? 'Published' : 'Draft'}
                        </Badge>
                      </div>
                      <p className="text-xs text-neutral-500 mt-0.5">
                        {selected.examCategory} · {selected.totalDays} Days ({formatDate(selected.startDate)} –{' '}
                        {formatDate(selected.endDate)})
                      </p>
                    </div>

                    {/* PDF Controls */}
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      {selected.hasPdf && (
                        <>
                          <button
                            onClick={() => setPreviewPdfId(selected._id)}
                            className="inline-flex items-center gap-1 rounded-md border border-neutral-200 px-2.5 py-1.5 font-medium hover:bg-neutral-50 dark:border-neutral-700 dark:hover:bg-neutral-800"
                          >
                            <FileText className="h-3.5 w-3.5 text-brand-600" />
                            View PDF
                          </button>
                          <button
                            onClick={() => handleDeletePdf(selected._id)}
                            className="inline-flex items-center gap-1 rounded-md border border-red-200 px-2.5 py-1.5 text-red-600 hover:bg-red-50 dark:border-red-900/50"
                          >
                            Remove PDF
                          </button>
                        </>
                      )}
                      <label className="cursor-pointer inline-flex items-center gap-1 rounded-md bg-neutral-900 px-2.5 py-1.5 font-medium text-white hover:bg-neutral-800 dark:bg-brand-600">
                        <Upload className="h-3.5 w-3.5" />
                        {selected.hasPdf ? 'Replace PDF' : 'Upload PDF Plan'}
                        <input
                          type="file"
                          accept="application/pdf,.pdf"
                          className="hidden"
                          onChange={(e) =>
                            handleUploadOrReplacePdf(selected._id, e.target.files?.[0] || null)
                          }
                        />
                      </label>
                    </div>
                  </div>

                  {/* Day Selector */}
                  <div>
                    <label className="block text-xs font-medium text-neutral-500 mb-2">
                      Select Day ({selected.totalDays} Days)
                    </label>
                    <div className="days-grid">
                      {Array.from({ length: selected.totalDays }, (_, i) => i + 1).map((dayNum) => {
                        const dayObj = selected.dailySchedules.find((d) => d.dayNumber === dayNum);
                        const count = dayObj?.tasks?.length || 0;
                        const active = activeDay === dayNum;
                        return (
                          <button
                            key={dayNum}
                            type="button"
                            onClick={() => setActiveDay(dayNum)}
                            className={`day-button gap-1 rounded-md border px-2 text-xs font-medium tabular-nums whitespace-nowrap transition-colors ${
                              active
                                ? 'border-brand-600 bg-brand-600 text-white'
                                : 'border-neutral-200 bg-neutral-50 text-neutral-700 hover:bg-neutral-100 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-300 dark:hover:bg-neutral-700/70'
                            }`}
                          >
                            <span>Day {dayNum}</span>
                            {count > 0 && (
                              <span
                                className={`rounded px-1 text-[10px] leading-tight ${
                                  active
                                    ? 'bg-white/20 text-white'
                                    : 'bg-neutral-200 text-neutral-700 dark:bg-neutral-700 dark:text-neutral-200'
                                }`}
                              >
                                {count}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Day Tasks */}
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <div>
                        <h4 className="text-sm font-semibold">
                          Day {activeDay} Schedule
                          {activeDaySchedule?.date && (
                            <span className="ml-2 text-xs font-normal text-neutral-500">
                              ({formatDate(activeDaySchedule.date)})
                            </span>
                          )}
                        </h4>
                      </div>
                      <button
                        type="button"
                        onClick={openAddTaskModal}
                        className="inline-flex items-center gap-1 rounded-md bg-brand-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-brand-700"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Add Task to Day {activeDay}
                      </button>
                    </div>

                    {!activeDaySchedule || activeDaySchedule.tasks.length === 0 ? (
                      <div className="rounded-lg border border-dashed border-neutral-200 p-6 text-center text-xs text-neutral-500 dark:border-neutral-800">
                        No tasks scheduled for Day {activeDay} yet. Click "Add Task" to create one.
                      </div>
                    ) : (
                      <div className="divide-y divide-neutral-100 rounded-lg border border-neutral-200 dark:divide-neutral-800 dark:border-neutral-800">
                        {activeDaySchedule.tasks.map((task) => (
                          <div
                            key={task._id}
                            className="flex flex-wrap items-start justify-between gap-3 p-3.5 text-xs"
                          >
                            <div className="space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <Badge variant="amber">{task.subject}</Badge>
                                <span className="font-semibold text-neutral-900 dark:text-neutral-100">
                                  {task.topic}
                                </span>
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
                                <span className="font-mono text-neutral-500">
                                  {task.estimatedMinutes} min
                                </span>
                              </div>
                              {task.description && (
                                <p className="text-neutral-600 dark:text-neutral-400">
                                  {task.description}
                                </p>
                              )}
                            </div>
                            <div className="flex items-center gap-1.5">
                              <button
                                onClick={() => openEditTaskModal(task)}
                                className="rounded border border-neutral-200 px-2 py-1 hover:bg-neutral-50 dark:border-neutral-700"
                              >
                                Edit
                              </button>
                              <button
                                onClick={() => handleDeleteTask(task._id)}
                                className="rounded p-1 text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Create / Edit Timetable Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-neutral-950/60 p-4">
          <form
            onSubmit={handleSaveMeta}
            className="max-h-[90vh] overflow-y-auto w-full max-w-lg rounded-xl border border-neutral-200 bg-white p-5 space-y-4 dark:border-neutral-800 dark:bg-neutral-900"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">
                {editingMetaId ? 'Edit Study Timetable' : 'Create Study Timetable'}
              </h3>
              <button type="button" onClick={() => setModalOpen(false)}>
                <X className="h-4 w-4 text-neutral-500" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="font-medium">Timetable Title</label>
                <input
                  type="text"
                  required
                  placeholder="e.g., SSC GD 2027 – 10 Days Study Plan"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="mt-1 w-full rounded-md border border-neutral-300 px-3 py-2 text-sm dark:border-neutral-700 dark:bg-neutral-950"
                />
              </div>

              <div>
                <label className="font-medium">Examination Category</label>
                <input
                  type="text"
                  required
                  placeholder="e.g., SSC GD 2027, SSC CGL 2027, RRB NTPC"
                  value={examCategory}
                  onChange={(e) => setExamCategory(e.target.value)}
                  className="mt-1 w-full rounded-md border border-neutral-300 px-3 py-2 text-sm dark:border-neutral-700 dark:bg-neutral-950"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-medium">Start Date</label>
                  <input
                    type="date"
                    required
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="mt-1 w-full rounded-md border border-neutral-300 px-3 py-2 text-sm dark:border-neutral-700 dark:bg-neutral-950"
                  />
                </div>
                <div>
                  <label className="font-medium">End Date</label>
                  <input
                    type="date"
                    required
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    className="mt-1 w-full rounded-md border border-neutral-300 px-3 py-2 text-sm dark:border-neutral-700 dark:bg-neutral-950"
                  />
                </div>
              </div>

              <div>
                <label className="font-medium">Description (Optional)</label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="mt-1 w-full rounded-md border border-neutral-300 p-2 text-sm dark:border-neutral-700 dark:bg-neutral-950"
                />
              </div>

              <div>
                <label className="font-medium">Study Plan PDF (Optional)</label>
                <input
                  type="file"
                  accept="application/pdf,.pdf"
                  onChange={(e) => setPdfFile(e.target.files?.[0] || null)}
                  className="mt-1 block w-full text-xs"
                />
              </div>

              <label className="flex items-center gap-2 pt-1">
                <input
                  type="checkbox"
                  checked={isPublished}
                  onChange={(e) => setIsPublished(e.target.checked)}
                />
                Publish immediately to students
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-md border border-neutral-300 px-3 py-1.5 text-xs dark:border-neutral-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingMeta}
                className="inline-flex items-center gap-1 rounded-md bg-brand-600 px-4 py-1.5 text-xs font-medium text-white hover:bg-brand-700 disabled:opacity-50"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                {savingMeta ? 'Saving...' : 'Save Timetable'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Add / Edit Task Modal */}
      {taskModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-neutral-950/60 p-4">
          <form
            onSubmit={handleSaveTask}
            className="max-h-[90vh] overflow-y-auto w-full max-w-md rounded-xl border border-neutral-200 bg-white p-5 space-y-4 dark:border-neutral-800 dark:bg-neutral-900"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">
                {editingTask ? `Edit Task (Day ${activeDay})` : `Add Task to Day ${activeDay}`}
              </h3>
              <button type="button" onClick={() => setTaskModalOpen(false)}>
                <X className="h-4 w-4 text-neutral-500" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="font-medium">Subject</label>
                <input
                  type="text"
                  required
                  placeholder="e.g., History, Mathematics, हिंदी"
                  value={taskSubject}
                  onChange={(e) => setTaskSubject(e.target.value)}
                  className="mt-1 w-full rounded-md border border-neutral-300 px-3 py-2 text-sm dark:border-neutral-700 dark:bg-neutral-950"
                />
              </div>

              <div>
                <label className="font-medium">Topic</label>
                <input
                  type="text"
                  required
                  placeholder="e.g., Ancient Indian History, व्याकरण"
                  value={taskTopic}
                  onChange={(e) => setTaskTopic(e.target.value)}
                  className="mt-1 w-full rounded-md border border-neutral-300 px-3 py-2 text-sm dark:border-neutral-700 dark:bg-neutral-950"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-medium">Estimated Time (min)</label>
                  <input
                    type="number"
                    min={1}
                    max={720}
                    required
                    value={taskMinutes}
                    onChange={(e) => setTaskMinutes(Number(e.target.value))}
                    className="mt-1 w-full rounded-md border border-neutral-300 px-3 py-2 text-sm dark:border-neutral-700 dark:bg-neutral-950"
                  />
                </div>
                <div>
                  <label className="font-medium">Priority</label>
                  <select
                    value={taskPriority}
                    onChange={(e) => setTaskPriority(e.target.value as TaskPriority)}
                    className="mt-1 w-full rounded-md border border-neutral-300 px-2.5 py-2 text-sm dark:border-neutral-700 dark:bg-neutral-950"
                  >
                    <option value="low">Low</option>
                    <option value="medium">Medium</option>
                    <option value="high">High</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="font-medium">Description (Optional)</label>
                <textarea
                  rows={2}
                  value={taskDescription}
                  onChange={(e) => setTaskDescription(e.target.value)}
                  className="mt-1 w-full rounded-md border border-neutral-300 p-2 text-sm dark:border-neutral-700 dark:bg-neutral-950"
                />
              </div>

              <div>
                <label className="font-medium">Resource / Reference (Optional)</label>
                <input
                  type="text"
                  placeholder="Optional chapter note or resource"
                  value={taskResource}
                  onChange={(e) => setTaskResource(e.target.value)}
                  className="mt-1 w-full rounded-md border border-neutral-300 px-3 py-2 text-sm dark:border-neutral-700 dark:bg-neutral-950"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setTaskModalOpen(false)}
                className="rounded-md border border-neutral-300 px-3 py-1.5 text-xs dark:border-neutral-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingTask}
                className="rounded-md bg-brand-600 px-4 py-1.5 text-xs font-medium text-white hover:bg-brand-700 disabled:opacity-50"
              >
                {savingTask ? 'Saving...' : 'Save Task'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* PDF Preview Modal */}
      {/* PDF Preview Modal */}
      <PdfViewerModal
        open={Boolean(previewPdfId)}
        onClose={() => setPreviewPdfId(null)}
        title="Study Plan PDF Preview"
        pdfUrl={previewPdfId ? `/api/admin/timetables/${previewPdfId}/pdf` : ''}
        downloadFileName="study-plan.pdf"
      />

      {/* Delete Confirmation */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Study Timetable?"
        description={`This will permanently delete "${deleteTarget?.title}" and all student progress associated with it.`}
        confirmLabel="Delete Timetable"
        danger
        onConfirm={handleDeleteTimetable}
        onCancel={() => setDeleteTarget(null)}
      />
    </AdminLayout>
  );
}
