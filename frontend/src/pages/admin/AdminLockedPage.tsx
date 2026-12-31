import { useCallback, useEffect, useMemo, useState } from 'react';
import { Award, Eye, Lock, Search, ShieldAlert, Unlock, XCircle } from 'lucide-react';
import { AdminLayout } from '../../components/layout/AdminLayout';
import { Badge, statusToVariant } from '../../components/ui/Badge';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { EmptyState } from '../../components/ui/EmptyState';
import { DEFAULT_PAGE_SIZE, Pagination } from '../../components/ui/Pagination';
import { TableSkeleton } from '../../components/ui/Skeleton';
import { api, ApiError } from '../../services/api';
import { useToast } from '../../contexts/ToastContext';
import { TestAttempt, ViolationLog } from '../../types';
import { formatCountdown, formatDateTime } from '../../utils/format';

interface PerformanceLockRecord {
  _id: string;
  studentId: { _id: string; name: string; email: string; studentCode?: string } | string;
  testId: { _id: string; title: string; subject?: string; testCode?: string } | string;
  bestScore: number;
  maxScore: number;
  percentage: number;
  attemptsUsed: number;
  locked: boolean;
  lockReason: string;
  lockedAt: string;
}

export function AdminLockedPage() {
  const { toast } = useToast();
  const [tab, setTab] = useState<'locked' | 'performance' | 'violations'>('locked');
  const [locked, setLocked] = useState<TestAttempt[]>([]);
  const [performanceLocks, setPerformanceLocks] = useState<PerformanceLockRecord[]>([]);
  const [violations, setViolations] = useState<ViolationLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const limit = DEFAULT_PAGE_SIZE;

  const [detailModal, setDetailModal] = useState<{
    attempt: TestAttempt;
    violations: ViolationLog[];
  } | null>(null);
  const [confirmAction, setConfirmAction] = useState<{
    type: 'unlock' | 'cancel' | 'terminate';
    attempt: TestAttempt;
  } | null>(null);
  const [processing, setProcessing] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [lockedList, perfList, violationList] = await Promise.all([
        api.get<TestAttempt[]>('/api/admin/attempts/locked'),
        api.get<PerformanceLockRecord[]>('/api/admin/performance-locks'),
        api.get<ViolationLog[]>('/api/admin/violations')
      ]);
      setLocked(lockedList);
      setPerformanceLocks(perfList);
      setViolations(violationList);
    } catch (err) {
      toast('error', 'Error', err instanceof ApiError ? err.message : 'Failed to load data');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    setPage(1);
  }, [tab, search, limit]);

  const filteredLocked = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return locked;
    return locked.filter((att) => {
      const stu = typeof att.studentId === 'object' ? att.studentId : null;
      const test = typeof att.testId === 'object' ? att.testId : null;
      return `${stu?.name || ''} ${stu?.email || ''} ${test?.title || ''} ${att.attemptCode} ${att.lockReason || ''}`
        .toLowerCase()
        .includes(q);
    });
  }, [locked, search]);

  const filteredPerf = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return performanceLocks;
    return performanceLocks.filter((l) => {
      const stu = typeof l.studentId === 'object' ? l.studentId : null;
      const test = typeof l.testId === 'object' ? l.testId : null;
      return `${stu?.name || ''} ${stu?.email || ''} ${stu?.studentCode || ''} ${test?.title || ''} ${l.lockReason}`
        .toLowerCase()
        .includes(q);
    });
  }, [performanceLocks, search]);

  const filteredViolations = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return violations;
    return violations.filter((v) => {
      const stu = typeof v.studentId === 'object' ? v.studentId : null;
      const test = typeof v.testId === 'object' ? v.testId : null;
      return `${stu?.name || ''} ${stu?.email || ''} ${test?.title || ''} ${v.type} ${v.details || ''}`
        .toLowerCase()
        .includes(q);
    });
  }, [violations, search]);

  const pagedLocked = useMemo(
    () => filteredLocked.slice((page - 1) * limit, page * limit),
    [filteredLocked, page, limit]
  );
  const pagedPerf = useMemo(
    () => filteredPerf.slice((page - 1) * limit, page * limit),
    [filteredPerf, page, limit]
  );
  const pagedViolations = useMemo(
    () => filteredViolations.slice((page - 1) * limit, page * limit),
    [filteredViolations, page, limit]
  );

  useEffect(() => {
    loadData();
  }, [loadData]);

  const viewDetails = async (attemptId: string) => {
    try {
      const data = await api.get<{ attempt: TestAttempt; violations: ViolationLog[] }>(
        `/api/admin/attempts/${attemptId}`
      );
      setDetailModal(data);
    } catch (err) {
      toast('error', 'Error', err instanceof ApiError ? err.message : 'Failed to load details');
    }
  };

  const executeAction = async () => {
    if (!confirmAction) return;
    setProcessing(true);
    const { type, attempt } = confirmAction;
    try {
      await api.post(`/api/admin/attempts/${attempt._id}/${type}`, {
        reason: `Admin ${type} action`
      });
      toast(
        'success',
        type === 'unlock'
          ? 'Attempt unlocked'
          : type === 'cancel'
          ? 'Attempt cancelled'
          : 'Attempt terminated',
        `Attempt ${attempt.attemptCode} updated.`
      );
      setConfirmAction(null);
      loadData();
    } catch (err) {
      toast('error', 'Action failed', err instanceof ApiError ? err.message : 'Error');
    } finally {
      setProcessing(false);
    }
  };

  return (
    <AdminLayout title="Locked Attempts & Security Violations">
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-neutral-200 dark:border-neutral-800">
          <div className="flex flex-wrap gap-4">
            <button
              onClick={() => setTab('locked')}
              className={`border-b-2 pb-2.5 text-xs font-medium transition-colors ${
                tab === 'locked'
                  ? 'border-brand-600 text-brand-600'
                  : 'border-transparent text-neutral-500 hover:text-neutral-800 dark:hover:text-neutral-200'
              }`}
            >
              Locked Attempts ({locked.length})
            </button>
            <button
              onClick={() => setTab('performance')}
              className={`border-b-2 pb-2.5 text-xs font-medium transition-colors ${
                tab === 'performance'
                  ? 'border-brand-600 text-brand-600'
                  : 'border-transparent text-neutral-500 hover:text-neutral-800 dark:hover:text-neutral-200'
              }`}
            >
              Performance Locks &gt;60% ({performanceLocks.length})
            </button>
            <button
              onClick={() => setTab('violations')}
              className={`border-b-2 pb-2.5 text-xs font-medium transition-colors ${
                tab === 'violations'
                  ? 'border-brand-600 text-brand-600'
                  : 'border-transparent text-neutral-500 hover:text-neutral-800 dark:hover:text-neutral-200'
              }`}
            >
              All Violation Logs ({violations.length})
            </button>
          </div>
          <div className="flex items-center gap-2 mb-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-neutral-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search student, test..."
                className="rounded-md border border-neutral-200 bg-white py-1 pl-8 pr-2.5 text-xs dark:border-neutral-800 dark:bg-neutral-900"
              />
            </div>
            <button
              onClick={loadData}
              className="rounded-md border border-neutral-200 bg-white px-2.5 py-1 text-xs font-medium hover:bg-neutral-50 dark:border-neutral-800 dark:bg-neutral-900"
            >
              Refresh
            </button>
          </div>
        </div>

        {loading ? (
          <TableSkeleton rows={5} />
        ) : tab === 'locked' ? (
          filteredLocked.length === 0 ? (
            <EmptyState
              icon={<Lock className="h-5 w-5" />}
              title="No locked attempts"
              description="All active student exam attempts are currently in good standing."
            />
          ) : (
            <div className="overflow-hidden rounded-lg border border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-900">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-neutral-200 bg-neutral-50 text-neutral-500 dark:border-neutral-800 dark:bg-neutral-950">
                  <tr>
                    <th className="px-4 py-3 font-medium">Student</th>
                    <th className="px-4 py-3 font-medium">Mock Test</th>
                    <th className="px-4 py-3 font-medium">Lock Reason</th>
                    <th className="px-4 py-3 font-medium">Remaining Time</th>
                    <th className="px-4 py-3 font-medium">Violations</th>
                    <th className="px-4 py-3 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                  {pagedLocked.map((att) => {
                    const stu = typeof att.studentId === 'object' ? att.studentId : null;
                    const test = typeof att.testId === 'object' ? att.testId : null;
                    return (
                      <tr key={att._id} className="hover:bg-neutral-50/70 dark:hover:bg-neutral-800/40">
                        <td className="px-4 py-3">
                          <p className="font-medium text-neutral-900 dark:text-neutral-100">
                            {stu?.name || 'Student'}
                          </p>
                          <p className="text-[11px] text-neutral-500">{stu?.email}</p>
                        </td>
                        <td className="px-4 py-3">
                          <p className="font-medium">{test?.title || 'Test'}</p>
                          <p className="font-mono text-[11px] text-neutral-500">{att.attemptCode}</p>
                        </td>
                        <td className="px-4 py-3 max-w-xs">
                          <p className="text-red-600 dark:text-red-400 font-medium">
                            {att.lockReason || 'Security policy triggered'}
                          </p>
                          <p className="text-[11px] text-neutral-400">{formatDateTime(att.lockedAt)}</p>
                        </td>
                        <td className="px-4 py-3 font-mono font-medium">
                          {formatCountdown(att.remainingSeconds)}
                        </td>
                        <td className="px-4 py-3">
                          <Badge variant="red">{att.violationCount} events</Badge>
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              onClick={() => viewDetails(att._id)}
                              className="rounded border border-neutral-200 px-2 py-1 text-[11px] hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800"
                              title="View violation history"
                            >
                              <Eye className="inline h-3 w-3 mr-1" />
                              Inspect
                            </button>
                            <button
                              onClick={() => setConfirmAction({ type: 'unlock', attempt: att })}
                              className="rounded bg-emerald-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-emerald-700"
                            >
                              <Unlock className="inline h-3 w-3 mr-1" />
                              Unlock
                            </button>
                            <button
                              onClick={() => setConfirmAction({ type: 'cancel', attempt: att })}
                              className="rounded border border-neutral-200 px-2 py-1 text-[11px] text-neutral-600 hover:bg-neutral-100 dark:border-neutral-700 dark:text-neutral-300"
                            >
                              Cancel
                            </button>
                            <button
                              onClick={() => setConfirmAction({ type: 'terminate', attempt: att })}
                              className="rounded p-1 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40"
                              title="Permanently terminate"
                            >
                              <XCircle className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <Pagination
              page={page}
              limit={limit}
              total={filteredLocked.length}
              onPageChange={setPage}
              itemLabel="locked attempts"
            />
            </div>
          )
        ) : tab === 'performance' ? (
          filteredPerf.length === 0 ? (
            <EmptyState
              icon={<Award className="h-5 w-5" />}
              title="No performance locks (>60%)"
              description="Students who score strictly above 60% in a mock test will appear here as permanently locked for that test."
            />
          ) : (
            <div className="overflow-hidden rounded-lg border border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-900">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-neutral-200 bg-neutral-50 text-neutral-500 dark:border-neutral-800 dark:bg-neutral-950">
                    <tr>
                      <th className="px-4 py-3 font-medium">Student</th>
                      <th className="px-4 py-3 font-medium">Mock Test</th>
                      <th className="px-4 py-3 font-medium">Best Qualifying Score</th>
                      <th className="px-4 py-3 font-medium">Percentage</th>
                      <th className="px-4 py-3 font-medium">Attempts Used</th>
                      <th className="px-4 py-3 font-medium">Lock Status</th>
                      <th className="px-4 py-3 font-medium">Lock Reason</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                    {pagedPerf.map((l) => {
                      const stu = typeof l.studentId === 'object' ? l.studentId : null;
                      const test = typeof l.testId === 'object' ? l.testId : null;
                      return (
                        <tr key={l._id} className="hover:bg-neutral-50/70 dark:hover:bg-neutral-800/40">
                          <td className="px-4 py-3">
                            <p className="font-medium text-neutral-900 dark:text-neutral-100">
                              {stu?.name || 'Student'}
                            </p>
                            <p className="text-[11px] text-neutral-500">{stu?.email}</p>
                          </td>
                          <td className="px-4 py-3">
                            <p className="font-medium">{test?.title || 'Test'}</p>
                            <p className="font-mono text-[11px] text-neutral-500">{test?.testCode}</p>
                          </td>
                          <td className="px-4 py-3 font-mono font-semibold">
                            {l.bestScore} / {l.maxScore}
                          </td>
                          <td className="px-4 py-3 font-mono font-semibold text-emerald-600 dark:text-emerald-400">
                            {l.percentage}%
                          </td>
                          <td className="px-4 py-3 font-mono">{l.attemptsUsed}</td>
                          <td className="px-4 py-3">
                            <Badge variant="amber">Locked – Score Above 60%</Badge>
                          </td>
                          <td className="px-4 py-3 text-neutral-600 dark:text-neutral-400">
                            <p>{l.lockReason === 'SCORE_ABOVE_60' ? 'Scored strictly above 60%' : l.lockReason}</p>
                            <p className="text-[11px] text-neutral-400">{formatDateTime(l.lockedAt)}</p>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <Pagination
                page={page}
                limit={limit}
                total={filteredPerf.length}
                onPageChange={setPage}
                itemLabel="performance locks"
              />
            </div>
          )
        ) : filteredViolations.length === 0 ? (
          <EmptyState
            icon={<ShieldAlert className="h-5 w-5" />}
            title="No violations logged"
            description="Security events will appear here whenever a student triggers a lockdown rule."
          />
        ) : (
          <div className="overflow-hidden rounded-lg border border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-900">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-neutral-200 bg-neutral-50 text-neutral-500 dark:border-neutral-800 dark:bg-neutral-950">
                  <tr>
                    <th className="px-4 py-3 font-medium">Time</th>
                    <th className="px-4 py-3 font-medium">Student</th>
                    <th className="px-4 py-3 font-medium">Test</th>
                    <th className="px-4 py-3 font-medium">Type</th>
                    <th className="px-4 py-3 font-medium">Action</th>
                    <th className="px-4 py-3 font-medium">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                  {pagedViolations.map((v) => {
                    const stu = typeof v.studentId === 'object' ? v.studentId : null;
                    const test = typeof v.testId === 'object' ? v.testId : null;
                    return (
                      <tr key={v._id}>
                        <td className="px-4 py-2.5 text-neutral-500 whitespace-nowrap">
                          {formatDateTime(v.occurredAt)}
                        </td>
                        <td className="px-4 py-2.5 font-medium">{stu?.name || 'Student'}</td>
                        <td className="px-4 py-2.5">{test?.title || 'Test'}</td>
                        <td className="px-4 py-2.5 font-mono text-[11px]">{v.type}</td>
                        <td className="px-4 py-2.5">
                          <Badge variant={statusToVariant(v.actionTaken)}>{v.actionTaken}</Badge>
                        </td>
                        <td className="px-4 py-2.5 text-neutral-500">{v.details}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <Pagination
              page={page}
              limit={limit}
              total={filteredViolations.length}
              onPageChange={setPage}
              itemLabel="violations"
            />
          </div>
        )}
      </div>

      {/* Confirm Unlock / Cancel / Terminate */}
      <ConfirmDialog
        open={Boolean(confirmAction)}
        danger={confirmAction?.type !== 'unlock'}
        loading={processing}
        title={
          confirmAction?.type === 'unlock'
            ? 'Unlock Student Attempt'
            : confirmAction?.type === 'cancel'
            ? 'Cancel Attempt'
            : 'Permanently Terminate Attempt'
        }
        description={
          confirmAction?.type === 'unlock'
            ? `Unlocking ${confirmAction.attempt.attemptCode} will restore ${formatCountdown(
                confirmAction.attempt.remainingSeconds
              )} remaining time and page ${confirmAction.attempt.currentPage}.`
            : `Are you sure you want to ${confirmAction?.type} attempt ${confirmAction?.attempt.attemptCode}? The student will not be able to resume.`
        }
        confirmLabel={
          confirmAction?.type === 'unlock'
            ? 'Unlock & Restore'
            : confirmAction?.type === 'cancel'
            ? 'Cancel Attempt'
            : 'Terminate'
        }
        onConfirm={executeAction}
        onCancel={() => setConfirmAction(null)}
      />

      {/* Attempt Detail Modal */}
      {detailModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-neutral-950/50 p-4">
          <div className="max-h-[90vh] flex flex-col w-full max-w-xl rounded-lg border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-neutral-900">
            <div className="flex items-center justify-between border-b border-neutral-200 pb-3 dark:border-neutral-800">
              <div>
                <h3 className="text-sm font-semibold">
                  Attempt {detailModal.attempt.attemptCode} — Violation History
                </h3>
                <p className="text-xs text-neutral-500">
                  Page {detailModal.attempt.currentPage} · Remaining{' '}
                  {formatCountdown(detailModal.attempt.remainingSeconds)}
                </p>
              </div>
              <button
                onClick={() => setDetailModal(null)}
                className="rounded border border-neutral-200 px-2.5 py-1 text-xs dark:border-neutral-700"
              >
                Close
              </button>
            </div>
            <div className="mt-3 max-h-72 overflow-y-auto divide-y divide-neutral-100 dark:divide-neutral-800 text-xs">
              {detailModal.violations.length === 0 ? (
                <p className="py-6 text-center text-neutral-400">No violations recorded.</p>
              ) : (
                detailModal.violations.map((v) => (
                  <div key={v._id} className="py-2.5 flex items-start justify-between gap-3">
                    <div>
                      <p className="font-mono font-medium text-neutral-900 dark:text-neutral-100">
                        {v.type}
                      </p>
                      <p className="text-neutral-500">{v.details}</p>
                      <p className="text-[11px] text-neutral-400">{formatDateTime(v.occurredAt)}</p>
                    </div>
                    <Badge variant={statusToVariant(v.actionTaken)}>{v.actionTaken}</Badge>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </AdminLayout>
  );
}
