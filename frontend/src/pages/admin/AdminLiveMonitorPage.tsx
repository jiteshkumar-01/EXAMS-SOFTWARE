import { useEffect, useMemo, useState } from 'react';
import { io } from 'socket.io-client';
import { Activity, Lock, Maximize2, Radio, ShieldAlert } from 'lucide-react';
import { AdminLayout } from '../../components/layout/AdminLayout';
import { Badge, statusToVariant } from '../../components/ui/Badge';
import { EmptyState } from '../../components/ui/EmptyState';
import { DEFAULT_PAGE_SIZE, Pagination } from '../../components/ui/Pagination';
import { api } from '../../services/api';
import { TestAttempt } from '../../types';
import { formatCountdown } from '../../utils/format';

interface LiveSessionRow {
  attemptId: string;
  attemptCode: string;
  studentName: string;
  studentEmail?: string;
  testTitle: string;
  currentPage: number;
  totalPages?: number;
  fullscreenActive: boolean;
  remainingSeconds: number;
  status: string;
}

interface LiveEvent {
  id: string;
  message: string;
  time: string;
  kind: 'info' | 'warning' | 'danger' | 'success';
}

export function AdminLiveMonitorPage() {
  const [sessions, setSessions] = useState<Map<string, LiveSessionRow>>(new Map());
  const [events, setEvents] = useState<LiveEvent[]>([]);
  const [connected, setConnected] = useState(false);
  const [page, setPage] = useState(1);
  const limit = DEFAULT_PAGE_SIZE;

  useEffect(() => {
    // Load initial active & locked attempts
    api
      .get<TestAttempt[]>('/api/admin/attempts?status=in_progress')
      .then((list) => {
        const map = new Map<string, LiveSessionRow>();
        for (const a of list) {
          const stu = typeof a.studentId === 'object' ? a.studentId : null;
          const test = typeof a.testId === 'object' ? a.testId : null;
          map.set(a._id, {
            attemptId: a._id,
            attemptCode: a.attemptCode,
            studentName: stu?.name || 'Student',
            studentEmail: stu?.email,
            testTitle: test?.title || 'Mock Test',
            currentPage: a.currentPage,
            totalPages: test?.pdf?.pageCount,
            fullscreenActive: a.fullscreenActive,
            remainingSeconds: a.liveRemainingSeconds ?? a.remainingSeconds,
            status: a.status
          });
        }
        setSessions(map);
      })
      .catch(() => {});

    const socket = io('/', { withCredentials: true });
    socket.on('connect', () => setConnected(true));
    socket.on('disconnect', () => setConnected(false));

    const pushEvent = (message: string, kind: LiveEvent['kind']) => {
      setEvents((prev) => [
        { id: `${Date.now()}-${Math.random()}`, message, time: new Date().toLocaleTimeString(), kind },
        ...prev.slice(0, 29)
      ]);
    };

    socket.on('attempt:started', (p) => {
      setSessions((prev) => {
        const next = new Map(prev);
        next.set(p.attemptId, {
          attemptId: p.attemptId,
          attemptCode: p.attemptCode,
          studentName: p.studentName,
          studentEmail: p.studentEmail,
          testTitle: p.testTitle,
          currentPage: p.currentPage || 1,
          fullscreenActive: false,
          remainingSeconds: p.remainingSeconds,
          status: 'in_progress'
        });
        return next;
      });
      pushEvent(`${p.studentName} started ${p.testTitle}`, 'info');
    });

    socket.on('attempt:heartbeat', (p) => {
      setSessions((prev) => {
        const next = new Map(prev);
        const existing = next.get(p.attemptId);
        next.set(p.attemptId, {
          attemptId: p.attemptId,
          attemptCode: p.attemptCode,
          studentName: p.studentName || existing?.studentName || 'Student',
          studentEmail: existing?.studentEmail,
          testTitle: p.testTitle || existing?.testTitle || 'Mock Test',
          currentPage: p.currentPage,
          totalPages: p.totalPages,
          fullscreenActive: p.fullscreenActive,
          remainingSeconds: p.remainingSeconds,
          status: p.status
        });
        return next;
      });
    });

    socket.on('attempt:violation', (p) => {
      pushEvent(`${p.studentName} triggered ${p.type} (${p.actionTaken})`, 'warning');
    });

    socket.on('attempt:locked', (p) => {
      setSessions((prev) => {
        const next = new Map(prev);
        const row = next.get(p.attemptId);
        if (row) {
          next.set(p.attemptId, {
            ...row,
            status: 'locked',
            remainingSeconds: p.remainingSeconds,
            fullscreenActive: false
          });
        }
        return next;
      });
      pushEvent(`Attempt ${p.attemptCode} LOCKED: ${p.lockReason}`, 'danger');
    });

    socket.on('attempt:unlocked', (p) => {
      setSessions((prev) => {
        const next = new Map(prev);
        const row = next.get(p.attemptId);
        if (row) {
          next.set(p.attemptId, {
            ...row,
            status: 'in_progress',
            remainingSeconds: p.remainingSeconds
          });
        }
        return next;
      });
      pushEvent(`Attempt ${p.attemptCode} unlocked by admin`, 'success');
    });

    socket.on('attempt:submitted', (p) => {
      setSessions((prev) => {
        const next = new Map(prev);
        next.delete(p.attemptId);
        return next;
      });
      pushEvent(
        `Attempt ${p.attemptCode} ${p.autoSubmitted ? 'auto-submitted (time expired)' : 'submitted'}`,
        'success'
      );
    });

    socket.on('attempt:cancelled', (p) => {
      setSessions((prev) => {
        const next = new Map(prev);
        next.delete(p.attemptId);
        return next;
      });
      pushEvent(`Attempt ${p.attemptId} ${p.status}`, 'warning');
    });

    // Tick local display countdowns every second for smooth UI
    const ticker = setInterval(() => {
      setSessions((prev) => {
        const next = new Map(prev);
        for (const [id, row] of next.entries()) {
          if (row.status === 'in_progress' && row.remainingSeconds > 0) {
            next.set(id, { ...row, remainingSeconds: row.remainingSeconds - 1 });
          }
        }
        return next;
      });
    }, 1000);

    return () => {
      clearInterval(ticker);
      socket.disconnect();
    };
  }, []);

  const rows = Array.from(sessions.values());
  const pagedRows = useMemo(
    () => rows.slice((page - 1) * limit, page * limit),
    [rows, page, limit]
  );

  return (
    <AdminLayout title="Live Examination Monitor">
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-lg font-semibold text-neutral-900 dark:text-neutral-100">
              Real-Time Proctoring Feed
            </h2>
            <p className="text-xs text-neutral-500">
              Live Socket.IO telemetry for active examinees, PDF page progress, and security alerts.
            </p>
          </div>
          <div className="flex items-center gap-1.5 rounded-full border border-neutral-200 bg-white px-3 py-1 text-xs dark:border-neutral-800 dark:bg-neutral-900">
            <Radio className={`h-3.5 w-3.5 ${connected ? 'text-emerald-500 animate-pulse' : 'text-neutral-400'}`} />
            <span>{connected ? 'Live Connected' : 'Connecting...'}</span>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <div className="lg:col-span-2">
            {rows.length === 0 ? (
              <EmptyState
                icon={<Activity className="h-5 w-5" />}
                title="No students currently in an exam"
                description="Active student exam sessions will appear here automatically in real time."
              />
            ) : (
              <div className="overflow-x-auto rounded-lg border border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-900">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-neutral-200 bg-neutral-50 text-neutral-500 dark:border-neutral-800 dark:bg-neutral-950">
                    <tr>
                      <th className="px-4 py-3 font-medium">Student</th>
                      <th className="px-4 py-3 font-medium">Test</th>
                      <th className="px-4 py-3 font-medium">Page</th>
                      <th className="px-4 py-3 font-medium">Fullscreen</th>
                      <th className="px-4 py-3 font-medium">Remaining</th>
                      <th className="px-4 py-3 font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                    {pagedRows.map((r) => (
                      <tr key={r.attemptId}>
                        <td className="px-4 py-3">
                          <p className="font-medium">{r.studentName}</p>
                          <p className="font-mono text-[11px] text-neutral-500">{r.attemptCode}</p>
                        </td>
                        <td className="px-4 py-3">{r.testTitle}</td>
                        <td className="px-4 py-3 font-mono">
                          {r.currentPage}
                          {r.totalPages ? ` / ${r.totalPages}` : ''}
                        </td>
                        <td className="px-4 py-3">
                          {r.fullscreenActive ? (
                            <span className="inline-flex items-center gap-1 text-emerald-600">
                              <Maximize2 className="h-3 w-3" /> Active
                            </span>
                          ) : (
                            <span className="text-amber-600">Windowed</span>
                          )}
                        </td>
                        <td className="px-4 py-3 font-mono font-semibold">
                          {formatCountdown(r.remainingSeconds)}
                        </td>
                        <td className="px-4 py-3">
                          <Badge variant={statusToVariant(r.status)}>{r.status.replace('_', ' ')}</Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <Pagination
                  page={page}
                  limit={limit}
                  total={rows.length}
                  onPageChange={setPage}
                  itemLabel="active sessions"
                />
              </div>
            )}
          </div>

          {/* Live Security Event Log */}
          <div className="rounded-lg border border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-900">
            <div className="flex items-center gap-2 border-b border-neutral-200 px-4 py-3 dark:border-neutral-800">
              <ShieldAlert className="h-4 w-4 text-brand-600" />
              <h3 className="text-xs font-semibold uppercase tracking-wider">Live Event Stream</h3>
            </div>
            <div className="p-3 space-y-2 max-h-96 overflow-y-auto text-xs">
              {events.length === 0 ? (
                <p className="py-8 text-center text-neutral-400">Waiting for live events...</p>
              ) : (
                events.map((ev) => (
                  <div
                    key={ev.id}
                    className="rounded border border-neutral-100 bg-neutral-50 p-2.5 dark:border-neutral-800 dark:bg-neutral-950"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-medium text-neutral-800 dark:text-neutral-200">
                        {ev.kind === 'danger' && <Lock className="inline h-3 w-3 text-red-600 mr-1" />}
                        {ev.message}
                      </span>
                    </div>
                    <span className="mt-1 block text-[10px] text-neutral-400">{ev.time}</span>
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
