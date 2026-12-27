import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  CheckCircle2,
  Clock,
  FileCheck2,
  FileEdit,
  FilePlus2,
  FileText,
  Lock,
  Users
} from 'lucide-react';
import { AdminLayout } from '../../components/layout/AdminLayout';
import { Badge, statusToVariant } from '../../components/ui/Badge';
import { CardSkeleton, TableSkeleton } from '../../components/ui/Skeleton';
import { api } from '../../services/api';
import { AdminDashboardData } from '../../types';
import { formatDateTime } from '../../utils/format';

export function AdminDashboardPage() {
  const [data, setData] = useState<AdminDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    api
      .get<AdminDashboardData>('/api/admin/dashboard')
      .then(setData)
      .catch((e) => setError(e.message || 'Failed to load dashboard'))
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return (
      <AdminLayout title="Dashboard">
        <div className="space-y-6">
          <CardSkeleton count={8} />
          <TableSkeleton rows={5} />
        </div>
      </AdminLayout>
    );
  }

  if (error || !data) {
    return (
      <AdminLayout title="Dashboard">
        <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/50 dark:text-red-300">
          {error || 'Unable to load dashboard metrics.'}
        </div>
      </AdminLayout>
    );
  }

  const kpis = [
    { label: 'Total Students', value: data.stats.totalStudents, icon: <Users className="h-4 w-4 text-neutral-500" /> },
    { label: 'Total Mock Tests', value: data.stats.totalTests, icon: <FileText className="h-4 w-4 text-neutral-500" /> },
    { label: 'Published Tests', value: data.stats.publishedTests, icon: <FileCheck2 className="h-4 w-4 text-emerald-600" /> },
    { label: 'Draft Tests', value: data.stats.draftTests, icon: <FileEdit className="h-4 w-4 text-neutral-500" /> },
    { label: 'Active Attempts', value: data.stats.activeTests, icon: <Activity className="h-4 w-4 text-brand-600" /> },
    { label: 'Completed', value: data.stats.completedAttempts, icon: <CheckCircle2 className="h-4 w-4 text-emerald-600" /> },
    { label: 'Locked Attempts', value: data.stats.lockedAttempts, icon: <Lock className="h-4 w-4 text-red-600" /> },
    { label: "Today's Activity", value: data.stats.todayActivityCount, icon: <Clock className="h-4 w-4 text-brand-600" /> }
  ];

  const maxParticipation = Math.max(1, ...data.charts.participation.map((p) => p.attempts));
  const maxMonthly = Math.max(1, ...data.charts.monthlyActivity.map((m) => m.count));

  return (
    <AdminLayout title="Dashboard">
      <div className="space-y-6">
        {/* Top Action Bar */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-neutral-900 dark:text-neutral-100">
              Platform Overview
            </h2>
            <p className="text-xs text-neutral-500 dark:text-neutral-400">
              Real-time examination metrics, participation trends, and security status.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Link
              to="/admin/monitor"
              className="inline-flex items-center gap-1.5 rounded-md border border-neutral-200 bg-white px-3 py-1.5 text-xs font-medium text-neutral-700 hover:bg-neutral-50 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-200"
            >
              <Activity className="h-3.5 w-3.5 text-brand-600" />
              Live Monitor
            </Link>
            <Link
              to="/admin/upload"
              className="inline-flex items-center gap-1.5 rounded-md bg-brand-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-brand-700"
            >
              <FilePlus2 className="h-3.5 w-3.5" />
              Upload PDF Test
            </Link>
          </div>
        </div>

        {/* KPI Grid */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {kpis.map((kpi) => (
            <div
              key={kpi.label}
              className="rounded-lg border border-neutral-200 bg-white p-4 shadow-2xs dark:border-neutral-800 dark:bg-neutral-900"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-neutral-500 dark:text-neutral-400">
                  {kpi.label}
                </span>
                {kpi.icon}
              </div>
              <p className="mt-2 text-2xl font-semibold tracking-tight text-neutral-900 dark:text-neutral-100">
                {kpi.value}
              </p>
            </div>
          ))}
        </div>

        {/* Charts Row */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {/* Test Participation Chart */}
          <div className="rounded-lg border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-neutral-900">
            <h3 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
              Test Participation
            </h3>
            <p className="text-xs text-neutral-500 dark:text-neutral-400">
              Attempts vs completed submissions across top mock tests
            </p>
            <div className="mt-4 space-y-3">
              {data.charts.participation.length === 0 ? (
                <p className="py-6 text-center text-xs text-neutral-400">No attempt data yet.</p>
              ) : (
                data.charts.participation.map((item, idx) => (
                  <div key={idx} className="space-y-1">
                    <div className="flex justify-between text-xs">
                      <span className="truncate font-medium text-neutral-700 dark:text-neutral-300 pr-2">
                        {item.title}
                      </span>
                      <span className="shrink-0 font-mono text-neutral-500">
                        {item.completed}/{item.attempts}
                      </span>
                    </div>
                    <div className="h-2 w-full rounded-full bg-neutral-100 dark:bg-neutral-800 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-brand-500"
                        style={{ width: `${(item.attempts / maxParticipation) * 100}%` }}
                      />
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Monthly Activity & Status */}
          <div className="rounded-lg border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-neutral-900">
            <h3 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
              Monthly Test Activity
            </h3>
            <p className="text-xs text-neutral-500 dark:text-neutral-400">
              Attempt volume over recent months
            </p>
            <div className="mt-4 flex items-end gap-3 h-36 pt-4">
              {data.charts.monthlyActivity.length === 0 ? (
                <p className="w-full text-center text-xs text-neutral-400 self-center">
                  No monthly activity recorded yet.
                </p>
              ) : (
                data.charts.monthlyActivity.map((m) => (
                  <div key={m.label} className="flex-1 flex flex-col items-center gap-1.5 h-full justify-end">
                    <span className="text-[10px] font-mono text-neutral-500">{m.count}</span>
                    <div
                      className="w-full max-w-[36px] rounded-t bg-brand-500/90 transition-all"
                      style={{ height: `${Math.max(8, (m.count / maxMonthly) * 100)}%` }}
                    />
                    <span className="text-[10px] text-neutral-500">{m.label}</span>
                  </div>
                ))
              )}
            </div>
            {data.charts.statusBreakdown.length > 0 && (
              <div className="mt-4 flex flex-wrap gap-2 border-t border-neutral-100 pt-3 dark:border-neutral-800">
                {data.charts.statusBreakdown.map((s) => (
                  <Badge key={s.status} variant={statusToVariant(s.status)}>
                    {s.status.replace('_', ' ')}: {s.count}
                  </Badge>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Tables Row */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {/* Recent Test Activity */}
          <div className="rounded-lg border border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-900 overflow-hidden">
            <div className="border-b border-neutral-200 px-4 py-3 dark:border-neutral-800">
              <h3 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
                Recent Test Activity
              </h3>
            </div>
            <div className="divide-y divide-neutral-100 dark:divide-neutral-800">
              {data.recentActivity.length === 0 ? (
                <p className="p-6 text-center text-xs text-neutral-400">No recent attempts.</p>
              ) : (
                data.recentActivity.map((act) => {
                  const student = typeof act.studentId === 'object' ? act.studentId : null;
                  const test = typeof act.testId === 'object' ? act.testId : null;
                  return (
                    <div key={act._id} className="flex items-center justify-between px-4 py-2.5 text-xs">
                      <div className="min-w-0 pr-3">
                        <p className="truncate font-medium text-neutral-900 dark:text-neutral-100">
                          {student?.name || 'Student'} — {test?.title || 'Mock Test'}
                        </p>
                        <p className="text-[11px] text-neutral-500">
                          {act.attemptCode} · {formatDateTime(act.updatedAt)}
                        </p>
                      </div>
                      <Badge variant={statusToVariant(act.status)}>{act.status.replace('_', ' ')}</Badge>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Recent Registrations */}
          <div className="rounded-lg border border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-900 overflow-hidden">
            <div className="border-b border-neutral-200 px-4 py-3 dark:border-neutral-800">
              <h3 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
                Recent Student Registrations
              </h3>
            </div>
            <div className="divide-y divide-neutral-100 dark:divide-neutral-800">
              {data.recentRegistrations.length === 0 ? (
                <p className="p-6 text-center text-xs text-neutral-400">No students registered yet.</p>
              ) : (
                data.recentRegistrations.map((stu) => (
                  <div key={stu._id} className="flex items-center justify-between px-4 py-2.5 text-xs">
                    <div className="min-w-0 pr-3">
                      <p className="truncate font-medium text-neutral-900 dark:text-neutral-100">
                        {stu.name}
                      </p>
                      <p className="truncate text-[11px] text-neutral-500">{stu.email}</p>
                    </div>
                    <span className="font-mono text-[11px] text-neutral-500">{stu.studentCode || '—'}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </AdminLayout>
  );
}
