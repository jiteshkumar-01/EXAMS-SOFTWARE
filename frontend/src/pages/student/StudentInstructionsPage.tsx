import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  Clock,
  FileText,
  Layers,
  Lock,
  Play,
  ShieldAlert,
  ShieldCheck
} from 'lucide-react';
import { StudentLayout } from '../../components/layout/StudentLayout';
import { CardSkeleton } from '../../components/ui/Skeleton';
import { useToast } from '../../contexts/ToastContext';
import { api, ApiError, verifyAndRefreshSession } from '../../services/api';
import { MockTest, TestAttempt } from '../../types';

export function StudentInstructionsPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { toast } = useToast();

  const [test, setTest] = useState<MockTest | null>(null);
  const [attempts, setAttempts] = useState<TestAttempt[]>([]);
  const [attemptsUsed, setAttemptsUsed] = useState(0);
  const [attemptsRemaining, setAttemptsRemaining] = useState(0);
  const [maxAttempts, setMaxAttempts] = useState(1);
  const [performanceLock, setPerformanceLock] = useState<MockTest['performanceLock']>(null);
  const [isAvailableNow, setIsAvailableNow] = useState(false);
  const [loading, setLoading] = useState(true);
  const [accepted, setAccepted] = useState(false);
  const [starting, setStarting] = useState(false);

  useEffect(() => {
    if (!id) return;
    api
      .get<{
        test: MockTest;
        attempts: TestAttempt[];
        attemptsUsed?: number;
        attemptsRemaining?: number;
        maxAttempts?: number;
        performanceLock?: MockTest['performanceLock'];
        isAvailableNow: boolean;
      }>(`/api/student/tests/${id}`)
      .then((res) => {
        setTest(res.test);
        setAttempts(res.attempts);
        const maxAtt = res.maxAttempts ?? res.test.maxAttempts ?? 1;
        const used = res.attemptsUsed ?? res.attempts.length;
        setMaxAttempts(maxAtt);
        setAttemptsUsed(used);
        setPerformanceLock(res.performanceLock || null);
        setAttemptsRemaining(res.performanceLock ? 0 : (res.attemptsRemaining ?? Math.max(0, maxAtt - used)));
        setIsAvailableNow(res.isAvailableNow);
      })
      .catch((err) => {
        toast('error', 'Error', err instanceof ApiError ? err.message : 'Unable to load test');
        navigate('/student');
      })
      .finally(() => setLoading(false));
  }, [id, navigate, toast]);

  const activeAttempt = attempts.find((a) => a.status === 'in_progress' || a.status === 'locked');

  const handleStartTest = async () => {
    if (!test || !accepted) return;
    setStarting(true);
    try {
      const authed = await verifyAndRefreshSession();
      if (!authed) {
        toast('error', 'Session Expired', 'Your session has expired. Please log in again before starting the exam.');
        navigate(`/login?redirect=${encodeURIComponent(`/student/tests/${test._id}/instructions`)}`);
        setStarting(false);
        return;
      }

      // Request fullscreen on user gesture
      if (test.securityPolicy.requireFullscreen && document.documentElement.requestFullscreen) {
        await document.documentElement.requestFullscreen().catch(() => {});
      }
      if (activeAttempt) {
        navigate(`/student/exam/${activeAttempt._id}`);
        return;
      }
      const res = await api.post<{ attempt: TestAttempt }>(`/api/student/tests/${test._id}/start`);
      navigate(`/student/exam/${res.attempt._id}`);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        toast('error', 'Authentication Required', 'Please log in again before starting the exam.');
        navigate(`/login?redirect=${encodeURIComponent(`/student/tests/${test._id}/instructions`)}`);
      } else {
        toast('error', 'Cannot start test', err instanceof ApiError ? err.message : 'Error');
      }
      setStarting(false);
    }
  };

  if (loading || !test) {
    return (
      <StudentLayout title="Examination Instructions">
        <CardSkeleton count={4} />
      </StudentLayout>
    );
  }

  const totalQuestions = test.examConfig?.totalQuestions || 0;
  const totalMarks = test.examConfig?.totalMarks || 0;
  const sections = test.examConfig?.sections || [];
  const isPerformanceLocked = Boolean(performanceLock?.locked);
  const attemptsExhausted = !isPerformanceLocked && attemptsRemaining <= 0 && !activeAttempt;

  return (
    <StudentLayout title="Pre-Exam Instructions">
      <div className="max-w-4xl mx-auto space-y-5">
        <button
          onClick={() => navigate('/student')}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-neutral-600 hover:text-neutral-900 dark:text-neutral-400"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Student Dashboard
        </button>

        {/* Exam Header Card */}
        <div className="rounded-lg border border-neutral-200 bg-white p-5 shadow-2xs dark:border-neutral-800 dark:bg-neutral-900">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <span className="rounded bg-brand-50 px-2 py-0.5 text-[11px] font-semibold text-brand-700 dark:bg-brand-950/60 dark:text-brand-300">
                {test.subject} · {test.testCode}
              </span>
              <h1 className="mt-2 text-xl font-semibold text-neutral-900 dark:text-neutral-100">
                {test.title}
              </h1>
              {test.description && (
                <p className="mt-1 text-xs text-neutral-500">{test.description}</p>
              )}
            </div>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-5 border-t border-neutral-100 pt-4 text-xs dark:border-neutral-800">
            <div className="rounded-md bg-neutral-50 p-2.5 dark:bg-neutral-950">
              <span className="flex items-center gap-1 text-neutral-500">
                <BookOpen className="h-3.5 w-3.5" /> Questions
              </span>
              <span className="mt-1 block text-base font-semibold">{totalQuestions}</span>
            </div>
            <div className="rounded-md bg-neutral-50 p-2.5 dark:bg-neutral-950">
              <span className="flex items-center gap-1 text-neutral-500">
                <FileText className="h-3.5 w-3.5" /> Total Marks
              </span>
              <span className="mt-1 block text-base font-semibold">{totalMarks}</span>
            </div>
            <div className="rounded-md bg-neutral-50 p-2.5 dark:bg-neutral-950">
              <span className="flex items-center gap-1 text-neutral-500">
                <Clock className="h-3.5 w-3.5" /> Duration
              </span>
              <span className="mt-1 block text-base font-semibold">{test.durationMinutes} min</span>
            </div>
            <div className="rounded-md bg-neutral-50 p-2.5 dark:bg-neutral-950">
              <span className="flex items-center gap-1 text-neutral-500">
                <Layers className="h-3.5 w-3.5" /> Sections
              </span>
              <span className="mt-1 block text-base font-semibold">{Math.max(1, sections.length)}</span>
            </div>
            <div className="rounded-md bg-neutral-50 p-2.5 dark:bg-neutral-950">
              <span className="text-neutral-500 block">Marking Scheme</span>
              <span className="mt-1 block font-semibold text-emerald-600">
                +{test.examConfig?.marksPerCorrect ?? 2}{' '}
                <span className="text-red-500">
                  / -{test.examConfig?.negativeMarksPerWrong ?? 0.5}
                </span>
              </span>
            </div>
          </div>

          {/* Attempt Tracking Banner */}
          <div className="mt-3 grid grid-cols-3 gap-2 rounded-md border border-neutral-200 bg-neutral-50 p-3 text-xs dark:border-neutral-800 dark:bg-neutral-950">
            <div>
              <span className="block text-[11px] text-neutral-500">Maximum Attempts</span>
              <span className="mt-0.5 block font-mono text-sm font-semibold text-neutral-900 dark:text-neutral-100">
                {maxAttempts}
              </span>
            </div>
            <div>
              <span className="block text-[11px] text-neutral-500">Attempts Used</span>
              <span className="mt-0.5 block font-mono text-sm font-semibold text-neutral-900 dark:text-neutral-100">
                {attemptsUsed}
              </span>
            </div>
            <div>
              <span className="block text-[11px] text-neutral-500">Attempts Remaining</span>
              <span
                className={`mt-0.5 block font-mono text-sm font-semibold ${
                  attemptsRemaining > 0
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-red-600 dark:text-red-400'
                }`}
              >
                {attemptsRemaining}
              </span>
            </div>
          </div>
        </div>

        {/* General & Custom Instructions */}
        <div className="rounded-lg border border-neutral-200 bg-white p-5 space-y-4 dark:border-neutral-800 dark:bg-neutral-900">
          <h2 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
            1. General Examination Instructions
          </h2>
          <ol className="list-decimal pl-5 space-y-1.5 text-xs leading-relaxed text-neutral-700 dark:text-neutral-300">
            <li>Read all instructions carefully before starting the examination.</li>
            <li>The examination contains multiple-choice questions across {Math.max(1, sections.length)} section(s).</li>
            <li>Each question has four selectable options (A, B, C, D).</li>
            <li>Select the most appropriate answer and click <strong>Save &amp; Next</strong>.</li>
            <li>Use the Question Palette on the right to navigate directly to any question.</li>
            <li>You can change or clear your saved answers at any time before final submission.</li>
            <li>You can mark questions for review to revisit them later.</li>
            <li>Unattempted questions receive {test.examConfig?.unattemptedMarks ?? 0} marks; incorrect answers deduct {test.examConfig?.negativeMarksPerWrong ?? 0} marks.</li>
            <li>The examination will automatically submit when the server countdown timer reaches zero.</li>
            <li>Do not refresh, close, or navigate away from the examination window.</li>
          </ol>

          {(test.instructions || test.customInstructions) && (
            <div className="rounded-md border border-brand-200 bg-brand-50/50 p-3.5 text-xs dark:border-brand-900/40 dark:bg-brand-950/30">
              <p className="font-semibold text-brand-800 dark:text-brand-300">
                Test-Specific Instructions
              </p>
              <p className="mt-1 whitespace-pre-line text-neutral-700 dark:text-neutral-300">
                {test.customInstructions || test.instructions}
              </p>
            </div>
          )}
        </div>

        {/* Question Status Legend */}
        <div className="rounded-lg border border-neutral-200 bg-white p-5 space-y-3 dark:border-neutral-800 dark:bg-neutral-900">
          <h2 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
            2. Question Status Palette Legend
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3 text-xs">
            <div className="flex items-center gap-2.5">
              <span className="h-6 w-6 rounded bg-emerald-600 text-white flex items-center justify-center font-semibold">1</span>
              <span>Answered</span>
            </div>
            <div className="flex items-center gap-2.5">
              <span className="h-6 w-6 rounded bg-red-500 text-white flex items-center justify-center font-semibold">2</span>
              <span>Not Answered</span>
            </div>
            <div className="flex items-center gap-2.5">
              <span className="h-6 w-6 rounded border border-neutral-300 bg-neutral-100 text-neutral-700 flex items-center justify-center font-semibold dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-300">3</span>
              <span>Not Visited</span>
            </div>
            <div className="flex items-center gap-2.5">
              <span className="h-6 w-6 rounded bg-purple-600 text-white flex items-center justify-center font-semibold">4</span>
              <span>Marked for Review</span>
            </div>
            <div className="flex items-center gap-2.5 sm:col-span-2">
              <span className="relative h-6 w-6 rounded bg-emerald-600 text-white flex items-center justify-center font-semibold">
                5
                <span className="absolute -top-1 -right-1 h-2.5 w-2.5 rounded-full bg-purple-500 border border-white" />
              </span>
              <span>Answered and Marked for Review</span>
            </div>
          </div>
        </div>

        {/* Security Instructions */}
        <div className="rounded-lg border border-red-200 bg-red-50/50 p-5 space-y-2.5 dark:border-red-900/50 dark:bg-red-950/30">
          <div className="flex items-center gap-2 text-red-700 dark:text-red-300">
            <ShieldAlert className="h-4 w-4" />
            <h2 className="text-sm font-semibold">3. Examination Security &amp; Lockdown Rules</h2>
          </div>
          <ul className="list-disc pl-5 space-y-1 text-xs text-red-800 dark:text-red-300">
            <li>Fullscreen mode is mandatory during the entire examination.</li>
            <li>Switching browser tabs or minimizing the window is strictly prohibited.</li>
            <li>Exiting fullscreen or using browser back navigation is restricted.</li>
            <li>Any serious security violation will automatically <strong>LOCK</strong> your examination.</li>
            <li>Only an authorized administrator can review and unlock a locked attempt.</li>
          </ul>
        </div>

        {/* Confirmation & Start Button */}
        <div className="rounded-lg border border-neutral-200 bg-white p-5 space-y-4 dark:border-neutral-800 dark:bg-neutral-900">
          <label className="flex items-start gap-3 cursor-pointer text-xs">
            <input
              type="checkbox"
              checked={accepted}
              onChange={(e) => setAccepted(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-neutral-300 text-brand-600 focus:ring-brand-500"
            />
            <span className="font-medium text-neutral-800 dark:text-neutral-200">
              I have read and understood all examination instructions and agree to follow the examination rules.
            </span>
          </label>

          {!isAvailableNow && !activeAttempt && (
            <div className="flex items-center gap-2 text-xs text-amber-700 dark:text-amber-300">
              <AlertTriangle className="h-4 w-4" />
              This test is not currently within its active availability window.
            </div>
          )}

          {isPerformanceLocked && performanceLock && (
            <div className="rounded-md border border-amber-300 bg-amber-50 p-4 text-xs text-amber-900 space-y-2 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
              <div className="flex items-center gap-2 font-semibold text-sm">
                <Lock className="h-4 w-4 text-amber-600 shrink-0" />
                Mock Test Locked
              </div>
              <p>
                You have scored more than 60% in this mock test. As per the examination policy, this
                mock test is now locked for you and cannot be attempted again.
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1 text-[11px]">
                <div>
                  <span className="text-neutral-500 block">Mock Test</span>
                  <span className="font-semibold">{test.title}</span>
                </div>
                <div>
                  <span className="text-neutral-500 block">Final Percentage</span>
                  <span className="font-mono font-semibold">{performanceLock.percentage}%</span>
                </div>
                <div>
                  <span className="text-neutral-500 block">Total Marks</span>
                  <span className="font-mono font-semibold">
                    {performanceLock.bestScore} / {performanceLock.maxScore}
                  </span>
                </div>
                <div>
                  <span className="text-neutral-500 block">Lock Status</span>
                  <span className="font-semibold">Locked – Score Above 60%</span>
                </div>
              </div>
            </div>
          )}

          {attemptsExhausted && (
            <div className="flex items-center gap-2 rounded-md border border-red-200 bg-red-50 p-3 text-xs text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              Maximum attempts ({maxAttempts}/{maxAttempts}) reached for this mock test. You can review your completed scorecards from Attempt History.
            </div>
          )}

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2">
            <span className="flex items-center gap-1.5 text-[11px] text-neutral-500">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
              Timer starts only when you click Start Mock Test
            </span>
            {!isPerformanceLocked && (
              <button
                type="button"
                disabled={!accepted || starting || attemptsExhausted || (!isAvailableNow && !activeAttempt)}
                onClick={handleStartTest}
                className="inline-flex w-full sm:w-auto items-center justify-center gap-2 rounded-md bg-brand-600 px-6 py-2.5 text-sm font-semibold text-white hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-45"
              >
                <Play className="h-4 w-4" />
                {starting
                  ? 'Starting Exam...'
                  : attemptsExhausted
                  ? 'Maximum Attempts Reached'
                  : activeAttempt
                  ? 'Resume Examination'
                  : attemptsUsed > 0 && attemptsRemaining > 0
                  ? `Start Mock Test (${attemptsRemaining} Attempt${attemptsRemaining > 1 ? 's' : ''} Remaining)`
                  : 'Start Mock Test'}
              </button>
            )}
          </div>
        </div>
      </div>
    </StudentLayout>
  );
}
