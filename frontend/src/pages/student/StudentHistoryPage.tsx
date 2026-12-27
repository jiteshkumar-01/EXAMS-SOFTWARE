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
        <div className="overflow-x-auto rounded-lg border border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-900">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-neutral-200 bg-neutral-50 text-neutral-500 dark:border-neutral-800 dark:bg-neutral-950">
              <tr>
                <th className="px-4 py-3 font-medium">Attempt</th>
                <th className="px-4 py-3 font-medium">Mock Test</th>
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
                return (
                  <tr key={a._id}>
                    <td className="px-4 py-3 font-mono text-[11px]">{a.attemptCode}</td>
                    <td className="px-4 py-3">
                      <p className="font-medium">{test?.title || 'Mock Test'}</p>
                      <p className="text-[11px] text-neutral-500">{test?.subject}</p>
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
      )}
    </StudentLayout>
  );
}
