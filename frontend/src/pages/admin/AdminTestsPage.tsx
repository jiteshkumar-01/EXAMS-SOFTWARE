import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Copy,
  Edit3,
  FilePlus2,
  FileText,
  Globe,
  Search,
  Trash2,
  Upload,
  Users
} from 'lucide-react';
import { AdminLayout } from '../../components/layout/AdminLayout';
import { Badge, statusToVariant } from '../../components/ui/Badge';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { EmptyState } from '../../components/ui/EmptyState';
import { DEFAULT_PAGE_SIZE, Pagination } from '../../components/ui/Pagination';
import { TableSkeleton } from '../../components/ui/Skeleton';
import { api, ApiError } from '../../services/api';
import { useToast } from '../../contexts/ToastContext';
import { MockTest, TestAttempt, TestStatus } from '../../types';
import { formatBytes, formatDateTime } from '../../utils/format';

export function AdminTestsPage() {
  const { toast } = useToast();
  const [tests, setTests] = useState<MockTest[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [page, setPage] = useState(1);
  const limit = DEFAULT_PAGE_SIZE;

  const [deleteTarget, setDeleteTarget] = useState<MockTest | null>(null);
  const [editTarget, setEditTarget] = useState<MockTest | null>(null);
  const [participantsTarget, setParticipantsTarget] = useState<{
    test: MockTest;
    attempts: TestAttempt[];
  } | null>(null);
  const [actionLoading, setActionLoading] = useState(false);

  const loadTests = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (statusFilter !== 'all') params.set('status', statusFilter);
      if (search.trim()) params.set('search', search.trim());
      const data = await api.get<MockTest[]>(`/api/admin/tests?${params.toString()}`);
      setTests(data);
    } catch (err) {
      toast('error', 'Error', err instanceof ApiError ? err.message : 'Failed to load tests');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, search, toast]);

  useEffect(() => {
    loadTests();
  }, [loadTests]);

  useEffect(() => {
    setPage(1);
  }, [search, statusFilter, limit]);

  const paginatedTests = useMemo(
    () => tests.slice((page - 1) * limit, page * limit),
    [tests, page, limit]
  );

  const handlePublishToggle = async (test: MockTest) => {
    const nextStatus: TestStatus =
      test.status === 'published' || test.status === 'active' ? 'draft' : 'published';
    try {
      await api.post(`/api/admin/tests/${test._id}/publish`, { status: nextStatus });
      toast('success', 'Status updated', `Test is now ${nextStatus}.`);
      loadTests();
    } catch (err) {
      toast('error', 'Update failed', err instanceof ApiError ? err.message : 'Error');
    }
  };

  const handleDuplicate = async (test: MockTest) => {
    try {
      await api.post(`/api/admin/tests/${test._id}/duplicate`);
      toast('success', 'Test duplicated', 'A draft copy has been created.');
      loadTests();
    } catch (err) {
      toast('error', 'Duplicate failed', err instanceof ApiError ? err.message : 'Error');
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setActionLoading(true);
    try {
      await api.delete(`/api/admin/tests/${deleteTarget._id}`);
      toast('success', 'Test deleted', `${deleteTarget.title} was removed.`);
      setDeleteTarget(null);
      loadTests();
    } catch (err) {
      toast('error', 'Delete failed', err instanceof ApiError ? err.message : 'Error');
    } finally {
      setActionLoading(false);
    }
  };

  const handleReplacePdf = async (testId: string, file: File | null) => {
    if (!file) return;
    const fd = new FormData();
    fd.append('pdf', file);
    try {
      await api.put(`/api/admin/tests/${testId}/pdf`, fd);
      toast('success', 'PDF replaced', 'New question paper uploaded.');
      loadTests();
    } catch (err) {
      toast('error', 'Replace failed', err instanceof ApiError ? err.message : 'Error');
    }
  };

  const openParticipants = async (test: MockTest) => {
    try {
      const attempts = await api.get<TestAttempt[]>(`/api/admin/tests/${test._id}/participants`);
      setParticipantsTarget({ test, attempts });
    } catch (err) {
      toast('error', 'Error', err instanceof ApiError ? err.message : 'Failed to load participants');
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget) return;
    setActionLoading(true);
    try {
      await api.put(`/api/admin/tests/${editTarget._id}`, {
        title: editTarget.title,
        subject: editTarget.subject,
        durationMinutes: editTarget.durationMinutes,
        maxAttempts: editTarget.maxAttempts,
        status: editTarget.status,
        description: editTarget.description,
        instructions: editTarget.instructions
      });
      toast('success', 'Test updated');
      setEditTarget(null);
      loadTests();
    } catch (err) {
      toast('error', 'Update failed', err instanceof ApiError ? err.message : 'Error');
    } finally {
      setActionLoading(false);
    }
  };

  return (
    <AdminLayout title="Mock Tests Management">
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-1 items-center gap-2.5 max-w-md">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-neutral-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search title, subject, code..."
                className="w-full rounded-md border border-neutral-200 bg-white py-1.5 pl-9 pr-3 text-sm dark:border-neutral-800 dark:bg-neutral-900"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded-md border border-neutral-200 bg-white px-2.5 py-1.5 text-sm dark:border-neutral-800 dark:bg-neutral-900"
            >
              <option value="all">All Status</option>
              <option value="draft">Draft</option>
              <option value="published">Published</option>
              <option value="active">Active</option>
              <option value="scheduled">Scheduled</option>
              <option value="archived">Archived</option>
            </select>
          </div>
          <Link
            to="/admin/upload"
            className="inline-flex items-center gap-1.5 rounded-md bg-brand-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-brand-700"
          >
            <FilePlus2 className="h-4 w-4" />
            Upload New PDF Test
          </Link>
        </div>

        {loading ? (
          <TableSkeleton rows={5} />
        ) : tests.length === 0 ? (
          <EmptyState
            icon={<FileText className="h-5 w-5" />}
            title="No mock tests found"
            description="Upload a question paper PDF to automatically create your first mock test."
            action={
              <Link
                to="/admin/upload"
                className="rounded-md bg-brand-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-brand-700"
              >
                Upload PDF
              </Link>
            }
          />
        ) : (
          <div className="overflow-x-auto rounded-lg border border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-900">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-neutral-200 bg-neutral-50 text-neutral-500 dark:border-neutral-800 dark:bg-neutral-950">
                <tr>
                  <th className="px-4 py-3 font-medium">Test</th>
                  <th className="px-4 py-3 font-medium">PDF Info</th>
                  <th className="px-4 py-3 font-medium">Duration</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium">Attempts</th>
                  <th className="px-4 py-3 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                {paginatedTests.map((test) => (
                  <tr key={test._id} className="hover:bg-neutral-50/70 dark:hover:bg-neutral-800/40">
                    <td className="px-4 py-3">
                      <p className="font-medium text-neutral-900 dark:text-neutral-100">{test.title}</p>
                      <p className="text-[11px] text-neutral-500">
                        <span className="font-mono">{test.testCode}</span> · {test.subject}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-neutral-600 dark:text-neutral-400">
                      <p>{test.pdf.pageCount} pages</p>
                      <p className="text-[11px] text-neutral-400">{formatBytes(test.pdf.sizeBytes)}</p>
                    </td>
                    <td className="px-4 py-3 text-neutral-600 dark:text-neutral-300">
                      {test.durationMinutes} min
                      <span className="block text-[11px] text-neutral-400">Max {test.maxAttempts}x</span>
                    </td>
                    <td className="px-4 py-3">
                      <Badge variant={statusToVariant(test.status)}>{test.status}</Badge>
                    </td>
                    <td className="px-4 py-3">
                      <button
                        onClick={() => openParticipants(test)}
                        className="inline-flex items-center gap-1 text-neutral-700 hover:text-brand-600 dark:text-neutral-300"
                      >
                        <Users className="h-3.5 w-3.5" />
                        {test.stats?.totalAttempts || 0}
                      </button>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-1.5">
                        <Link
                          to={`/admin/tests/${test._id}/review`}
                          className="rounded bg-brand-50 border border-brand-200 px-2 py-1 text-[11px] font-medium text-brand-700 hover:bg-brand-100 dark:bg-brand-950/40 dark:border-brand-800 dark:text-brand-300"
                        >
                          Questions ({test.examConfig?.totalQuestions ?? 0})
                        </Link>
                        <button
                          onClick={() => handlePublishToggle(test)}
                          title={test.status === 'published' ? 'Unpublish' : 'Publish'}
                          className="rounded border border-neutral-200 px-2 py-1 text-[11px] font-medium hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800"
                        >
                          <Globe className="inline h-3 w-3 mr-1" />
                          {test.status === 'published' || test.status === 'active' ? 'Unpublish' : 'Publish'}
                        </button>
                        <button
                          onClick={() => setEditTarget(test)}
                          title="Edit test"
                          className="rounded p-1.5 text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        <label
                          title="Replace PDF"
                          className="cursor-pointer rounded p-1.5 text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800"
                        >
                          <Upload className="h-3.5 w-3.5" />
                          <input
                            type="file"
                            accept="application/pdf,.pdf"
                            className="hidden"
                            onChange={(e) => handleReplacePdf(test._id, e.target.files?.[0] || null)}
                          />
                        </label>
                        <button
                          onClick={() => handleDuplicate(test)}
                          title="Duplicate test"
                          className="rounded p-1.5 text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800"
                        >
                          <Copy className="h-3.5 w-3.5" />
                        </button>
                        <button
                          onClick={() => setDeleteTarget(test)}
                          title="Delete test"
                          className="rounded p-1.5 text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <Pagination
              page={page}
              limit={limit}
              total={tests.length}
              onPageChange={setPage}
              itemLabel="mock tests"
            />
          </div>
        )}
      </div>

      {/* Delete Confirmation */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        danger
        loading={actionLoading}
        title="Delete Mock Test"
        description={`Are you sure you want to permanently delete "${deleteTarget?.title}" and its stored PDF? This cannot be undone.`}
        confirmLabel="Delete Test"
        onConfirm={handleDelete}
        onCancel={() => setDeleteTarget(null)}
      />

      {/* Edit Modal */}
      {editTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-neutral-950/50 p-4">
          <form
            onSubmit={handleSaveEdit}
            className="max-h-[90vh] overflow-y-auto w-full max-w-lg rounded-lg border border-neutral-200 bg-white p-5 space-y-4 dark:border-neutral-800 dark:bg-neutral-900"
          >
            <h3 className="text-base font-semibold">Edit Mock Test</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="sm:col-span-2">
                <label className="font-medium">Title</label>
                <input
                  type="text"
                  required
                  value={editTarget.title}
                  onChange={(e) => setEditTarget({ ...editTarget, title: e.target.value })}
                  className="mt-1 w-full rounded-md border border-neutral-300 px-3 py-1.5 dark:border-neutral-700 dark:bg-neutral-950"
                />
              </div>
              <div>
                <label className="font-medium">Subject</label>
                <input
                  type="text"
                  required
                  value={editTarget.subject}
                  onChange={(e) => setEditTarget({ ...editTarget, subject: e.target.value })}
                  className="mt-1 w-full rounded-md border border-neutral-300 px-3 py-1.5 dark:border-neutral-700 dark:bg-neutral-950"
                />
              </div>
              <div>
                <label className="font-medium">Status</label>
                <select
                  value={editTarget.status}
                  onChange={(e) =>
                    setEditTarget({ ...editTarget, status: e.target.value as TestStatus })
                  }
                  className="mt-1 w-full rounded-md border border-neutral-300 px-3 py-1.5 dark:border-neutral-700 dark:bg-neutral-950"
                >
                  <option value="draft">Draft</option>
                  <option value="published">Published</option>
                  <option value="active">Active</option>
                  <option value="scheduled">Scheduled</option>
                  <option value="archived">Archived</option>
                </select>
              </div>
              <div>
                <label className="font-medium">Duration (min)</label>
                <input
                  type="number"
                  min={1}
                  value={editTarget.durationMinutes}
                  onChange={(e) =>
                    setEditTarget({ ...editTarget, durationMinutes: Number(e.target.value) })
                  }
                  className="mt-1 w-full rounded-md border border-neutral-300 px-3 py-1.5 dark:border-neutral-700 dark:bg-neutral-950"
                />
              </div>
              <div>
                <label className="font-medium">Max Attempts</label>
                <input
                  type="number"
                  min={1}
                  value={editTarget.maxAttempts}
                  onChange={(e) =>
                    setEditTarget({ ...editTarget, maxAttempts: Number(e.target.value) })
                  }
                  className="mt-1 w-full rounded-md border border-neutral-300 px-3 py-1.5 dark:border-neutral-700 dark:bg-neutral-950"
                />
              </div>
              <div className="col-span-2">
                <label className="font-medium">Instructions</label>
                <textarea
                  rows={3}
                  value={editTarget.instructions}
                  onChange={(e) => setEditTarget({ ...editTarget, instructions: e.target.value })}
                  className="mt-1 w-full rounded-md border border-neutral-300 px-3 py-1.5 dark:border-neutral-700 dark:bg-neutral-950"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditTarget(null)}
                className="rounded-md border border-neutral-300 px-3 py-1.5 text-xs font-medium dark:border-neutral-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={actionLoading}
                className="rounded-md bg-brand-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-brand-700"
              >
                {actionLoading ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Participants Modal */}
      {participantsTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-neutral-950/50 p-4">
          <div className="max-h-[90vh] flex flex-col w-full max-w-2xl rounded-lg border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-neutral-900">
            <div className="flex items-center justify-between border-b border-neutral-200 pb-3 dark:border-neutral-800">
              <div>
                <h3 className="text-sm font-semibold">{participantsTarget.test.title} — Participants</h3>
                <p className="text-xs text-neutral-500">{participantsTarget.attempts.length} attempts</p>
              </div>
              <button
                onClick={() => setParticipantsTarget(null)}
                className="rounded border border-neutral-200 px-2.5 py-1 text-xs dark:border-neutral-700"
              >
                Close
              </button>
            </div>
            <div className="mt-3 max-h-80 overflow-y-auto divide-y divide-neutral-100 dark:divide-neutral-800 text-xs">
              {participantsTarget.attempts.length === 0 ? (
                <p className="py-8 text-center text-neutral-400">No students have attempted this test yet.</p>
              ) : (
                participantsTarget.attempts.map((a) => {
                  const stu = typeof a.studentId === 'object' ? a.studentId : null;
                  return (
                    <div key={a._id} className="flex items-center justify-between py-2.5">
                      <div>
                        <p className="font-medium">{stu?.name || 'Student'}</p>
                        <p className="text-[11px] text-neutral-500">
                          {stu?.email} · Started {formatDateTime(a.startedAt)}
                        </p>
                      </div>
                      <Badge variant={statusToVariant(a.status)}>{a.status}</Badge>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </AdminLayout>
  );
}
