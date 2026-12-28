import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Award,
  BarChart3,
  BookOpen,
  Calendar,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  FileCheck2,
  KeyRound,
  Mail,
  Save,
  ShieldCheck,
  Target,
  TrendingUp,
  User as UserIcon,
  XCircle
} from 'lucide-react';
import { StudentLayout } from '../../components/layout/StudentLayout';
import { Badge } from '../../components/ui/Badge';
import { CardSkeleton } from '../../components/ui/Skeleton';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import { api, ApiError } from '../../services/api';
import { User } from '../../types';
import { formatDate, formatDuration } from '../../utils/format';

interface ProfileResponse {
  user: User;
  performance: {
    totalAttempts: number;
    evaluatedAttempts: number;
    averageScore: number | null;
    highestScore: number | null;
    averageAccuracy: number | null;
    totalCorrect: number;
    totalIncorrect: number;
    totalStudyTimeSeconds: number;
    bestAttempt: {
      attemptId: string;
      attemptCode: string;
      testTitle: string;
      subject: string;
      totalScore: number;
      maxScore: number;
      accuracyPercent: number;
      submittedAt?: string;
    } | null;
    recentAttempts: Array<{
      attemptId: string;
      attemptCode: string;
      testTitle: string;
      subject: string;
      hasAnswerKey: boolean;
      totalScore: number;
      maxScore: number;
      accuracyPercent: number;
      correct: number;
      incorrect: number;
      durationUsedSeconds: number;
      submittedAt: string;
    }>;
    subjectWise: Array<{
      section: string;
      totalQuestions: number;
      attempted: number;
      correct: number;
      incorrect: number;
      score: number;
      maxScore: number;
      accuracyPercent: number;
    }>;
  };
}

function formatStudyTime(totalSeconds: number): string {
  if (!totalSeconds || totalSeconds <= 0) return '0m';
  const hrs = Math.floor(totalSeconds / 3600);
  const mins = Math.floor((totalSeconds % 3600) / 60);
  if (hrs > 0) return `${hrs}h ${mins}m`;
  return `${mins}m`;
}

