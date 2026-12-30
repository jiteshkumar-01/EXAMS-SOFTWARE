import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { History } from 'lucide-react';
import { StudentLayout } from '../../components/layout/StudentLayout';
import { Badge, statusToVariant } from '../../components/ui/Badge';
import { EmptyState } from '../../components/ui/EmptyState';
import { TableSkeleton } from '../../components/ui/Skeleton';
import { api } from '../../services/api';
import { TestAttempt } from '../../types';
import { formatCountdown, formatDateTime } from '../../utils/format';

export function StudentHistoryPage() {
  const [attempts, setAttempts] = useState<TestAttempt[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api
      .get<TestAttempt[]>('/api/student/attempts')
      .then(setAttempts)
      .finally(() => setLoading(false));
  }, []);

  return (
    <StudentLayout title="Attempt History">
      {loading ? (
        <TableSkeleton rows={5} />
      ) : attempts.length === 0 ? (
        <EmptyState
          icon={<History className="h-5 w-5" />}
          title="No attempts recorded"
          description="Start a mock test from your dashboard to see your attempt history here."
          action={
            <Link
              to="/student"
              className="rounded-md bg-brand-600 px-3.5 py-1.5 text-xs font-medium text-white"
            >
              Browse Mock Tests
            </Link>
          }
        />
      ) : (
        <>
          {/* Mobile Card View */}
          <div className="space-y-3 md:hidden">
            {attempts.map((a) => {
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
              {attempts.map((a) => {
                const test = typeof a.testId === 'object' ? a.testId : null;
                const maxAtt = a.attemptSummary?.maxAttempts ?? test?.maxAttempts ?? 1;
                const usedAtt = a.attemptSummary?.attemptsUsed ?? a.attemptNumber;
                const remAtt = a.attemptSummary?.attemptsRemaining ?? Math.max(0, maxAtt - usedAtt);
                return (
                  <tr key={a._id}>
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
        </>
      )}
    </StudentLayout>
  );
}
