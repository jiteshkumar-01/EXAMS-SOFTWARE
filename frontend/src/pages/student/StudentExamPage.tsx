import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { io } from 'socket.io-client';
import {
  AlertTriangle,
  Award,
  Bookmark,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Eraser,
  LayoutGrid,
  Lock,
  Maximize2,
  Minimize2,
  RefreshCw,
  Send,
  ShieldCheck,
  X
} from 'lucide-react';
import { Badge } from '../../components/ui/Badge';
import { PdfQuestionCrop } from '../../components/ui/PdfQuestionCrop';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import { api, ApiError, verifyAndRefreshSession } from '../../services/api';
import { AnswerOption, AttemptResponse, MockTest, Question, TestAttempt } from '../../types';
import { formatCountdown, normalizeDevanagariText } from '../../utils/format';

export function StudentExamPage() {
  const { id: attemptId } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user, login } = useAuth();
  const { toast } = useToast();

  const [attempt, setAttempt] = useState<TestAttempt | null>(null);
  const [test, setTest] = useState<MockTest | null>(null);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [activeSection, setActiveSection] = useState<string>('');
  const [sectionCursor, setSectionCursor] = useState<Record<string, number>>({});
  const [responses, setResponses] = useState<Map<string, AttemptResponse>>(new Map());
  const [selectedOption, setSelectedOption] = useState<AnswerOption | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [mobilePaletteOpen, setMobilePaletteOpen] = useState(false);

  // Server-synced timer
  const [serverBaseSeconds, setServerBaseSeconds] = useState(0);
  const [syncTimeMs, setSyncTimeMs] = useState(Date.now());
  const [displaySeconds, setDisplaySeconds] = useState(0);

  // Security & lockdown
  const containerRef = useRef<HTMLDivElement>(null);
  const [isFullscreen, setIsFullscreen] = useState(Boolean(document.fullscreenElement));
  const fullscreenArmedRef = useRef(false);
  const lockingRef = useRef(false);
  const [submitOpen, setSubmitOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [reauthOpen, setReauthOpen] = useState(false);
  const [reauthEmail, setReauthEmail] = useState(user?.email || '');
  const [reauthPassword, setReauthPassword] = useState('');
  const [reauthLoading, setReauthLoading] = useState(false);
  const [reauthError, setReauthError] = useState('');
  const [pendingSubmitAfterReauth, setPendingSubmitAfterReauth] = useState(false);
  const backupKey = attemptId ? `mocktest_exam_backup_${attemptId}` : '';

  const saveLocalBackup = useCallback(
    (respMap: Map<string, AttemptResponse>) => {
      if (!backupKey) return;
      try {
        localStorage.setItem(backupKey, JSON.stringify(Array.from(respMap.values())));
      } catch {
        // Ignore storage quota errors
      }
    },
    [backupKey]
  );

  const syncClock = useCallback((remaining: number) => {
    setServerBaseSeconds(remaining);
    setSyncTimeMs(Date.now());
    setDisplaySeconds(remaining);
  }, []);

  const sections = useMemo(() => {
    const seen: string[] = [];
    for (const q of questions) {
      if (!seen.includes(q.section)) seen.push(q.section);
    }
    return seen;
  }, [questions]);

  const sectionQuestions = useMemo(() => {
    if (!activeSection) return questions;
    return questions.filter((q) => q.section === activeSection);
  }, [questions, activeSection]);

  const localIndex = sectionCursor[activeSection] ?? 0;
  const currentQuestion = sectionQuestions[localIndex] || sectionQuestions[0];

  const fetchAttemptState = useCallback(async () => {
    if (!attemptId) return;
    try {
      const res = await api.get<{
        attempt: TestAttempt;
        remainingSeconds: number;
        test: MockTest;
        questions: Question[];
      }>(`/api/student/attempts/${attemptId}`);
      setAttempt(res.attempt);
      setTest(res.test);
      const qList = res.questions || [];
      setQuestions(qList);

      const map = new Map<string, AttemptResponse>();
      for (const r of res.attempt.responses || []) {
        map.set(r.questionId, r);
      }
      // Restore any unsaved local backup answers (e.g., after network blip or browser refresh)
      if (backupKey && res.attempt.status === 'in_progress') {
        try {
          const raw = localStorage.getItem(backupKey);
          if (raw) {
            const localList = JSON.parse(raw) as AttemptResponse[];
            for (const lr of localList) {
              if (!lr?.questionId) continue;
              const serverR = map.get(lr.questionId);
              if (!serverR || (lr.selectedOption && !serverR.selectedOption)) {
                map.set(lr.questionId, lr);
              }
            }
          }
        } catch {
          // Ignore malformed local backup
        }
      }
      setResponses(map);

      if (qList.length > 0) {
        const globalIdx = Math.min(res.attempt.currentQuestionIndex || 0, qList.length - 1);
        const targetQ = qList[globalIdx];
        const sec = targetQ.section;
        const secList = qList.filter((q) => q.section === sec);
        const idxInSec = Math.max(
          0,
          secList.findIndex((q) => q._id === targetQ._id)
        );
        setActiveSection((prev) => prev || sec);
        setSectionCursor((prev) => ({ ...prev, [sec]: prev[sec] ?? idxInSec }));
        setSelectedOption(map.get(targetQ._id)?.selectedOption || null);
      }

      syncClock(res.remainingSeconds);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setReauthEmail((prev) => prev || user?.email || '');
        setReauthOpen(true);
      } else {
        setError(err instanceof ApiError ? err.message : 'Unable to load exam session.');
      }
    } finally {
      setLoading(false);
    }
  }, [attemptId, backupKey, syncClock, user?.email]);

  useEffect(() => {
    fetchAttemptState();
  }, [fetchAttemptState]);

  // Socket.IO listener for admin unlock/cancel
  useEffect(() => {
    if (!attemptId) return;
    const socket = io('/', { withCredentials: true });
    socket.on('attempt:state_changed', (payload) => {
      if (payload.attemptId !== attemptId) return;
      if (payload.status === 'in_progress') {
        toast('success', 'Exam Unlocked', 'An administrator unlocked your attempt. Resuming...');
        fetchAttemptState();
      } else if (['locked', 'completed', 'cancelled', 'terminated'].includes(payload.status)) {
        fetchAttemptState();
      }
    });
    return () => {
      socket.disconnect();
    };
  }, [attemptId, fetchAttemptState, toast]);

  // Sync selectedOption when switching questions or sections
  useEffect(() => {
    if (currentQuestion) {
      setSelectedOption(responses.get(currentQuestion._id)?.selectedOption || null);
    }
  }, [currentQuestion, responses]);

  // Local 1s timer tick
  useEffect(() => {
    if (!attempt || attempt.status !== 'in_progress') return;
    const timer = setInterval(() => {
      const elapsed = Math.floor((Date.now() - syncTimeMs) / 1000);
      const next = Math.max(0, serverBaseSeconds - elapsed);
      setDisplaySeconds(next);
      if (next <= 0) fetchAttemptState();
    }, 1000);
    return () => clearInterval(timer);
  }, [attempt, serverBaseSeconds, syncTimeMs, fetchAttemptState]);

  // Server heartbeat every 5s
  useEffect(() => {
    if (!attemptId || !attempt || attempt.status !== 'in_progress') return;
    const globalIdx = currentQuestion
      ? Math.max(0, questions.findIndex((q) => q._id === currentQuestion._id))
      : 0;
    const interval = setInterval(async () => {
      try {
        const res = await api.post<{
          status: string;
          remainingSeconds: number;
          autoSubmitted?: boolean;
        }>(`/api/student/attempts/${attemptId}/heartbeat`, {
          currentPage: globalIdx + 1,
          fullscreenActive: Boolean(document.fullscreenElement)
        });
        if (res.autoSubmitted || res.status !== 'in_progress') {
          fetchAttemptState();
        } else {
          syncClock(res.remainingSeconds);
        }
      } catch {
        // Ignore transient network hiccup
      }
    }, 5000);
    return () => clearInterval(interval);
  }, [attemptId, attempt, currentQuestion, questions, fetchAttemptState, syncClock]);

  const triggerViolation = useCallback(
    async (type: string, details: string) => {
      if (!attemptId || !attempt || attempt.status !== 'in_progress' || lockingRef.current) return;
      try {
        const res = await api.post<{
          status: string;
          locked: boolean;
          lockReason?: string;
          remainingSeconds: number;
        }>(`/api/student/attempts/${attemptId}/violation`, { type, details });

        if (res.locked) {
          lockingRef.current = true;
          if (document.fullscreenElement) {
            document.exitFullscreen().catch(() => {});
          }
          setAttempt((prev) =>
            prev
              ? {
                  ...prev,
                  status: 'locked',
                  lockReason: res.lockReason || details,
                  remainingSeconds: res.remainingSeconds
                }
              : prev
          );
          toast('error', 'Exam Locked', res.lockReason || details);
        } else if (type === 'WINDOW_BLUR') {
          toast('warning', 'Focus Warning', 'Do not leave the exam window. Repeated focus loss will lock your test.');
        }
      } catch {
        // Ignore
      }
    },
    [attemptId, attempt, toast]
  );

  useEffect(() => {
    if (!attempt || attempt.status !== 'in_progress') {
      lockingRef.current = false;
      fullscreenArmedRef.current = false;
      return;
    }

    const onVisibility = () => {
      if (document.hidden) {
        triggerViolation('TAB_SWITCH', 'Switched browser tab or minimized window');
      }
    };

    const onFullscreenChange = () => {
      const active = Boolean(document.fullscreenElement);
      setIsFullscreen(active);
      if (active) {
        fullscreenArmedRef.current = true;
      } else if (fullscreenArmedRef.current && test?.securityPolicy.lockOnFullscreenExit) {
        triggerViolation('FULLSCREEN_EXIT', 'Exited fullscreen examination mode');
      }
    };

    const onBlur = () => {
      if (!document.hidden) {
        triggerViolation('WINDOW_BLUR', 'Browser window lost focus');
      }
    };

    window.history.pushState(null, '', window.location.href);
    const onPopState = () => {
      window.history.pushState(null, '', window.location.href);
      triggerViolation('BACK_NAVIGATION', 'Attempted browser back navigation during exam');
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && ['c', 'x', 's', 'p', 'u'].includes(e.key.toLowerCase())) {
        e.preventDefault();
        triggerViolation('COPY_ATTEMPT', `Blocked shortcut Ctrl+${e.key.toUpperCase()}`);
      }
    };

    document.addEventListener('visibilitychange', onVisibility);
    document.addEventListener('fullscreenchange', onFullscreenChange);
    window.addEventListener('blur', onBlur);
    window.addEventListener('popstate', onPopState);
    window.addEventListener('keydown', onKeyDown);

    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('popstate', onPopState);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [attempt, test, triggerViolation]);

  const enterFullscreen = async () => {
    try {
      await (containerRef.current || document.documentElement).requestFullscreen();
      fullscreenArmedRef.current = true;
      setIsFullscreen(true);
    } catch {
      toast('warning', 'Fullscreen blocked', 'Please allow fullscreen in your browser.');
    }
  };

  const persistResponse = async (
    qId: string,
    option: AnswerOption | null,
    markedForReview: boolean,
    nextSection: string,
    nextLocalIdx: number
  ) => {
    if (!attemptId) return;
    setResponses((prev) => {
      const next = new Map(prev);
      next.set(qId, {
        questionId: qId,
        selectedOption: option,
        markedForReview,
        visited: true
      });
      saveLocalBackup(next);
      return next;
    });

    setActiveSection(nextSection);
    setSectionCursor((prev) => ({ ...prev, [nextSection]: nextLocalIdx }));

    const nextSecList = questions.filter((q) => q.section === nextSection);
    const targetQ = nextSecList[nextLocalIdx];
    const globalIdx = targetQ ? Math.max(0, questions.findIndex((q) => q._id === targetQ._id)) : 0;

    try {
      await api.post(`/api/student/attempts/${attemptId}/response`, {
        questionId: qId,
        selectedOption: option,
        markedForReview,
        visited: true,
        currentQuestionIndex: globalIdx
      });
    } catch {
      // Heartbeat / retry will keep state aligned
    }
  };

  const handleSaveAndNext = () => {
    if (!currentQuestion) return;
    const nextIdx = localIndex < sectionQuestions.length - 1 ? localIndex + 1 : localIndex;
    persistResponse(currentQuestion._id, selectedOption, false, activeSection, nextIdx);
  };

  const handleMarkForReviewAndNext = () => {
    if (!currentQuestion) return;
    const nextIdx = localIndex < sectionQuestions.length - 1 ? localIndex + 1 : localIndex;
    persistResponse(currentQuestion._id, selectedOption, true, activeSection, nextIdx);
  };

  const handleClearResponse = () => {
    if (!currentQuestion) return;
    setSelectedOption(null);
    persistResponse(currentQuestion._id, null, false, activeSection, localIndex);
  };

  const handleJumpInSection = (idx: number) => {
    if (currentQuestion) {
      const prevResp = responses.get(currentQuestion._id);
      persistResponse(
        currentQuestion._id,
        selectedOption,
        prevResp?.markedForReview || false,
        activeSection,
        idx
      );
    } else {
      setSectionCursor((prev) => ({ ...prev, [activeSection]: idx }));
    }
  };

  const handleSwitchSection = (targetSection: string) => {
    if (targetSection === activeSection) return;
    if (!test?.examConfig?.allowSectionNavigation) {
      toast('warning', 'Section Navigation Locked', 'Section switching is disabled for this exam.');
      return;
    }
    const targetIdx = sectionCursor[targetSection] ?? 0;
    if (currentQuestion) {
      const prevResp = responses.get(currentQuestion._id);
      persistResponse(
        currentQuestion._id,
        selectedOption,
        prevResp?.markedForReview || false,
        targetSection,
        targetIdx
      );
    } else {
      setActiveSection(targetSection);
    }
  };

  const handleSubmitExam = async () => {
    if (!attemptId || submitting) return;
    setSubmitting(true);
    try {
      // Build full snapshot of responses including the currently viewed question
      const mergedMap = new Map(responses);
      if (currentQuestion) {
        mergedMap.set(currentQuestion._id, {
          questionId: currentQuestion._id,
          selectedOption,
          markedForReview: mergedMap.get(currentQuestion._id)?.markedForReview || false,
          visited: true
        });
        setResponses(mergedMap);
        saveLocalBackup(mergedMap);
      }

      const authed = await verifyAndRefreshSession();
      if (!authed) {
        setPendingSubmitAfterReauth(true);
        setReauthEmail((prev) => prev || user?.email || '');
        setReauthOpen(true);
        setSubmitting(false);
        return;
      }

      await api.post(`/api/student/attempts/${attemptId}/submit`, {
        responses: Array.from(mergedMap.values())
      });

      if (backupKey) {
        try {
          localStorage.removeItem(backupKey);
        } catch {
          // Ignore
        }
      }
      if (document.fullscreenElement) {
        await document.exitFullscreen().catch(() => {});
      }
      toast('success', 'Exam submitted', 'Calculating your scorecard...');
      navigate(`/student/results/${attemptId}`, { replace: true });
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setPendingSubmitAfterReauth(true);
        setReauthEmail((prev) => prev || user?.email || '');
        setReauthOpen(true);
        toast('warning', 'Session Expired', 'Please sign in below to submit your saved answers safely.');
      } else {
        toast('error', 'Submit failed — answers preserved', err instanceof ApiError ? err.message : 'Please retry.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleReauthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setReauthError('');
    setReauthLoading(true);
    try {
      await login(reauthEmail, reauthPassword);
      setReauthOpen(false);
      setReauthPassword('');
      toast('success', 'Session restored', 'Your exam answers are intact.');
      if (pendingSubmitAfterReauth) {
        setPendingSubmitAfterReauth(false);
        await handleSubmitExam();
      } else if (!attempt) {
        await fetchAttemptState();
      }
    } catch (err) {
      setReauthError(err instanceof ApiError ? err.message : 'Authentication failed. Check your credentials.');
    } finally {
      setReauthLoading(false);
    }
  };

  // Section-specific stats
  const sectionStats = useMemo(() => {
    let answered = 0;
    let marked = 0;
    let unansweredVisited = 0;
    let notVisited = 0;
    for (const q of sectionQuestions) {
      const r = responses.get(q._id);
      if (!r || !r.visited) {
        notVisited++;
      } else if (r.markedForReview) {
        marked++;
      } else if (r.selectedOption) {
        answered++;
      } else {
        unansweredVisited++;
      }
    }
    return {
      total: sectionQuestions.length,
      answered,
      marked,
      unansweredVisited,
      notVisited
    };
  }, [sectionQuestions, responses]);

  // Overall summary for pre-submit review
  const overallSummary = useMemo(() => {
    return sections.map((sec) => {
      const list = questions.filter((q) => q.section === sec);
      let ans = 0;
      let rev = 0;
      for (const q of list) {
        const r = responses.get(q._id);
        if (r?.selectedOption) ans++;
        if (r?.markedForReview) rev++;
      }
      return {
        section: sec,
        total: list.length,
        answered: ans,
        unanswered: list.length - ans,
        marked: rev
      };
    });
  }, [sections, questions, responses]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-neutral-50 dark:bg-neutral-950 text-sm text-neutral-500">
        Loading interactive examination environment...
      </div>
    );
  }

  if (error || !attempt || !test) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-neutral-50 p-6 dark:bg-neutral-950">
        <p className="text-sm text-red-600">{error || 'Exam session not found.'}</p>
        <button
          onClick={() => navigate('/student')}
          className="mt-4 rounded-md bg-brand-600 px-4 py-2 text-xs font-medium text-white"
        >
          Back to Dashboard
        </button>
      </div>
    );
  }

  if (attempt.status === 'locked') {
    return (
      <div className="min-h-screen flex items-center justify-center bg-neutral-50 p-4 dark:bg-neutral-950">
        <div className="w-full max-w-md rounded-lg border border-red-200 bg-white p-6 text-center shadow-sm dark:border-red-900/50 dark:bg-neutral-900">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-red-50 text-red-600 dark:bg-red-950/60">
            <Lock className="h-6 w-6" />
          </div>
          <h1 className="mt-4 text-lg font-semibold">Examination Locked</h1>
          <p className="mt-1 text-xs text-neutral-500">
            {test.title} · {attempt.attemptCode}
          </p>
          <div className="mt-4 rounded-md border border-red-200 bg-red-50 p-3 text-xs text-red-700 dark:border-red-900/40 dark:bg-red-950/40 dark:text-red-300">
            <strong>Reason:</strong> {attempt.lockReason || 'Security violation detected'}
          </div>
          <p className="mt-4 text-xs text-neutral-600 dark:text-neutral-400">
            Remaining time (<strong>{formatCountdown(attempt.remainingSeconds)}</strong>) and your
            saved responses are preserved. An administrator must unlock your attempt.
          </p>
          <div className="mt-6 flex justify-center gap-2.5">
            <button
              onClick={fetchAttemptState}
              className="inline-flex items-center gap-1.5 rounded-md bg-brand-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-brand-700"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Check Unlock Status
            </button>
            <button
              onClick={() => navigate('/student')}
              className="rounded-md border border-neutral-300 px-3.5 py-2 text-xs font-medium dark:border-neutral-700"
            >
              Dashboard
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (attempt.status === 'completed') {
    return (
      <div className="min-h-screen flex items-center justify-center bg-neutral-50 p-4 dark:bg-neutral-950">
        <div className="w-full max-w-md rounded-lg border border-neutral-200 bg-white p-6 text-center shadow-sm dark:border-neutral-800 dark:bg-neutral-900">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60">
            <CheckCircle2 className="h-6 w-6" />
          </div>
          <h1 className="mt-4 text-lg font-semibold">Examination Submitted</h1>
          <p className="mt-1 text-xs text-neutral-500">
            {test.title} · {attempt.attemptCode}
          </p>
          <div className="mt-5 flex flex-col gap-2">
            <button
              onClick={() => navigate(`/student/results/${attempt._id}`)}
              className="inline-flex items-center justify-center gap-1.5 rounded-md bg-brand-600 py-2.5 text-xs font-semibold text-white hover:bg-brand-700"
            >
              <Award className="h-4 w-4" />
              View Scorecard &amp; Results
            </button>
            <button
              onClick={() => navigate('/student')}
              className="rounded-md border border-neutral-300 py-2 text-xs font-medium dark:border-neutral-700"
            >
              Return to Dashboard
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (attempt.status !== 'in_progress') {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center p-6">
        <p className="text-sm">Attempt status: {attempt.status}</p>
        <button
          onClick={() => navigate('/student')}
          className="mt-3 rounded bg-brand-600 px-4 py-2 text-xs text-white"
        >
          Dashboard
        </button>
      </div>
    );
  }

  const activeSectionIdx = sections.indexOf(activeSection);
  const isLastInSection = localIndex === sectionQuestions.length - 1;

  return (
    <div
      ref={containerRef}
      onContextMenu={(e) => e.preventDefault()}
      onCopy={(e) => e.preventDefault()}
      onCut={(e) => e.preventDefault()}
      onPaste={(e) => e.preventDefault()}
      className="exam-protected no-print min-h-[100dvh] flex flex-col bg-neutral-100 text-neutral-900 dark:bg-neutral-950 dark:text-neutral-100"
    >
      {/* STRICTLY STICKY TOP EXAM HEADER */}
      <header className="sticky top-0 z-50 w-full border-b border-neutral-200 bg-white/95 backdrop-blur-xs shadow-xs dark:border-neutral-800 dark:bg-neutral-900/95">
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 sm:px-4 sm:py-2.5">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded bg-brand-600 text-white">
              <ShieldCheck className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h1 className="truncate text-xs sm:text-sm font-semibold">{test.title}</h1>
              <p className="truncate text-[10px] sm:text-[11px] text-neutral-500">
                {test.subject} · <span className="font-mono">{attempt.attemptCode}</span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setMobilePaletteOpen((v) => !v)}
              className="lg:hidden inline-flex items-center gap-1 rounded border border-neutral-200 px-2 py-1.5 text-xs font-medium dark:border-neutral-700"
            >
              <LayoutGrid className="h-3.5 w-3.5" />
              <span className="hidden xs:inline">Palette</span>
            </button>

            <button
              type="button"
              onClick={() => setSubmitOpen(true)}
              className="lg:hidden inline-flex items-center gap-1 rounded bg-emerald-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
            >
              <Send className="h-3.5 w-3.5" />
              Submit
            </button>

            <button
              type="button"
              onClick={() =>
                isFullscreen ? document.exitFullscreen().catch(() => {}) : enterFullscreen()
              }
              className="hidden sm:inline-flex rounded border border-neutral-200 p-1.5 text-neutral-600 hover:bg-neutral-100 dark:border-neutral-700 dark:text-neutral-300"
              title="Toggle Fullscreen"
            >
              {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
            </button>

            <div
              className={`flex items-center gap-1.5 rounded-md border px-2.5 py-1 font-mono text-xs sm:text-sm font-semibold ${
                displaySeconds < 300
                  ? 'border-red-300 bg-red-50 text-red-700 dark:border-red-900 dark:bg-red-950/60 dark:text-red-300'
                  : 'border-neutral-200 bg-neutral-50 dark:border-neutral-700 dark:bg-neutral-800'
              }`}
            >
              <Clock className="h-3.5 w-3.5 text-brand-600 shrink-0" />
              {formatCountdown(displaySeconds)}
            </div>
          </div>
        </div>

        {/* SECTION NAVIGATION BAR */}
        <div className="flex items-center gap-1.5 overflow-x-auto border-t border-neutral-100 bg-neutral-50 px-4 py-2 dark:border-neutral-800 dark:bg-neutral-950">
          <span className="text-[11px] font-medium text-neutral-500 mr-1 shrink-0">Sections:</span>
          {sections.map((sec) => {
            const active = activeSection === sec;
            const secCount = questions.filter((q) => q.section === sec).length;
            const secAnswered = questions.filter(
              (q) => q.section === sec && Boolean(responses.get(q._id)?.selectedOption)
            ).length;
            return (
              <button
                key={sec}
                type="button"
                disabled={!test.examConfig?.allowSectionNavigation && !active}
                onClick={() => handleSwitchSection(sec)}
                className={`shrink-0 rounded border px-3 py-1 text-xs font-medium transition-colors ${
                  active
                    ? 'border-brand-600 bg-brand-600 text-white'
                    : 'border-neutral-200 bg-white text-neutral-700 hover:bg-neutral-100 disabled:opacity-50 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-300'
                }`}
              >
                {sec}{' '}
                <span className={`ml-1 font-mono text-[10px] ${active ? 'text-brand-100' : 'text-neutral-400'}`}>
                  ({secAnswered}/{secCount})
                </span>
              </button>
            );
          })}
        </div>
      </header>

      {/* Fullscreen Gate */}
      {test.securityPolicy.requireFullscreen && !isFullscreen && (
        <div className="bg-brand-600 px-4 py-2 text-white text-xs flex items-center justify-between">
          <span className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            Fullscreen mode is required for this examination.
          </span>
          <button
            onClick={enterFullscreen}
            className="rounded bg-white px-3 py-1 font-semibold text-brand-700 hover:bg-brand-50"
          >
            Enter Fullscreen
          </button>
        </div>
      )}

      {/* MAIN TWO-COLUMN CBT WORKSPACE */}
      <div className="flex-1 flex flex-col lg:flex-row lg:items-start gap-3 p-2 sm:p-3">
        {/* LEFT: QUESTION AREA */}
        <div className="flex-1 min-w-0 flex flex-col justify-between bg-white dark:bg-neutral-900 rounded-lg border border-neutral-200 dark:border-neutral-800">
          {currentQuestion ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-200 bg-neutral-50 px-5 py-3 dark:border-neutral-800 dark:bg-neutral-950">
                <div className="flex items-center gap-2.5">
                  <span className="text-sm font-semibold">
                    Question {localIndex + 1} of {sectionQuestions.length}
                  </span>
                  <span className="font-mono text-xs text-neutral-500">
                    (Global Q.{currentQuestion.questionNumber})
                  </span>
                  <Badge variant="orange">{currentQuestion.section}</Badge>
                </div>
                <div className="flex items-center gap-3 text-xs">
                  <span className="text-emerald-600 font-medium">+{currentQuestion.marks} Marks</span>
                  <span className="text-red-500 font-medium">-{currentQuestion.negativeMarks} Negative</span>
                </div>
              </div>

              <div className="p-4 sm:p-6 space-y-5">
                {(() => {
                  const isHindiSection = currentQuestion.section.toLowerCase().includes('hindi');
                  const hasHindiCrop =
                    isHindiSection &&
                    (Boolean(currentQuestion.hasImage) || Boolean(currentQuestion.sourceCrop));

                  if (hasHindiCrop) {
                    return (
                      <div className="space-y-5">
                        <div className="rounded-lg border border-neutral-200 bg-neutral-50 p-3 dark:border-neutral-800 dark:bg-neutral-950">
                          <div className="mb-2 flex items-center justify-between text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
                            <span>Original Question Paper (Q.{currentQuestion.questionNumber})</span>
                            {currentQuestion.sourceCrop?.page && (
                              <span className="font-mono">Page {currentQuestion.sourceCrop.page}</span>
                            )}
                          </div>
                          <PdfQuestionCrop
                            key={currentQuestion._id}
                            imageUrl={
                              currentQuestion.hasImage
                                ? `/api/student/attempts/${attemptId}/question-image/${currentQuestion._id}`
                                : undefined
                            }
                            pdfUrl={attemptId ? `/api/student/attempts/${attemptId}/pdf` : undefined}
                            sourceCrop={currentQuestion.sourceCrop}
                            alt={`Original Hindi Question ${currentQuestion.questionNumber}`}
                            maxHeightClass="max-h-[420px]"
                          />
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 max-w-2xl">
                          {(['A', 'B', 'C', 'D'] as AnswerOption[]).map((opt) => {
                            const isSelected = selectedOption === opt;
                            return (
                              <button
                                key={opt}
                                type="button"
                                onClick={() => setSelectedOption(opt)}
                                className={`min-h-[46px] flex items-center justify-center gap-2 rounded-lg border px-3 py-2.5 text-sm font-medium transition-colors ${
                                  isSelected
                                    ? 'border-brand-600 bg-brand-50/80 text-neutral-900 dark:border-brand-500 dark:bg-brand-950/40 dark:text-neutral-100'
                                    : 'border-neutral-200 bg-white hover:bg-neutral-50 dark:border-neutral-800 dark:bg-neutral-900 dark:hover:bg-neutral-800/60'
                                }`}
                              >
                                <span
                                  className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-xs font-semibold ${
                                    isSelected
                                      ? 'border-brand-600 bg-brand-600 text-white'
                                      : 'border-neutral-300 text-neutral-600 dark:border-neutral-600 dark:text-neutral-400'
                                  }`}
                                >
                                  {opt}
                                </span>
                                <span>Option {opt}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  }

                  const isHindiScript = /[\u0900-\u097F]/.test(currentQuestion.questionText);
                  return (
                    <div className="space-y-5">
                      <div
                        lang={currentQuestion.language === 'hi' ? 'hi' : undefined}
                        className={`text-sm sm:text-base leading-relaxed text-neutral-900 dark:text-neutral-100 whitespace-pre-line break-words ${
                          isHindiScript
                            ? 'font-devanagari text-[15px] sm:text-[17px] leading-[1.8]'
                            : 'font-sans'
                        }`}
                      >
                        {normalizeDevanagariText(currentQuestion.questionText)}
                      </div>

                      {currentQuestion.hasImage && (
                        <div className="rounded-md border border-neutral-200 bg-neutral-50 p-3 inline-block max-w-full dark:border-neutral-800 dark:bg-neutral-950">
                          <img
                            src={`/api/student/attempts/${attemptId}/question-image/${currentQuestion._id}`}
                            alt={`Diagram for Question ${currentQuestion.questionNumber}`}
                            className="max-h-72 max-w-full object-contain"
                          />
                        </div>
                      )}

                      <div className="space-y-2.5 max-w-2xl">
                        {(['A', 'B', 'C', 'D'] as AnswerOption[]).map((opt) => {
                          const isSelected = selectedOption === opt;
                          return (
                            <button
                              key={opt}
                              type="button"
                              onClick={() => setSelectedOption(opt)}
                              className={`w-full min-h-[48px] flex items-start gap-3 rounded-lg border p-3.5 text-left text-sm transition-colors ${
                                isSelected
                                  ? 'border-brand-600 bg-brand-50/70 text-neutral-900 dark:border-brand-500 dark:bg-brand-950/40 dark:text-neutral-100'
                                  : 'border-neutral-200 bg-white hover:bg-neutral-50 dark:border-neutral-800 dark:bg-neutral-900 dark:hover:bg-neutral-800/60'
                              }`}
                            >
                              <span
                                className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-xs font-semibold ${
                                  isSelected
                                    ? 'border-brand-600 bg-brand-600 text-white'
                                    : 'border-neutral-300 text-neutral-600 dark:border-neutral-600 dark:text-neutral-400'
                                }`}
                              >
                                {opt}
                              </span>
                              <span
                                lang={currentQuestion.language === 'hi' ? 'hi' : undefined}
                                className={`flex-1 leading-relaxed break-words ${
                                  isHindiScript ? 'font-devanagari' : 'font-sans'
                                }`}
                              >
                                {normalizeDevanagariText(currentQuestion.options[opt])}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })()}

                {/* Section Completion Navigation Banner */}
                {isLastInSection && sections.length > 1 && (
                  <div className="rounded-md border border-neutral-200 bg-neutral-50 p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs dark:border-neutral-800 dark:bg-neutral-950">
                    <span className="font-medium text-neutral-700 dark:text-neutral-300">
                      End of <strong>{activeSection}</strong> section.
                    </span>
                    <div className="flex items-center gap-2">
                      {activeSectionIdx > 0 && test.examConfig?.allowSectionNavigation && (
                        <button
                          type="button"
                          onClick={() => handleSwitchSection(sections[activeSectionIdx - 1])}
                          className="rounded border border-neutral-300 bg-white px-3 py-1 font-medium hover:bg-neutral-100 dark:border-neutral-700 dark:bg-neutral-900"
                        >
                          Previous Section
                        </button>
                      )}
                      {activeSectionIdx < sections.length - 1 && test.examConfig?.allowSectionNavigation && (
                        <button
                          type="button"
                          onClick={() => handleSwitchSection(sections[activeSectionIdx + 1])}
                          className="rounded bg-brand-600 px-3 py-1 font-medium text-white hover:bg-brand-700"
                        >
                          Next Section: {sections[activeSectionIdx + 1]}
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Bottom Action Bar */}
              <div className="sticky bottom-0 z-20 flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-t border-neutral-200 bg-neutral-50 px-3 py-2.5 sm:px-5 sm:py-3 dark:border-neutral-800 dark:bg-neutral-950">
                <div className="grid grid-cols-2 sm:flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleMarkForReviewAndNext}
                    className="inline-flex items-center justify-center gap-1.5 rounded-md border border-purple-300 bg-purple-50 px-2.5 py-2 sm:py-1.5 text-xs font-medium text-purple-700 hover:bg-purple-100 dark:border-purple-800 dark:bg-purple-950/50 dark:text-purple-300"
                  >
                    <Bookmark className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">Review &amp; Next</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleClearResponse}
                    className="inline-flex items-center justify-center gap-1.5 rounded-md border border-neutral-300 bg-white px-2.5 py-2 sm:py-1.5 text-xs font-medium text-neutral-700 hover:bg-neutral-100 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-200"
                  >
                    <Eraser className="h-3.5 w-3.5 shrink-0" />
                    <span>Clear</span>
                  </button>
                </div>

                <div className="grid grid-cols-2 sm:flex items-center gap-2">
                  <button
                    type="button"
                    disabled={localIndex === 0}
                    onClick={() => handleJumpInSection(localIndex - 1)}
                    className="inline-flex items-center justify-center gap-1 rounded-md border border-neutral-300 bg-white px-3 py-2 sm:py-1.5 text-xs font-medium disabled:opacity-40 dark:border-neutral-700 dark:bg-neutral-800"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                    Previous
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveAndNext}
                    className="inline-flex items-center justify-center gap-1 rounded-md bg-brand-600 px-4 py-2 sm:py-1.5 text-xs font-semibold text-white hover:bg-brand-700"
                  >
                    Save &amp; Next
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </>
          ) : (
            <div className="p-10 text-center text-sm text-neutral-500">
              No questions found in this section.
            </div>
          )}
        </div>

        {/* RIGHT: SECTION-ONLY QUESTION PALETTE (Slide-over drawer on mobile, sticky sidebar on desktop) */}
        {mobilePaletteOpen && (
          <div
            className="fixed inset-0 z-40 bg-neutral-950/60 lg:hidden"
            onClick={() => setMobilePaletteOpen(false)}
          />
        )}
        <aside
          className={`${
            mobilePaletteOpen
              ? 'fixed inset-y-0 right-0 z-50 flex w-80 max-w-[88vw] shadow-xl'
              : 'hidden lg:flex lg:w-80 lg:sticky lg:top-28 lg:max-h-[calc(100dvh-8rem)]'
          } shrink-0 rounded-none lg:rounded-lg border-l lg:border border-neutral-200 bg-white p-4 flex-col justify-between gap-4 dark:border-neutral-800 dark:bg-neutral-900`}
        >
          <div className="flex flex-col min-h-0 flex-1 space-y-4">
            <div className="flex items-start justify-between border-b border-neutral-200 pb-3 dark:border-neutral-800 shrink-0">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-brand-600">
                  {activeSection}
                </p>
                <p className="text-[11px] text-neutral-500 mt-0.5">
                  {sectionStats.total} Questions · Answered: {sectionStats.answered} · Review:{' '}
                  {sectionStats.marked}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMobilePaletteOpen(false)}
                className="lg:hidden rounded p-1 text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800"
                aria-label="Close palette"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* 5-State Legend */}
            <div className="grid grid-cols-2 gap-2 text-[11px] border-b border-neutral-200 pb-3 dark:border-neutral-800 shrink-0">
              <div className="flex items-center gap-1.5">
                <span className="h-3 w-3 rounded bg-emerald-600 shrink-0" />
                Answered ({sectionStats.answered})
              </div>
              <div className="flex items-center gap-1.5">
                <span className="h-3 w-3 rounded bg-red-500 shrink-0" />
                Not Answered ({sectionStats.unansweredVisited})
              </div>
              <div className="flex items-center gap-1.5">
                <span className="h-3 w-3 rounded border border-neutral-300 bg-neutral-100 dark:border-neutral-700 dark:bg-neutral-800 shrink-0" />
                Not Visited ({sectionStats.notVisited})
              </div>
              <div className="flex items-center gap-1.5">
                <span className="h-3 w-3 rounded bg-purple-600 shrink-0" />
                Review ({sectionStats.marked})
              </div>
              <div className="col-span-2 flex items-center gap-1.5">
                <span className="relative h-3 w-3 rounded bg-emerald-600 shrink-0">
                  <span className="absolute -top-0.5 -right-0.5 h-1.5 w-1.5 rounded-full bg-purple-500" />
                </span>
                Answered &amp; Marked for Review
              </div>
            </div>

            <div className="flex flex-col min-h-0 flex-1">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-neutral-500 mb-2 shrink-0">
                Section Palette
              </h3>
              <div className="grid grid-cols-5 gap-2 max-h-72 lg:max-h-none flex-1 overflow-y-auto p-1.5 content-start">
                {sectionQuestions.map((q, idx) => {
                  const r = responses.get(q._id);
                  const isCurrent = idx === localIndex;
                  const answeredAndMarked = Boolean(r?.selectedOption && r?.markedForReview);
                  let cls =
                    'border-neutral-300 bg-neutral-100 text-neutral-700 hover:bg-neutral-200/70 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-300 dark:hover:bg-neutral-700/70';
                  if (answeredAndMarked) {
                    cls = 'border-emerald-600 bg-emerald-600 text-white';
                  } else if (r?.markedForReview) {
                    cls = 'border-purple-600 bg-purple-600 text-white';
                  } else if (r?.selectedOption) {
                    cls = 'border-emerald-600 bg-emerald-600 text-white';
                  } else if (r?.visited) {
                    cls = 'border-red-500 bg-red-500 text-white';
                  }

                  return (
                    <button
                      key={q._id}
                      type="button"
                      title={`Question ${idx + 1} (Global Q.${q.questionNumber})`}
                      onClick={() => {
                        handleJumpInSection(idx);
                        setMobilePaletteOpen(false);
                      }}
                      className={`relative flex h-10 w-full items-center justify-center rounded-md border text-xs font-semibold leading-none tabular-nums transition-all ${cls} ${
                        isCurrent
                          ? 'ring-2 ring-brand-500 ring-offset-2 dark:ring-offset-neutral-900 shadow-sm font-bold z-10'
                          : ''
                      }`}
                    >
                      {idx + 1}
                      {answeredAndMarked && (
                        <span className="absolute -top-1 -right-1 h-2.5 w-2.5 rounded-full bg-purple-500 border border-white" />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="border-t border-neutral-200 pt-4 dark:border-neutral-800 shrink-0">
            <button
              type="button"
              onClick={() => setSubmitOpen(true)}
              className="flex w-full items-center justify-center gap-1.5 rounded-md bg-emerald-600 py-2.5 text-xs font-semibold text-white hover:bg-emerald-700"
            >
              <Send className="h-3.5 w-3.5" />
              Submit Examination
            </button>
          </div>
        </aside>
      </div>

      {/* FINAL REVIEW SUMMARY MODAL BEFORE SUBMISSION */}
      {submitOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-neutral-950/60 p-4">
          <div className="max-h-[90vh] overflow-y-auto w-full max-w-xl rounded-lg border border-neutral-200 bg-white p-5 space-y-4 shadow-xl dark:border-neutral-800 dark:bg-neutral-900">
            <div className="flex items-center justify-between border-b border-neutral-200 pb-3 dark:border-neutral-800">
              <h3 className="text-base font-semibold">Examination Summary &amp; Final Submit</h3>
              <button
                onClick={() => setSubmitOpen(false)}
                disabled={submitting}
                className="text-neutral-400 hover:text-neutral-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="overflow-x-auto rounded border border-neutral-200 dark:border-neutral-800">
              <table className="w-full text-left text-xs">
                <thead className="bg-neutral-50 text-neutral-500 dark:bg-neutral-950">
                  <tr>
                    <th className="px-3 py-2 font-medium">Section</th>
                    <th className="px-3 py-2 font-medium">Total</th>
                    <th className="px-3 py-2 font-medium text-emerald-600">Answered</th>
                    <th className="px-3 py-2 font-medium text-red-600">Unanswered</th>
                    <th className="px-3 py-2 font-medium text-purple-600">Review</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                  {overallSummary.map((s) => (
                    <tr key={s.section}>
                      <td className="px-3 py-2 font-medium">{s.section}</td>
                      <td className="px-3 py-2">{s.total}</td>
                      <td className="px-3 py-2 font-semibold text-emerald-600">{s.answered}</td>
                      <td className="px-3 py-2 font-semibold text-red-600">{s.unanswered}</td>
                      <td className="px-3 py-2 font-semibold text-purple-600">{s.marked}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <p className="text-xs text-neutral-500">
              Once submitted, you cannot modify your answers. Click <strong>Back to Exam</strong> to
              review or <strong>Confirm Submit</strong> to finish.
            </p>

            <div className="flex justify-end gap-2.5 pt-2">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setSubmitOpen(false)}
                className="rounded-md border border-neutral-300 px-4 py-2 text-xs font-medium dark:border-neutral-700"
              >
                Back to Exam
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={handleSubmitExam}
                className="rounded-md bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {submitting ? 'Submitting...' : 'Confirm Submit'}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* INLINE RE-AUTHENTICATION MODAL (PRESERVES ALL EXAM STATE & ANSWERS) */}
      {reauthOpen && (
        <div className="fixed inset-0 z-[65] flex items-center justify-center bg-neutral-950/75 p-4">
          <form
            onSubmit={handleReauthSubmit}
            className="w-full max-w-md rounded-lg border border-neutral-200 bg-white p-5 space-y-4 shadow-2xl dark:border-neutral-800 dark:bg-neutral-900"
          >
            <div className="flex items-start gap-3">
              <Lock className="h-5 w-5 text-brand-600 mt-0.5 shrink-0" />
              <div>
                <h3 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
                  Session Expired — Re-authenticate
                </h3>
                <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
                  All of your selected answers are safely preserved. Sign in again to restore your session
                  {pendingSubmitAfterReauth ? ' and complete your exam submission.' : '.'}
                </p>
              </div>
            </div>

            {reauthError && (
              <div className="rounded border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
                {reauthError}
              </div>
            )}

            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-medium text-neutral-700 dark:text-neutral-300">Email</label>
                <input
                  type="email"
                  required
                  value={reauthEmail}
                  onChange={(e) => setReauthEmail(e.target.value)}
                  className="mt-1 w-full rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm dark:border-neutral-700 dark:bg-neutral-950"
                />
              </div>
              <div>
                <label className="block font-medium text-neutral-700 dark:text-neutral-300">Password</label>
                <input
                  type="password"
                  required
                  autoFocus
                  value={reauthPassword}
                  onChange={(e) => setReauthPassword(e.target.value)}
                  className="mt-1 w-full rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm dark:border-neutral-700 dark:bg-neutral-950"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={reauthLoading}
                onClick={() => setReauthOpen(false)}
                className="rounded-md border border-neutral-300 px-3 py-2 text-xs font-medium dark:border-neutral-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={reauthLoading}
                className="rounded-md bg-brand-600 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
              >
                {reauthLoading
                  ? 'Restoring Session...'
                  : pendingSubmitAfterReauth
                  ? 'Sign In & Submit Exam'
                  : 'Restore Session'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
