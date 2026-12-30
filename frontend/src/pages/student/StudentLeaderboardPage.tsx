import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Medal, Search, Trophy } from 'lucide-react';
import { StudentLayout } from '../../components/layout/StudentLayout';
import { EmptyState } from '../../components/ui/EmptyState';
import { TableSkeleton } from '../../components/ui/Skeleton';
import { api, ApiError } from '../../services/api';
import { formatCountdown } from '../../utils/format';

interface LeaderboardRow {
  rank: number;
  studentId: string;
  attemptId: string;
  displayName: string;
  totalScore: number;
  maxScore: number;
  accuracyPercent: number;
  correct: number;
  incorrect: number;
  durationUsedSeconds: number;
  isCurrentUser: boolean;
}

interface LeaderboardResponse {
  test: { _id: string; title: string; testCode: string; totalMarks: number };
  myEntry: LeaderboardRow | null;
  myPercentile: number | null;
  totalRanked: number;
  totalFiltered: number;
  page: number;
  limit: number;
  entries: LeaderboardRow[];
}

export function StudentLeaderboardPage() {
  const { id } = useParams<{ id: string }>();
  const [data, setData] = useState<LeaderboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  const loadLeaderboard = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(page), limit: '20' });
      if (search.trim()) params.set('search', search.trim());
      const res = await api.get<LeaderboardResponse>(
        `/api/student/tests/${id}/leaderboard?${params.toString()}`
      );
      setData(res);
      setError('');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to load leaderboard.');
    } finally {
      setLoading(false);
    }
  }, [id, page, search]);

  useEffect(() => {
    loadLeaderboard();
  }, [loadLeaderboard]);

  return (
    <StudentLayout title="Examination Leaderboard">
      <div className="space-y-5">
        <div className="flex items-center justify-between">
          <Link
            to="/student/history"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-neutral-600 hover:text-neutral-900 dark:text-neutral-400"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Attempt History
          </Link>
          {data && <span className="font-mono text-xs text-neutral-500">{data.test.testCode}</span>}
        </div>

        {error ? (
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-5 text-xs text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/40 dark:text-amber-300">
            {error}
          </div>
        ) : loading && !data ? (
          <TableSkeleton rows={6} />
        ) : data ? (
          <>
            <div className="rounded-lg border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-neutral-900">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h2 className="text-base font-semibold">{data.test.title} — Rankings</h2>
                  <p className="text-xs text-neutral-500">
                    {data.totalRanked} ranked participant(s) · Competition ranking by score, accuracy, and time
                  </p>
                </div>
                {data.myEntry && (
                  <div className="flex items-center gap-4 rounded-md border border-brand-200 bg-brand-50/70 px-4 py-2.5 text-xs dark:border-brand-900 dark:bg-brand-950/30">
                    <div>
                      <span className="text-neutral-500 block">My Rank</span>
                      <span className="text-lg font-bold text-brand-700 dark:text-brand-300">
                        #{data.myEntry.rank}
                      </span>
                    </div>
                    <div>
                      <span className="text-neutral-500 block">Percentile</span>
                      <span className="text-lg font-bold">{data.myPercentile ?? 100}%</span>
                    </div>
                    <div>
                      <span className="text-neutral-500 block">Score</span>
                      <span className="text-lg font-bold">
                        {data.myEntry.totalScore}/{data.myEntry.maxScore}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="relative w-full sm:max-w-xs flex-1">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-neutral-400" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(1);
                  }}
                  placeholder="Search participant..."
                  className="w-full rounded-md border border-neutral-200 bg-white py-1.5 pl-9 pr-3 text-xs dark:border-neutral-800 dark:bg-neutral-900"
                />
              </div>
            </div>

            {data.entries.length === 0 ? (
              <EmptyState
                icon={<Trophy className="h-5 w-5" />}
                title="No ranked participants yet"
                description="Completed and evaluated attempts will appear on the leaderboard."
              />
            ) : (
              <div className="overflow-x-auto rounded-lg border border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-900">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-neutral-200 bg-neutral-50 text-neutral-500 dark:border-neutral-800 dark:bg-neutral-950">
                    <tr>
                      <th className="px-4 py-3 font-medium">Rank</th>
                      <th className="px-4 py-3 font-medium">Candidate</th>
                      <th className="px-4 py-3 font-medium">Score</th>
                      <th className="px-4 py-3 font-medium">Accuracy</th>
                      <th className="px-4 py-3 font-medium">Correct</th>
                      <th className="px-4 py-3 font-medium">Time Taken</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                    {data.entries.map((row) => (
                      <tr
                        key={row.attemptId}
                        className={
                          row.isCurrentUser
                            ? 'bg-brand-50/60 font-medium dark:bg-brand-950/30'
                            : 'hover:bg-neutral-50/60 dark:hover:bg-neutral-800/40'
                        }
                      >
                        <td className="px-4 py-3 font-mono font-semibold">
                          {row.rank <= 3 ? (
                            <span className="inline-flex items-center gap-1 text-brand-600">
                              <Medal className="h-3.5 w-3.5" /> #{row.rank}
                            </span>
                          ) : (
                            `#${row.rank}`
                          )}
                        </td>
                        <td className="px-4 py-3">
                          {row.displayName}
                          {row.isCurrentUser && (
                            <span className="ml-2 rounded bg-brand-600 px-1.5 py-0.5 text-[10px] text-white">
                              You
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 font-mono font-semibold">
                          {row.totalScore} / {row.maxScore}
                        </td>
                        <td className="px-4 py-3">{row.accuracyPercent}%</td>
                        <td className="px-4 py-3 text-emerald-600">{row.correct}</td>
                        <td className="px-4 py-3 font-mono">
                          {formatCountdown(row.durationUsedSeconds)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {data.totalFiltered > data.limit && (
              <div className="flex justify-end gap-2 text-xs">
                <button
                  disabled={page <= 1}
                  onClick={() => setPage((p) => p - 1)}
                  className="rounded border border-neutral-200 px-3 py-1 disabled:opacity-40 dark:border-neutral-800"
                >
                  Previous
                </button>
                <span className="py-1 font-mono">Page {page}</span>
                <button
                  disabled={page * data.limit >= data.totalFiltered}
                  onClick={() => setPage((p) => p + 1)}
                  className="rounded border border-neutral-200 px-3 py-1 disabled:opacity-40 dark:border-neutral-800"
                >
                  Next
                </button>
              </div>
            )}
          </>
        ) : null}
      </div>
    </StudentLayout>
  );
}
