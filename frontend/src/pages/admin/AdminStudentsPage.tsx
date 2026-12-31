import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Eye, KeyRound, Search, UserCheck, Users, UserX } from 'lucide-react';
import { AdminLayout } from '../../components/layout/AdminLayout';
import { Badge, statusToVariant } from '../../components/ui/Badge';
import { EmptyState } from '../../components/ui/EmptyState';
import { DEFAULT_PAGE_SIZE, Pagination } from '../../components/ui/Pagination';
import { TableSkeleton } from '../../components/ui/Skeleton';
import { api, ApiError } from '../../services/api';
import { useToast } from '../../contexts/ToastContext';
import { TestAttempt, User, ViolationLog } from '../../types';
import { formatDateTime } from '../../utils/format';

interface EnrichedStudent extends User {
  stats: {
    totalAttempts: number;
    completed: number;
    locked: number;
    violations: number;
  };
}

export function AdminStudentsPage() {
  const { toast } = useToast();
  const [students, setStudents] = useState<EnrichedStudent[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [page, setPage] = useState(1);
  const limit = DEFAULT_PAGE_SIZE;

  const [selectedDetails, setSelectedDetails] = useState<{
    student: User;
    attempts: TestAttempt[];
    violations: ViolationLog[];
  } | null>(null);
  const [resetTarget, setResetTarget] = useState<EnrichedStudent | null>(null);
  const [newPassword, setNewPassword] = useState('');

  const loadStudents = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set('search', search.trim());
      if (statusFilter !== 'all') params.set('status', statusFilter);
      const data = await api.get<EnrichedStudent[]>(`/api/admin/students?${params.toString()}`);
      setStudents(data);
    } catch (err) {
      toast('error', 'Error', err instanceof ApiError ? err.message : 'Failed to load students');
    } finally {
      setLoading(false);
    }
  }, [search, statusFilter, toast]);

  useEffect(() => {
    loadStudents();
  }, [loadStudents]);

  useEffect(() => {
    setPage(1);
  }, [search, statusFilter, limit]);

  const paginatedStudents = useMemo(
    () => students.slice((page - 1) * limit, page * limit),
    [students, page, limit]
  );

  const toggleActive = async (stu: EnrichedStudent) => {
    try {
      await api.post(`/api/admin/students/${stu.id}/toggle-status`);
      toast('success', 'Account updated', `${stu.name} is now ${stu.isActive ? 'inactive' : 'active'}.`);
      loadStudents();
    } catch (err) {
      toast('error', 'Error', err instanceof ApiError ? err.message : 'Failed to update status');
    }
  };

  const openDetails = async (id: string) => {
    try {
      const data = await api.get<{
        student: User;
        attempts: TestAttempt[];
        violations: ViolationLog[];
      }>(`/api/admin/students/${id}`);
      setSelectedDetails(data);
    } catch (err) {
      toast('error', 'Error', err instanceof ApiError ? err.message : 'Failed to load details');
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    try {
      await api.post(`/api/admin/students/${resetTarget.id}/reset-password`, { newPassword });
      toast('success', 'Password reset', `Updated password for ${resetTarget.email}`);
      setResetTarget(null);
      setNewPassword('');
    } catch (err) {
      toast('error', 'Reset failed', err instanceof ApiError ? err.message : 'Error');
    }
  };

  return (
    <AdminLayout title="Students Management">
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row gap-2.5 max-w-md">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-neutral-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, email, student ID..."
              className="w-full rounded-md border border-neutral-200 bg-white py-1.5 pl-9 pr-3 text-sm dark:border-neutral-800 dark:bg-neutral-900"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-md border border-neutral-200 bg-white px-2.5 py-1.5 text-sm dark:border-neutral-800 dark:bg-neutral-900"
          >
            <option value="all">All Accounts</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </select>
        </div>

        {loading ? (
          <TableSkeleton rows={5} />
        ) : students.length === 0 ? (
          <EmptyState
            icon={<Users className="h-5 w-5" />}
            title="No students found"
            description="Registered students will appear here."
          />
        ) : (
          <div className="overflow-x-auto rounded-lg border border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-900">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-neutral-200 bg-neutral-50 text-neutral-500 dark:border-neutral-800 dark:bg-neutral-950">
                <tr>
                  <th className="px-4 py-3 font-medium">Student</th>
                  <th className="px-4 py-3 font-medium">Code</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium">Attempts</th>
                  <th className="px-4 py-3 font-medium">Violations</th>
                  <th className="px-4 py-3 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                {paginatedStudents.map((stu) => (
                  <tr key={stu.id} className="hover:bg-neutral-50/70 dark:hover:bg-neutral-800/40">
                    <td className="px-4 py-3">
                      <p className="font-medium text-neutral-900 dark:text-neutral-100">{stu.name}</p>
                      <p className="text-[11px] text-neutral-500">{stu.email}</p>
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px]">{stu.studentCode || '—'}</td>
                    <td className="px-4 py-3">
                      <Badge variant={stu.isActive ? 'green' : 'red'}>
                        {stu.isActive ? 'Active' : 'Inactive'}
                      </Badge>
                    </td>
                    <td className="px-4 py-3">
                      {stu.stats.completed} completed / {stu.stats.totalAttempts} total
                    </td>
                    <td className="px-4 py-3">
                      <Badge variant={stu.stats.violations > 0 ? 'amber' : 'neutral'}>
                        {stu.stats.violations}
                      </Badge>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          onClick={() => openDetails(stu.id)}
                          className="rounded border border-neutral-200 px-2 py-1 text-[11px] hover:bg-neutral-100 dark:border-neutral-700"
                        >
                          <Eye className="inline h-3 w-3 mr-1" />
                          History
                        </button>
                        <button
                          onClick={() => setResetTarget(stu)}
                          className="rounded p-1.5 text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800"
                          title="Reset password"
                        >
                          <KeyRound className="h-3.5 w-3.5" />
                        </button>
                        <button
                          onClick={() => toggleActive(stu)}
                          className="rounded p-1.5 text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800"
                          title={stu.isActive ? 'Deactivate account' : 'Activate account'}
                        >
                          {stu.isActive ? (
                            <UserX className="h-3.5 w-3.5 text-red-500" />
                          ) : (
                            <UserCheck className="h-3.5 w-3.5 text-emerald-600" />
                          )}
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
              total={students.length}
              onPageChange={setPage}
              itemLabel="students"
            />
          </div>
        )}
      </div>

      {/* Reset Password Modal */}
      {resetTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-neutral-950/50 p-4">
          <form
            onSubmit={handleResetPassword}
            className="max-h-[90vh] overflow-y-auto w-full max-w-sm rounded-lg border border-neutral-200 bg-white p-5 space-y-4 dark:border-neutral-800 dark:bg-neutral-900"
          >
            <h3 className="text-sm font-semibold">Reset Password for {resetTarget.name}</h3>
            <div>
              <label className="block text-xs font-medium">New Password (min 8 characters)</label>
              <input
                type="password"
                required
                minLength={8}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="mt-1 w-full rounded-md border border-neutral-300 px-3 py-1.5 text-sm dark:border-neutral-700 dark:bg-neutral-950"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setResetTarget(null)}
                className="rounded-md border border-neutral-300 px-3 py-1.5 text-xs dark:border-neutral-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-md bg-brand-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-brand-700"
              >
                Reset Password
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Student Details Modal */}
      {selectedDetails && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-neutral-950/50 p-4">
          <div className="max-h-[90vh] flex flex-col w-full max-w-2xl rounded-lg border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-neutral-900">
            <div className="flex items-center justify-between border-b border-neutral-200 pb-3 dark:border-neutral-800">
              <div>
                <h3 className="text-sm font-semibold">{selectedDetails.student.name}</h3>
                <p className="text-xs text-neutral-500">
                  {selectedDetails.student.email} · {selectedDetails.student.studentCode}
                </p>
              </div>
              <button
                onClick={() => setSelectedDetails(null)}
                className="rounded border border-neutral-200 px-2.5 py-1 text-xs dark:border-neutral-700"
              >
                Close
              </button>
            </div>
            <div className="mt-4 max-h-80 overflow-y-auto space-y-4 text-xs">
              <div>
                <h4 className="font-semibold mb-2">Attempt History</h4>
                {selectedDetails.attempts.length === 0 ? (
                  <p className="text-neutral-400">No attempts yet.</p>
                ) : (
                  <div className="divide-y divide-neutral-100 dark:divide-neutral-800">
                    {selectedDetails.attempts.map((a) => {
                      const test = typeof a.testId === 'object' ? a.testId : null;
                      return (
                        <div key={a._id} className="py-2 flex items-center justify-between">
                          <div>
                            <p className="font-medium">{test?.title || 'Test'}</p>
                            <p className="text-[11px] text-neutral-500">
                              {a.attemptCode} · {formatDateTime(a.startedAt)}
                            </p>
                          </div>
                          <Badge variant={statusToVariant(a.status)}>{a.status}</Badge>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </AdminLayout>
  );
}
