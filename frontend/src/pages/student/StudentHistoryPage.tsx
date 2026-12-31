import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { History, Search } from 'lucide-react';
import { StudentLayout } from '../../components/layout/StudentLayout';
import { Badge, statusToVariant } from '../../components/ui/Badge';
import { EmptyState } from '../../components/ui/EmptyState';
import { DEFAULT_PAGE_SIZE, Pagination } from '../../components/ui/Pagination';
import { TableSkeleton } from '../../components/ui/Skeleton';
import { api } from '../../services/api';
import { TestAttempt } from '../../types';
import { formatCountdown, formatDateTime } from '../../utils/format';

export function StudentHistoryPage() {
  const [attempts, setAttempts] = useState<TestAttempt[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [page, setPage] = useState(1);

  useEffect(() => {
    api
      .get<TestAttempt[]>('/api/student/attempts')
      .then(setAttempts)
      .finally(() => setLoading(false));
  }, []);

  const filteredAttempts = useMemo(() => {
    return attempts.filter((a) => {
      if (statusFilter !== 'all' && a.status !== statusFilter) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        const test = typeof a.testId === 'object' ? a.testId : null;
        return (
          (test?.title || '').toLowerCase().includes(q) ||
          (test?.subject || '').toLowerCase().includes(q) ||
          a.attemptCode.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [attempts, search, statusFilter]);

  useEffect(() => {
    setPage(1);
  }, [search, statusFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredAttempts.length / DEFAULT_PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginatedAttempts = useMemo(() => {
    const start = (safePage - 1) * DEFAULT_PAGE_SIZE;
    return filteredAttempts.slice(start, start + DEFAULT_PAGE_SIZE);
  }, [filteredAttempts, safePage]);

  return (
    <StudentLayout title="Attempt History">
      {loading ? (
        <TableSkeleton rows={5} />
      ) : attempts.length === 0 ? (
        <EmptyState
          icon={<History className="h-5 w-5" />}
          title="No attempts recorded"
          description="Start a mock test from the Mock Tests page to see your attempt history here."
          action={
            <Link
              to="/student/tests"
              className="rounded-md bg-brand-600 px-3.5 py-1.5 text-xs font-medium text-white"
            >
              Browse Mock Tests
            </Link>
          }
        />
      ) : (
        <div className="space-y-4 min-w-0">
          {/* Search & Status Filter */}
          <div className="flex flex-col sm:flex-row gap-2.5">
            <div className="relative flex-1 max-w-md">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-neutral-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by test title, subject, or attempt code..."
                className="w-full rounded-md border border-neutral-200 bg-white py-2 pl-9 pr-3 text-xs sm:text-sm dark:border-neutral-800 dark:bg-neutral-900"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Filter by attempt status"
              className="rounded-md border border-neutral-200 bg-white px-3 py-2 text-xs sm:text-sm dark:border-neutral-800 dark:bg-neutral-900"
            >
              <option value="all">All Statuses</option>
              <option value="completed">Completed</option>
              <option value="in_progress">In Progress</option>
              <option value="locked">Locked</option>
            </select>
          </div>

          {filteredAttempts.length === 0 ? (
            <EmptyState
              icon={<History className="h-5 w-5" />}
              title="No matching attempts"
              description="Try clearing your search or status filter."
            />
          ) : (
            <>
              {/* Mobile Card View */}
              <div className="space-y-3 md:hidden">
                {paginatedAttempts.map((a) => {
                  const test = typeof a.testId === 'object' ? a.testId : null;
                  const maxAtt = a.attemptSummary?.maxAttempts ?? test?.maxAttempts ?? 1;
                  const usedAtt = a.attemptSummary?.attemptsUsed ?? a.attemptNumber;
                  const remAtt = a.attemptSummary?.attemptsRemaining ?? Math.max(0, maxAtt - usedAtt);
                  return (
                    <div
                      key={a._id}
                      className="rounded-lg border border-neutral-200 bg-white p-4 space-y-3 dark:border-neutral-800 dark:bg-neutral-900"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-neutral-900 dark:text-neutral-100">
                            {test?.title || 'Mock Test'}
                          </p>
                          <p className="text-[11px] text-neutral-500">
                            {test?.subject} · <span className="font-mono">{a.attemptCode}</span>
                          </p>
                        </div>
                        <Badge variant={statusToVariant(a.status)}>{a.status.replace('_', ' ')}</Badge>
                      </div>

                      <div className="grid grid-cols-2 gap-2 border-t border-neutral-100 pt-2.5 text-[11px] text-neutral-500 dark:border-neutral-800">
                        <div>
                          <span className="block text-[10px]">Attempts</span>
                          <span className="font-mono font-semibold text-neutral-900 dark:text-neutral-100">
                            #{a.attemptNumber}/{maxAtt} ({remAtt} left)
                          </span>
                        </div>
                        <div>
                          <span className="block text-[10px]">Duration Used</span>
                          <span className="font-mono font-semibold text-neutral-900 dark:text-neutral-100">
                            {formatCountdown(a.durationUsedSeconds)}
                          </span>
                        </div>
                        <div className="col-span-2">
                          <span>Started: {formatDateTime(a.startedAt)}</span>
                        </div>
                      </div>

                      {['in_progress', 'locked'].includes(a.status) && (
                        <Link
                          to={`/student/exam/${a._id}`}
                          className="block w-full rounded-md bg-brand-600 py-2 text-center text-xs font-medium text-white hover:bg-brand-700"
                        >
                          {a.status === 'locked' ? 'View Lock Status' : 'Resume Examination'}
                        </Link>
                      )}
                      {a.status === 'completed' && (
                        <Link
                          to={`/student/results/${a._id}`}
                          className="block w-full rounded-md border border-neutral-200 py-2 text-center text-xs font-medium hover:bg-neutral-50 dark:border-neutral-700 dark:hover:bg-neutral-800"
                        >
                          View Scorecard
                        </Link>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Desktop Table View */}
              <div className="hidden md:block overflow-x-auto rounded-lg border border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-900">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-neutral-200 bg-neutral-50 text-neutral-500 dark:border-neutral-800 dark:bg-neutral-950">
                    <tr>
                      <th className="px-4 py-3 font-medium">Attempt</th>
                      <th className="px-4 py-3 font-medium">Mock Test</th>
                      <th className="px-4 py-3 font-medium">Attempts</th>
                      <th className="px-4 py-3 font-medium">Started</th>
                      <th className="px-4 py-3 font-medium">Duration Used</th>
                      <th className="px-4 py-3 font-medium">Violations</th>
                      <th className="px-4 py-3 font-medium">Status</th>
                      <th className="px-4 py-3 font-medium text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                    {paginatedAttempts.map((a) => {
                      const test = typeof a.testId === 'object' ? a.testId : null;
                      const maxAtt = a.attemptSummary?.maxAttempts ?? test?.maxAttempts ?? 1;
                      const usedAtt = a.attemptSummary?.attemptsUsed ?? a.attemptNumber;
                      const remAtt = a.attemptSummary?.attemptsRemaining ?? Math.max(0, maxAtt - usedAtt);
                      return (
                        <tr key={a._id} className="hover:bg-neutral-50/60 dark:hover:bg-neutral-800/40">
                          <td className="px-4 py-3 font-mono text-[11px]">{a.attemptCode}</td>
                          <td className="px-4 py-3">
                            <p className="font-medium">{test?.title || 'Mock Test'}</p>
                            <p className="text-[11px] text-neutral-500">{test?.subject}</p>
                          </td>
                          <td className="px-4 py-3 text-[11px]">
                            <span className="font-mono font-semibold text-neutral-900 dark:text-neutral-100">
                              #{a.attemptNumber} of {maxAtt}
                            </span>
                            <span className="block text-neutral-500">
                              {usedAtt} used · {remAtt} left
                            </span>
                          </td>
                          <td className="px-4 py-3 text-neutral-500">{formatDateTime(a.startedAt)}</td>
                          <td className="px-4 py-3 font-mono">{formatCountdown(a.durationUsedSeconds)}</td>
                          <td className="px-4 py-3">{a.violationCount}</td>
                          <td className="px-4 py-3">
                            <Badge variant={statusToVariant(a.status)}>{a.status.replace('_', ' ')}</Badge>
                          </td>
                          <td className="px-4 py-3 text-right">
                            {['in_progress', 'locked'].includes(a.status) && (
                              <Link
                                to={`/student/exam/${a._id}`}
                                className="rounded bg-brand-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-brand-700"
                              >
                                {a.status === 'locked' ? 'View Status' : 'Resume'}
                              </Link>
                            )}
                            {a.status === 'completed' && (
                              <Link
                                to={`/student/results/${a._id}`}
                                className="rounded border border-neutral-200 px-2.5 py-1 text-[11px] font-medium hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800"
                              >
                                View Scorecard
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
                page={safePage}
                limit={DEFAULT_PAGE_SIZE}
                total={filteredAttempts.length}
                onPageChange={setPage}
                itemLabel="attempts"
                className="rounded-lg border border-neutral-200 dark:border-neutral-800"
              />
            </>
          )}
        </div>
      )}
    </StudentLayout>
  );
}