export function StudentProfilePage() {
  const { refreshUser } = useAuth();
  const { toast } = useToast();

  const [profile, setProfile] = useState<ProfileResponse | null>(null);
  const [loading, setLoading] = useState(true);

  // Personal info form
  const [name, setName] = useState('');
  const [targetExam, setTargetExam] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);

  // Password form
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);

  // Graph hover
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const loadProfile = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get<ProfileResponse>('/api/student/profile');
      setProfile(res);
      setName(res.user.name || '');
      setTargetExam(res.user.targetExam || '');
    } catch (err) {
      toast('error', 'Failed to load profile', err instanceof ApiError ? err.message : 'Error');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadProfile();
  }, [loadProfile]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (name.trim().length < 2) {
      toast('error', 'Validation Error', 'Full name must be at least 2 characters.');
      return;
    }
    setSavingProfile(true);
    try {
      const updated = await api.put<User>('/api/student/profile', {
        name: name.trim(),
        targetExam: targetExam.trim()
      });
      setProfile((prev) => (prev ? { ...prev, user: updated } : prev));
      await refreshUser();
      toast('success', 'Profile updated successfully');
    } catch (err) {
      toast('error', 'Update failed', err instanceof ApiError ? err.message : 'Error');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 8) {
      toast('error', 'Invalid Password', 'New password must be at least 8 characters long.');
      return;
    }
    if (newPassword !== confirmPassword) {
      toast('error', 'Password Mismatch', 'New password and confirmation do not match.');
      return;
    }
    setSavingPassword(true);
    try {
      await api.post('/api/auth/change-password', { currentPassword, newPassword });
      toast('success', 'Password updated successfully');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err) {
      toast('error', 'Password update failed', err instanceof ApiError ? err.message : 'Error');
    } finally {
      setSavingPassword(false);
    }
  };

  const chartPoints = useMemo(() => {
    const attempts = [...(profile?.performance.recentAttempts || [])]
      .filter((a) => a.hasAnswerKey && a.maxScore > 0)
      .reverse();
    return attempts.map((a) => ({
      ...a,
      percent: Math.max(0, Math.min(100, Math.round((a.totalScore / a.maxScore) * 100)))
    }));
  }, [profile]);

  if (loading || !profile) {
    return (
      <StudentLayout title="Student Profile">
        <CardSkeleton count={4} />
      </StudentLayout>
    );
  }

  const { user, performance } = profile;
  const initials = user.name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((n) => n[0].toUpperCase())
    .join('') || 'S';

  return (
    <StudentLayout title="Student Profile">
      <div className="space-y-6">
        {/* Profile Header */}
        <div className="rounded-xl border border-neutral-200 bg-white p-5 sm:p-6 dark:border-neutral-800 dark:bg-neutral-900">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-4">
              <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-xl bg-brand-600 text-xl font-bold text-white shadow-sm">
                {initials}
              </div>
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-lg font-bold text-neutral-900 dark:text-neutral-100">
                    {user.name}
                  </h2>
                  <Badge variant={user.isActive ? 'green' : 'red'}>
                    {user.isActive ? 'Active Account' : 'Inactive'}
                  </Badge>
                  {user.targetExam && (
                    <Badge variant="amber">
                      <Target className="mr-1 inline h-3 w-3" />
                      {user.targetExam}
                    </Badge>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-neutral-500 dark:text-neutral-400">
                  <span className="inline-flex items-center gap-1">
                    <Mail className="h-3.5 w-3.5" />
                    {user.email}
                  </span>
                  {user.studentCode && (
                    <span className="inline-flex items-center gap-1 font-mono">
                      <ShieldCheck className="h-3.5 w-3.5 text-brand-600" />
                      {user.studentCode}
                    </span>
                  )}
                  {user.createdAt && (
                    <span className="inline-flex items-center gap-1">
                      <Calendar className="h-3.5 w-3.5" />
                      Joined {formatDate(user.createdAt)}
                    </span>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Performance Overview */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
              Performance Overview
            </h3>
            <span className="text-xs text-neutral-500">
              Computed from {performance.totalAttempts} completed mock test(s)
            </span>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
            <div className="rounded-lg border border-neutral-200 bg-white p-3.5 dark:border-neutral-800 dark:bg-neutral-900">
              <span className="flex items-center gap-1 text-[11px] text-neutral-500">
                <FileCheck2 className="h-3.5 w-3.5 text-brand-600" />
                Tests Attempted
              </span>
              <p className="mt-1.5 text-xl font-bold">{performance.totalAttempts}</p>
            </div>
            <div className="rounded-lg border border-neutral-200 bg-white p-3.5 dark:border-neutral-800 dark:bg-neutral-900">
              <span className="flex items-center gap-1 text-[11px] text-neutral-500">
                <TrendingUp className="h-3.5 w-3.5 text-brand-600" />
                Average Score
              </span>
              <p className="mt-1.5 text-xl font-bold">
                {performance.averageScore !== null ? performance.averageScore : '—'}
              </p>
            </div>
            <div className="rounded-lg border border-brand-200 bg-brand-50/50 p-3.5 dark:border-brand-900 dark:bg-brand-950/30">
              <span className="flex items-center gap-1 text-[11px] text-brand-700 dark:text-brand-300">
                <Award className="h-3.5 w-3.5" />
                Highest Score
              </span>
              <p className="mt-1.5 text-xl font-bold">
                {performance.highestScore !== null ? performance.highestScore : '—'}
              </p>
            </div>
            <div className="rounded-lg border border-neutral-200 bg-white p-3.5 dark:border-neutral-800 dark:bg-neutral-900">
              <span className="flex items-center gap-1 text-[11px] text-neutral-500">
                <BarChart3 className="h-3.5 w-3.5 text-brand-600" />
                Avg Accuracy
              </span>
              <p className="mt-1.5 text-xl font-bold">
                {performance.averageAccuracy !== null ? `${performance.averageAccuracy}%` : '—'}
              </p>
            </div>
            <div className="rounded-lg border border-neutral-200 bg-white p-3.5 dark:border-neutral-800 dark:bg-neutral-900">
              <span className="flex items-center gap-1 text-[11px] text-emerald-600">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Total Correct
              </span>
              <p className="mt-1.5 text-xl font-bold text-emerald-600">{performance.totalCorrect}</p>
            </div>
            <div className="rounded-lg border border-neutral-200 bg-white p-3.5 dark:border-neutral-800 dark:bg-neutral-900">
              <span className="flex items-center gap-1 text-[11px] text-red-600">
                <XCircle className="h-3.5 w-3.5" />
                Total Incorrect
              </span>
              <p className="mt-1.5 text-xl font-bold text-red-600">{performance.totalIncorrect}</p>
            </div>
            <div className="rounded-lg border border-neutral-200 bg-white p-3.5 dark:border-neutral-800 dark:bg-neutral-900 col-span-2 sm:col-span-1">
              <span className="flex items-center gap-1 text-[11px] text-neutral-500">
                <Clock className="h-3.5 w-3.5 text-brand-600" />
                Study Time
              </span>
              <p className="mt-1.5 text-xl font-bold">
                {formatStudyTime(performance.totalStudyTimeSeconds)}
              </p>
            </div>
          </div>
        </div>

        {/* Performance Graph + Best Performance */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <div className="lg:col-span-2 rounded-xl border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-neutral-900">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="text-sm font-semibold">Recent Score Trend</h3>
                <p className="text-[11px] text-neutral-500">
                  Percentage score across your most recent evaluated mock tests
                </p>
              </div>
              {hoveredIdx !== null && chartPoints[hoveredIdx] && (
                <div className="text-right text-xs">
                  <p className="font-semibold text-neutral-900 dark:text-neutral-100 truncate max-w-[200px]">
                    {chartPoints[hoveredIdx].testTitle}
                  </p>
                  <p className="font-mono text-brand-600">
                    {chartPoints[hoveredIdx].totalScore}/{chartPoints[hoveredIdx].maxScore} (
                    {chartPoints[hoveredIdx].percent}%)
                  </p>
                </div>
              )}
            </div>

            {chartPoints.length === 0 ? (
              <div className="flex h-48 items-center justify-center rounded-lg border border-dashed border-neutral-200 text-xs text-neutral-500 dark:border-neutral-800">
                Complete and evaluate mock tests to view your score progression graph.
              </div>
            ) : (
              <div className="space-y-2">
                <div className="relative h-52 w-full">
                  <svg viewBox="0 0 600 180" className="h-full w-full overflow-visible">
                    {/* Horizontal grid lines */}
                    {[0, 25, 50, 75, 100].map((tick) => {
                      const y = 160 - (tick / 100) * 140;
                      return (
                        <g key={tick}>
                          <line
                            x1={36}
                            y1={y}
                            x2={590}
                            y2={y}
                            className="stroke-neutral-200 dark:stroke-neutral-800"
                            strokeDasharray="3 3"
                          />
                          <text
                            x={28}
                            y={y + 4}
                            textAnchor="end"
                            className="fill-neutral-400 text-[10px] font-mono"
                          >
                            {tick}%
                          </text>
                        </g>
                      );
                    })}

                    {/* Line path */}
                    {chartPoints.length > 1 && (
                      <polyline
                        fill="none"
                        stroke="#f97316"
                        strokeWidth={2.5}
                        strokeLinejoin="round"
                        strokeLinecap="round"
                        points={chartPoints
                          .map((pt, idx) => {
                            const x =
                              chartPoints.length === 1
                                ? 310
                                : 52 + (idx / (chartPoints.length - 1)) * 520;
                            const y = 160 - (pt.percent / 100) * 140;
                            return `${x},${y}`;
                          })
                          .join(' ')}
                      />
                    )}

                    {/* Points */}
                    {chartPoints.map((pt, idx) => {
                      const x =
                        chartPoints.length === 1
                          ? 310
                          : 52 + (idx / (chartPoints.length - 1)) * 520;
                      const y = 160 - (pt.percent / 100) * 140;
                      const active = hoveredIdx === idx;
                      return (
                        <g
                          key={pt.attemptId}
                          onMouseEnter={() => setHoveredIdx(idx)}
                          onMouseLeave={() => setHoveredIdx(null)}
                          className="cursor-pointer"
                        >
                          <circle
                            cx={x}
                            cy={y}
                            r={active ? 6 : 4.5}
                            className="fill-brand-600 stroke-white dark:stroke-neutral-900"
                            strokeWidth={2}
                          />
                          <text
                            x={x}
                            y={176}
                            textAnchor="middle"
                            className="fill-neutral-400 text-[9px] font-mono"
                          >
                            #{idx + 1}
                          </text>
                        </g>
                      );
                    })}
                  </svg>
                </div>
              </div>
            )}
          </div>

          {/* Best Performance Card */}
          <div className="rounded-xl border border-neutral-200 bg-white p-5 flex flex-col justify-between dark:border-neutral-800 dark:bg-neutral-900">
            <div>
              <div className="flex items-center gap-2 mb-3">
                <Award className="h-4 w-4 text-brand-600" />
                <h3 className="text-sm font-semibold">Best Performance</h3>
              </div>
              {performance.bestAttempt ? (
                <div className="space-y-3">
                  <div className="rounded-lg border border-brand-200 bg-brand-50/60 p-4 dark:border-brand-900 dark:bg-brand-950/30">
                    <p className="text-xs font-medium text-brand-700 dark:text-brand-300">
                      {performance.bestAttempt.subject}
                    </p>
                    <p className="mt-0.5 text-sm font-semibold text-neutral-900 dark:text-neutral-100">
                      {performance.bestAttempt.testTitle}
                    </p>
                    <div className="mt-3 flex items-baseline justify-between">
                      <span className="text-2xl font-bold font-mono text-neutral-900 dark:text-neutral-100">
                        {performance.bestAttempt.totalScore} / {performance.bestAttempt.maxScore}
                      </span>
                      <Badge variant="green">
                        {performance.bestAttempt.accuracyPercent}% Accuracy
                      </Badge>
                    </div>
                  </div>
                  <Link
                    to={`/student/results/${performance.bestAttempt.attemptId}`}
                    className="inline-flex w-full items-center justify-center rounded-md border border-neutral-200 px-3 py-2 text-xs font-medium hover:bg-neutral-50 dark:border-neutral-700 dark:hover:bg-neutral-800"
                  >
                    Open Best Scorecard
                  </Link>
                </div>
              ) : (
                <p className="text-xs text-neutral-500">
                  No evaluated mock tests yet. Your highest scoring test will appear here.
                </p>
              )}
            </div>
          </div>
        </div>

        {/* Subject-Wise Performance & Recent Attempts */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {/* Subject-Wise Performance */}
          <div className="rounded-xl border border-neutral-200 bg-white overflow-hidden dark:border-neutral-800 dark:bg-neutral-900">
            <div className="border-b border-neutral-200 px-5 py-3.5 dark:border-neutral-800">
              <h3 className="text-sm font-semibold flex items-center gap-2">
                <BookOpen className="h-4 w-4 text-brand-600" />
                Subject-Wise Performance
              </h3>
            </div>
            {performance.subjectWise.length === 0 ? (
              <p className="p-5 text-xs text-neutral-500">
                Section-wise performance will appear once you complete evaluated tests.
              </p>
            ) : (
              <div className="divide-y divide-neutral-100 dark:divide-neutral-800">
                {performance.subjectWise.map((sec) => (
                  <div key={sec.section} className="px-5 py-3 space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-neutral-900 dark:text-neutral-100">
                        {sec.section}
                      </span>
                      <span className="font-mono text-neutral-600 dark:text-neutral-400">
                        {sec.correct}/{sec.attempted} correct · {sec.accuracyPercent}% accuracy
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-neutral-100 dark:bg-neutral-800">
                      <div
                        className="h-full rounded-full bg-brand-600 transition-all"
                        style={{ width: `${Math.min(100, sec.accuracyPercent)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Recent Attempts */}
          <div className="rounded-xl border border-neutral-200 bg-white overflow-hidden dark:border-neutral-800 dark:bg-neutral-900">
            <div className="border-b border-neutral-200 px-5 py-3.5 flex items-center justify-between dark:border-neutral-800">
              <h3 className="text-sm font-semibold">Recent Attempts</h3>
              <Link to="/student/history" className="text-xs font-medium text-brand-600 hover:underline">
                View All
              </Link>
            </div>
            {performance.recentAttempts.length === 0 ? (
              <p className="p-5 text-xs text-neutral-500">No completed mock tests yet.</p>
            ) : (
              <div className="divide-y divide-neutral-100 dark:divide-neutral-800">
                {performance.recentAttempts.slice(0, 5).map((att) => (
                  <Link
                    key={att.attemptId}
                    to={`/student/results/${att.attemptId}`}
                    className="flex items-center justify-between px-5 py-3 text-xs hover:bg-neutral-50 dark:hover:bg-neutral-800/40"
                  >
                    <div className="min-w-0 pr-3">
                      <p className="truncate font-medium text-neutral-900 dark:text-neutral-100">
                        {att.testTitle}
                      </p>
                      <p className="text-[11px] text-neutral-500">
                        {att.subject} · {formatDuration(att.durationUsedSeconds)}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="font-mono font-semibold text-neutral-900 dark:text-neutral-100">
                        {att.hasAnswerKey ? `${att.totalScore}/${att.maxScore}` : 'Pending'}
                      </p>
                      {att.hasAnswerKey && (
                        <p className="text-[11px] text-emerald-600">{att.accuracyPercent}%</p>
                      )}
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Personal Information & Security */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {/* Personal Information */}
          <form
            onSubmit={handleSaveProfile}
            className="rounded-xl border border-neutral-200 bg-white p-5 space-y-4 dark:border-neutral-800 dark:bg-neutral-900"
          >
            <div className="flex items-center gap-2">
              <UserIcon className="h-4 w-4 text-brand-600" />
              <h3 className="text-sm font-semibold">Personal Information</h3>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 text-xs">
              <div className="sm:col-span-2">
                <label className="block font-medium">Full Name</label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={100}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="mt-1 w-full rounded-md border border-neutral-300 px-3 py-2 text-sm dark:border-neutral-700 dark:bg-neutral-950"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block font-medium">Target Examination</label>
                <input
                  type="text"
                  maxLength={100}
                  placeholder="e.g., SSC CGL 2027, RRB NTPC, Delhi Police"
                  value={targetExam}
                  onChange={(e) => setTargetExam(e.target.value)}
                  className="mt-1 w-full rounded-md border border-neutral-300 px-3 py-2 text-sm dark:border-neutral-700 dark:bg-neutral-950"
                />
              </div>

              <div>
                <label className="block font-medium text-neutral-500">Email (Protected)</label>
                <input
                  type="email"
                  disabled
                  value={user.email}
                  className="mt-1 w-full rounded-md border border-neutral-200 bg-neutral-100 px-3 py-2 text-sm text-neutral-500 dark:border-neutral-800 dark:bg-neutral-950/50"
                />
              </div>

              <div>
                <label className="block font-medium text-neutral-500">Student ID (Protected)</label>
                <input
                  type="text"
                  disabled
                  value={user.studentCode || '—'}
                  className="mt-1 w-full rounded-md border border-neutral-200 bg-neutral-100 px-3 py-2 font-mono text-sm text-neutral-500 dark:border-neutral-800 dark:bg-neutral-950/50"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={savingProfile}
              className="inline-flex items-center gap-1.5 rounded-md bg-brand-600 px-4 py-2 text-xs font-medium text-white hover:bg-brand-700 disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              {savingProfile ? 'Saving...' : 'Save Personal Info'}
            </button>
          </form>

          {/* Security Section */}
          <form
            onSubmit={handleChangePassword}
            className="rounded-xl border border-neutral-200 bg-white p-5 space-y-4 dark:border-neutral-800 dark:bg-neutral-900"
          >
            <div className="flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-brand-600" />
              <h3 className="text-sm font-semibold">Security &amp; Password</h3>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-medium">Current Password</label>
                <div className="relative mt-1">
                  <input
                    type={showCurrent ? 'text' : 'password'}
                    required
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    className="w-full rounded-md border border-neutral-300 px-3 py-2 pr-9 text-sm dark:border-neutral-700 dark:bg-neutral-950"
                  />
                  <button
                    type="button"
                    onClick={() => setShowCurrent((v) => !v)}
                    aria-label="Toggle current password visibility"
                    className="absolute right-2.5 top-2.5 text-neutral-400 hover:text-neutral-600"
                  >
                    {showCurrent ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block font-medium">New Password (min 8 characters)</label>
                <div className="relative mt-1">
                  <input
                    type={showNew ? 'text' : 'password'}
                    required
                    minLength={8}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className="w-full rounded-md border border-neutral-300 px-3 py-2 pr-9 text-sm dark:border-neutral-700 dark:bg-neutral-950"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNew((v) => !v)}
                    aria-label="Toggle new password visibility"
                    className="absolute right-2.5 top-2.5 text-neutral-400 hover:text-neutral-600"
                  >
                    {showNew ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block font-medium">Confirm New Password</label>
                <div className="relative mt-1">
                  <input
                    type={showConfirm ? 'text' : 'password'}
                    required
                    minLength={8}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className="w-full rounded-md border border-neutral-300 px-3 py-2 pr-9 text-sm dark:border-neutral-700 dark:bg-neutral-950"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirm((v) => !v)}
                    aria-label="Toggle confirm password visibility"
                    className="absolute right-2.5 top-2.5 text-neutral-400 hover:text-neutral-600"
                  >
                    {showConfirm ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                {confirmPassword && newPassword !== confirmPassword && (
                  <p className="mt-1 text-[11px] text-red-500">Passwords do not match.</p>
                )}
              </div>
            </div>

            <button
              type="submit"
              disabled={savingPassword}
              className="rounded-md bg-brand-600 px-4 py-2 text-xs font-medium text-white hover:bg-brand-700 disabled:opacity-50"
            >
              {savingPassword ? 'Updating...' : 'Update Password'}
            </button>
          </form>
        </div>
      </div>
    </StudentLayout>
  );
}
