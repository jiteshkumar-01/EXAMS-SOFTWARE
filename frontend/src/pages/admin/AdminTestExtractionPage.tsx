import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  FileText,
  Globe,
  ImagePlus,
  KeyRound,
  Plus,
  Save,
  Settings,
  Trash2
} from 'lucide-react';
import { AdminLayout } from '../../components/layout/AdminLayout';
import { PdfPageCropper } from '../../components/admin/PdfPageCropper';
import { PdfQuestionCrop } from '../../components/ui/PdfQuestionCrop';
import { Badge, statusToVariant } from '../../components/ui/Badge';
import { DEFAULT_PAGE_SIZE, Pagination } from '../../components/ui/Pagination';
import { TableSkeleton } from '../../components/ui/Skeleton';
import { useToast } from '../../contexts/ToastContext';
import { api, ApiError } from '../../services/api';
import { AnswerOption, MockTest, Question } from '../../types';
import { detectCorruptedDevanagari, normalizeDevanagariText } from '../../utils/format';

const SSC_GD_SECTIONS = [
  'General Intelligence & Reasoning',
  'General Knowledge & General Awareness',
  'Elementary Mathematics',
  'Hindi'
];

export function AdminTestExtractionPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { toast } = useToast();

  const [test, setTest] = useState<MockTest | null>(null);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [loading, setLoading] = useState(true);

  const [tab, setTab] = useState<'questions' | 'config' | 'analytics' | 'pdf'>('questions');
  const [evaluatedAttemptsCount, setEvaluatedAttemptsCount] = useState(0);
  const [analytics, setAnalytics] = useState<{
    summary: {
      totalParticipants: number;
      highestScore: number;
      averageScore: number;
      lowestScore: number;
      passPercentage: number | null;
    };
    mostDifficultQuestions: Array<{
      questionId: string;
      questionNumber: number;
      section: string;
      questionText: string;
      correctPercent: number;
      incorrectPercent: number;
    }>;
    sectionPerformance: Array<{ section: string; averageScore: number; maxScore: number }>;
    leaderboard: Array<{
      rank: number;
      attemptId: string;
      displayName: string;
      totalScore: number;
      maxScore: number;
      accuracyPercent: number;
      correct: number;
      durationUsedSeconds: number;
    }>;
  } | null>(null);
  const [filterStatus, setFilterStatus] = useState<
    'all' | 'review_queue' | 'needs_review' | 'ocr_required' | 'verified' | 'excluded'
  >('all');
  const [filterSection, setFilterSection] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [showCropPreviewAll, setShowCropPreviewAll] = useState(true);
  const [page, setPage] = useState(1);
  const limit = DEFAULT_PAGE_SIZE;
  const [editing, setEditing] = useState<Question | null>(null);
  const [showPdfCropper, setShowPdfCropper] = useState(false);
  const [saving, setSaving] = useState(false);

  // Answer key state
  const [answerKeyText, setAnswerKeyText] = useState('');
  const [answerKeyPdf, setAnswerKeyPdf] = useState<File | null>(null);

  // Bulk section state
  const [bulkSection, setBulkSection] = useState('');

  // Exam config state
  const [marksPerCorrect, setMarksPerCorrect] = useState(2);
  const [negativeMarksPerWrong, setNegativeMarksPerWrong] = useState(0.5);
  const [unattemptedMarks, setUnattemptedMarks] = useState(0);
  const [qualifyingScore, setQualifyingScore] = useState('');
  const [durationMinutes, setDurationMinutes] = useState(60);
  const [allowSectionNavigation, setAllowSectionNavigation] = useState(true);
  const [shuffleQuestions, setShuffleQuestions] = useState(false);
  const [revealAnswersAfterSubmit, setRevealAnswersAfterSubmit] = useState(true);
  const [resultReleaseMode, setResultReleaseMode] = useState<'immediate' | 'after_window' | 'manual'>('immediate');
  const [rankingPolicy, setRankingPolicy] = useState<'best' | 'first' | 'latest'>('best');
  const [leaderboardDisplayPolicy, setLeaderboardDisplayPolicy] = useState<'full_name' | 'masked' | 'student_code'>('full_name');

  const loadData = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    try {
      const res = await api.get<{
        test: MockTest;
        questions: Question[];
        evaluatedAttemptsCount?: number;
      }>(`/api/admin/tests/${id}/questions`);
      setTest(res.test);
      setQuestions(res.questions);
      setEvaluatedAttemptsCount(res.evaluatedAttemptsCount || 0);
      if (res.test.examConfig) {
        setMarksPerCorrect(res.test.examConfig.marksPerCorrect);
        setNegativeMarksPerWrong(res.test.examConfig.negativeMarksPerWrong);
        setUnattemptedMarks(res.test.examConfig.unattemptedMarks ?? 0);
        setQualifyingScore(
          res.test.examConfig.qualifyingScore !== null && res.test.examConfig.qualifyingScore !== undefined
            ? String(res.test.examConfig.qualifyingScore)
            : ''
        );
        setAllowSectionNavigation(res.test.examConfig.allowSectionNavigation);
        setShuffleQuestions(res.test.examConfig.shuffleQuestions);
        setRevealAnswersAfterSubmit(res.test.examConfig.revealAnswersAfterSubmit);
        setResultReleaseMode(res.test.examConfig.resultReleaseMode || 'immediate');
        setRankingPolicy(res.test.examConfig.rankingPolicy || 'best');
        setLeaderboardDisplayPolicy(res.test.examConfig.leaderboardDisplayPolicy || 'full_name');
      }
      setDurationMinutes(res.test.durationMinutes);
    } catch (err) {
      toast('error', 'Error', err instanceof ApiError ? err.message : 'Failed to load questions');
    } finally {
      setLoading(false);
    }
  }, [id, toast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const sections = useMemo(() => {
    const s = new Set([...SSC_GD_SECTIONS, ...questions.map((q) => q.section)]);
    return Array.from(s);
  }, [questions]);

  const filteredQuestions = useMemo(() => {
    const qLower = searchQuery.trim().toLowerCase();
    return questions.filter((q) => {
      const st = q.extraction?.status;
      if (filterSection !== 'all' && q.section !== filterSection) return false;
      if (filterStatus === 'review_queue' && st !== 'needs_review' && st !== 'ocr_required' && st !== 'flagged') {
        return false;
      }
      if (filterStatus === 'ocr_required' && st !== 'ocr_required' && st !== 'flagged') return false;
      if (filterStatus === 'needs_review' && st !== 'needs_review') return false;
      if (filterStatus === 'verified' && (st !== 'verified' || q.isExcluded)) return false;
      if (filterStatus === 'excluded' && !q.isExcluded) return false;
      if (qLower) {
        const hay = `${q.questionNumber} ${q.section} ${q.questionText} ${q.options.A} ${q.options.B} ${q.options.C} ${q.options.D}`.toLowerCase();
        if (!hay.includes(qLower)) return false;
      }
      return true;
    });
  }, [questions, filterSection, filterStatus, searchQuery]);

  useEffect(() => {
    setPage(1);
  }, [filterSection, filterStatus, searchQuery, limit]);

  const paginatedQuestions = useMemo(() => {
    const start = (page - 1) * limit;
    return filteredQuestions.slice(start, start + limit);
  }, [filteredQuestions, page, limit]);

  const loadAnalytics = useCallback(async () => {
    if (!id) return;
    try {
      const res = await api.get<typeof analytics>(`/api/admin/tests/${id}/analytics`);
      setAnalytics(res);
    } catch {
      // Ignore
    }
  }, [id]);

  useEffect(() => {
    if (tab === 'analytics') loadAnalytics();
  }, [tab, loadAnalytics]);

  const handleSaveQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing || !id) return;
    setSaving(true);
    try {
      const confirmRecalculate =
        evaluatedAttemptsCount > 0
          ? window.confirm(
              `This test has ${evaluatedAttemptsCount} evaluated attempt(s). Saving answer key changes will recalculate all student scores and rankings. Continue?`
            )
          : false;

      if (evaluatedAttemptsCount > 0 && !confirmRecalculate) {
        setSaving(false);
        return;
      }

      const res = await api.put<{ question: Question; test: MockTest; recalculatedCount?: number }>(
        `/api/admin/tests/${id}/questions/${editing._id}`,
        {
          questionNumber: editing.questionNumber,
          section: editing.section,
          questionText: editing.questionText,
          options: editing.options,
          correctAnswer: editing.correctAnswer || null,
          acceptedAnswers: editing.acceptedAnswers || (editing.correctAnswer ? [editing.correctAnswer] : []),
          isBonus: Boolean(editing.isBonus),
          isExcluded: Boolean(editing.isExcluded),
          explanation: editing.explanation || '',
          language: editing.language || 'en',
          marks: editing.marks,
          negativeMarks: editing.negativeMarks,
          status: editing.extraction?.status || 'verified',
          confirmRecalculate
        }
      );
      setQuestions((prev) => prev.map((q) => (q._id === editing._id ? res.question : q)));
      setTest(res.test);
      setEditing(null);
      toast(
        'success',
        'Question verified & saved',
        res.recalculatedCount ? `Recalculated ${res.recalculatedCount} attempt(s).` : undefined
      );
    } catch (err) {
      toast('error', 'Save failed', err instanceof ApiError ? err.message : 'Error');
    } finally {
      setSaving(false);
    }
  };

  const handleAddBlankQuestion = async () => {
    if (!id) return;
    try {
      const res = await api.post<{ question: Question; test: MockTest }>(
        `/api/admin/tests/${id}/questions`,
        {
          questionNumber: questions.length + 1,
          section: filterSection !== 'all' ? filterSection : 'General',
          questionText: 'New Question',
          options: { A: 'Option A', B: 'Option B', C: 'Option C', D: 'Option D' }
        }
      );
      setQuestions((prev) => [...prev, res.question]);
      setTest(res.test);
      setEditing(res.question);
    } catch (err) {
      toast('error', 'Add failed', err instanceof ApiError ? err.message : 'Error');
    }
  };

  const handleDeleteQuestion = async (qId: string) => {
    if (!id) return;
    try {
      const res = await api.delete<{ test: MockTest }>(`/api/admin/tests/${id}/questions/${qId}`);
      setQuestions((prev) => prev.filter((q) => q._id !== qId));
      setTest(res.test);
      toast('success', 'Question removed');
    } catch (err) {
      toast('error', 'Delete failed', err instanceof ApiError ? err.message : 'Error');
    }
  };

  const handleUploadImage = async (qId: string, file: File | null) => {
    if (!file || !id) return;
    const fd = new FormData();
    fd.append('image', file);
    try {
      const res = await api.post<{ question: Question; test: MockTest }>(
        `/api/admin/tests/${id}/questions/${qId}/image`,
        fd
      );
      setQuestions((prev) => prev.map((q) => (q._id === qId ? res.question : q)));
      setTest(res.test);
      if (editing?._id === qId) setEditing(res.question);
      toast('success', 'Diagram attached');
    } catch (err) {
      toast('error', 'Image upload failed', err instanceof ApiError ? err.message : 'Error');
    }
  };

  const handleQuickSectionChange = async (q: Question, nextSection: string) => {
    if (!id || !nextSection.trim() || nextSection === q.section) return;
    try {
      const res = await api.put<{ question: Question; test: MockTest }>(
        `/api/admin/tests/${id}/questions/${q._id}`,
        { section: nextSection.trim() }
      );
      setQuestions((prev) => prev.map((item) => (item._id === q._id ? res.question : item)));
      setTest(res.test);
      toast('success', 'Section updated', `Q.${q.questionNumber} → ${nextSection.trim()}`);
    } catch (err) {
      toast('error', 'Section update failed', err instanceof ApiError ? err.message : 'Error');
    }
  };

  const toggleSelectId = (qId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(qId)) next.delete(qId);
      else next.add(qId);
      return next;
    });
  };

  const targetBulkIds = useMemo(() => {
    if (selectedIds.size > 0) return Array.from(selectedIds);
    return filteredQuestions.map((q) => q._id);
  }, [selectedIds, filteredQuestions]);

  const handleBulkSectionOnly = async () => {
    if (!id || !bulkSection.trim()) {
      toast('warning', 'Select or enter a section name');
      return;
    }
    try {
      const res = await api.post<{ test: MockTest; questions: Question[] }>(
        `/api/admin/tests/${id}/questions/bulk`,
        {
          questionIds: targetBulkIds,
          section: bulkSection.trim()
        }
      );
      setTest(res.test);
      setQuestions(res.questions);
      setBulkSection('');
      setSelectedIds(new Set());
      toast('success', 'Bulk section updated', `Assigned ${targetBulkIds.length} question(s) to ${bulkSection.trim()}`);
    } catch (err) {
      toast('error', 'Bulk update failed', err instanceof ApiError ? err.message : 'Error');
    }
  };

  const handleBulkVerify = async () => {
    if (!id) return;
    try {
      const res = await api.post<{ test: MockTest; questions: Question[] }>(
        `/api/admin/tests/${id}/questions/bulk`,
        {
          questionIds: targetBulkIds,
          markVerified: true,
          section: bulkSection.trim() || undefined
        }
      );
      setTest(res.test);
      setQuestions(res.questions);
      setBulkSection('');
      setSelectedIds(new Set());
      toast('success', 'Validated questions verified');
    } catch (err) {
      toast('error', 'Bulk update failed', err instanceof ApiError ? err.message : 'Error');
    }
  };

  const handleBulkReprocess = async () => {
    if (!id || selectedIds.size === 0) return;
    setSaving(true);
    try {
      const res = await api.post<{ test: MockTest; questions: Question[] }>(
        `/api/admin/tests/${id}/questions/bulk`,
        {
          questionIds: Array.from(selectedIds),
          reprocess: true
        }
      );
      setTest(res.test);
      setQuestions(res.questions);
      setSelectedIds(new Set());
      toast('success', 'Selected questions reprocessed');
    } catch (err) {
      toast('error', 'Bulk reprocess failed', err instanceof ApiError ? err.message : 'Error');
    } finally {
      setSaving(false);
    }
  };

  const handleBulkExclude = async () => {
    if (!id || selectedIds.size === 0) return;
    try {
      const res = await api.post<{ test: MockTest; questions: Question[] }>(
        `/api/admin/tests/${id}/questions/bulk`,
        {
          questionIds: Array.from(selectedIds),
          isExcluded: true
        }
      );
      setTest(res.test);
      setQuestions(res.questions);
      setSelectedIds(new Set());
      toast('success', 'Selected questions excluded');
    } catch (err) {
      toast('error', 'Exclude failed', err instanceof ApiError ? err.message : 'Error');
    }
  };

  const handleImportAnswerKey = async () => {
    if (!id) return;
    try {
      let res: { updatedCount: number; questions: Question[] };
      if (answerKeyPdf) {
        const fd = new FormData();
        fd.append('pdf', answerKeyPdf);
        res = await api.post(`/api/admin/tests/${id}/answer-key`, fd);
      } else {
        res = await api.post(`/api/admin/tests/${id}/answer-key`, { answerKeyText });
      }
      setQuestions(res.questions);
      setAnswerKeyText('');
      setAnswerKeyPdf(null);
      toast('success', 'Answer key applied', `Updated ${res.updatedCount} question(s).`);
    } catch (err) {
      toast('error', 'Import failed', err instanceof ApiError ? err.message : 'Error');
    }
  };

  const handleSaveConfig = async (applyMarksToAll: boolean) => {
    if (!id) return;
    try {
      const updated = await api.put<MockTest>(`/api/admin/tests/${id}/exam-config`, {
        marksPerCorrect,
        negativeMarksPerWrong,
        unattemptedMarks,
        qualifyingScore: qualifyingScore.trim() ? Number(qualifyingScore) : null,
        durationMinutes,
        allowSectionNavigation,
        shuffleQuestions,
        revealAnswersAfterSubmit,
        resultReleaseMode,
        rankingPolicy,
        leaderboardDisplayPolicy,
        applyMarksToAll
      });
      setTest(updated);
      if (applyMarksToAll) loadData();
      toast('success', 'Exam configuration saved');
    } catch (err) {
      toast('error', 'Save failed', err instanceof ApiError ? err.message : 'Error');
    }
  };

  const handleReleaseResults = async (released: boolean) => {
    if (!id) return;
    try {
      const updated = await api.post<MockTest>(`/api/admin/tests/${id}/release-results`, { released });
      setTest(updated);
      toast('success', released ? 'Results released to students' : 'Results withheld');
    } catch (err) {
      toast('error', 'Action failed', err instanceof ApiError ? err.message : 'Error');
    }
  };

  const handleReprocessPdf = async () => {
    if (!id) return;
    setSaving(true);
    try {
      const res = await api.post<{ test: MockTest; questions: Question[] }>(
        `/api/admin/tests/${id}/reprocess`,
        { preserveVerified: false }
      );
      setTest(res.test);
      setQuestions(res.questions);
      toast('success', 'PDF Reprocessed', `Extracted ${res.questions.length} clean questions.`);
    } catch (err) {
      toast('error', 'Reprocess failed', err instanceof ApiError ? err.message : 'Error');
    } finally {
      setSaving(false);
    }
  };

  const handleReextractQuestion = async (qId: string) => {
    if (!id) return;
    try {
      const res = await api.post<{ question: Question; test: MockTest }>(
        `/api/admin/tests/${id}/questions/${qId}/reextract`
      );
      setQuestions((prev) => prev.map((q) => (q._id === qId ? res.question : q)));
      setTest(res.test);
      toast('success', `Re-extracted Q.${res.question.questionNumber}`);
    } catch (err) {
      toast('error', 'Re-extract failed', err instanceof ApiError ? err.message : 'Error');
    }
  };

  const handlePublish = async (confirmVerified = false) => {
    if (!id) return;
    try {
      await api.post(`/api/admin/tests/${id}/publish`, {
        status: 'published',
        confirmVerified
      });
      toast('success', 'Mock Test Published', 'Students can now take this interactive exam.');
      navigate('/admin/tests');
    } catch (err) {
      toast('error', 'Quality Check Blocked Publish', err instanceof ApiError ? err.message : 'Error');
    }
  };

  if (loading || !test) {
    return (
      <AdminLayout title="Extraction & Quality Studio">
        <TableSkeleton rows={6} />
      </AdminLayout>
    );
  }

  const summary = test.extractionSummary;
  const verifiedCount = questions.filter((q) => q.extraction?.status === 'verified' && !q.isExcluded).length;
  const reviewCount = questions.filter((q) => q.extraction?.status === 'needs_review' && !q.isExcluded).length;
  const invalidCount = questions.filter(
    (q) => (q.extraction?.status === 'ocr_required' || q.extraction?.status === 'flagged') && !q.isExcluded
  ).length;
  const excludedCount = questions.filter((q) => q.isExcluded).length;
  const queueCount = reviewCount + invalidCount;

  return (
    <AdminLayout title={`Extraction Studio — ${test.title}`}>
      <div className="space-y-5">
        {/* Top Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              onClick={() => navigate('/admin/tests')}
              className="rounded-md border border-neutral-200 bg-white p-1.5 hover:bg-neutral-50 dark:border-neutral-800 dark:bg-neutral-900"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-semibold">{test.title}</h2>
                <Badge variant={statusToVariant(test.status)}>{test.status}</Badge>
              </div>
              <p className="text-xs text-neutral-500">
                {test.testCode} · {test.pdf.originalName} ({test.pdf.pageCount} pages)
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={handleReprocessPdf}
              disabled={saving}
              className="rounded-md border border-neutral-300 bg-white px-3 py-2 text-xs font-medium text-neutral-700 hover:bg-neutral-50 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-200"
            >
              Reprocess PDF
            </button>
            <button
              onClick={() => handlePublish(false)}
              className="inline-flex items-center gap-1.5 rounded-md bg-brand-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-brand-700"
            >
              <Globe className="h-3.5 w-3.5" />
              Verify &amp; Publish Test
            </button>
          </div>
        </div>

        {/* Quality Control Metrics */}
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-7 text-xs">
          <div className="rounded-lg border border-neutral-200 bg-white p-3 dark:border-neutral-800 dark:bg-neutral-900">
            <span className="text-neutral-500 block">PDF Pages</span>
            <span className="text-lg font-semibold tabular-nums">{summary?.totalPages ?? test.pdf.pageCount}</span>
          </div>
          <div className="rounded-lg border border-neutral-200 bg-white p-3 dark:border-neutral-800 dark:bg-neutral-900">
            <span className="text-neutral-500 block">Extracted Qs</span>
            <span className="text-lg font-semibold tabular-nums">{questions.length}</span>
          </div>
          <div className="rounded-lg border border-neutral-200 bg-white p-3 dark:border-neutral-800 dark:bg-neutral-900">
            <span className="text-neutral-500 block">Verified</span>
            <span className="text-lg font-semibold text-emerald-600 tabular-nums">{verifiedCount}</span>
          </div>
          <div className="rounded-lg border border-neutral-200 bg-white p-3 dark:border-neutral-800 dark:bg-neutral-900">
            <span className="text-neutral-500 block">Pending Review</span>
            <span className={`text-lg font-semibold tabular-nums ${reviewCount > 0 ? 'text-amber-600' : 'text-emerald-600'}`}>
              {reviewCount}
            </span>
          </div>
          <div className="rounded-lg border border-neutral-200 bg-white p-3 dark:border-neutral-800 dark:bg-neutral-900">
            <span className="text-neutral-500 block">Invalid / OCR</span>
            <span className={`text-lg font-semibold tabular-nums ${invalidCount > 0 ? 'text-red-600' : 'text-emerald-600'}`}>
              {invalidCount}
            </span>
          </div>
          <div className="rounded-lg border border-neutral-200 bg-white p-3 dark:border-neutral-800 dark:bg-neutral-900">
            <span className="text-neutral-500 block">Excluded</span>
            <span className="text-lg font-semibold text-neutral-500 tabular-nums">{excludedCount}</span>
          </div>
          <div className="rounded-lg border border-neutral-200 bg-white p-3 dark:border-neutral-800 dark:bg-neutral-900">
            <span className="text-neutral-500 block">Missing Options</span>
            <span className={`text-lg font-semibold tabular-nums ${(summary?.missingOptionsCount ?? 0) > 0 ? 'text-amber-600' : 'text-emerald-600'}`}>
              {summary?.missingOptionsCount ?? 0}
            </span>
          </div>
        </div>

        {summary?.numberingWarnings && summary.numberingWarnings.length > 0 && (
          <div className="rounded-md border border-red-200 bg-red-50 p-3 text-xs text-red-800 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300">
            <AlertTriangle className="inline h-4 w-4 mr-1.5" />
            <strong>Numbering Validation:</strong> {summary.numberingWarnings.join(' · ')}
          </div>
        )}

        {summary?.duplicateWarnings && summary.duplicateWarnings.length > 0 && (
          <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/40 dark:text-amber-300">
            <AlertTriangle className="inline h-4 w-4 mr-1.5" />
            <strong>Duplicate Warnings:</strong> {summary.duplicateWarnings.join(' · ')}
          </div>
        )}

        {/* Navigation Tabs */}
        <div className="flex gap-4 border-b border-neutral-200 dark:border-neutral-800 text-xs font-medium">
          <button
            onClick={() => setTab('questions')}
            className={`pb-2.5 border-b-2 ${tab === 'questions' ? 'border-brand-600 text-brand-600' : 'border-transparent text-neutral-500'}`}
          >
            Extracted Questions ({questions.length})
          </button>
          <button
            onClick={() => setTab('config')}
            className={`pb-2.5 border-b-2 ${tab === 'config' ? 'border-brand-600 text-brand-600' : 'border-transparent text-neutral-500'}`}
          >
            <Settings className="inline h-3.5 w-3.5 mr-1" />
            Answer Key &amp; Exam Config
          </button>
          <button
            onClick={() => setTab('analytics')}
            className={`pb-2.5 border-b-2 ${tab === 'analytics' ? 'border-brand-600 text-brand-600' : 'border-transparent text-neutral-500'}`}
          >
            Analytics &amp; Leaderboard
          </button>
          <button
            onClick={() => setTab('pdf')}
            className={`pb-2.5 border-b-2 ${tab === 'pdf' ? 'border-brand-600 text-brand-600' : 'border-transparent text-neutral-500'}`}
          >
            <FileText className="inline h-3.5 w-3.5 mr-1" />
            Original PDF Reference
          </button>
        </div>

        {/* TAB 1: QUESTIONS */}
        {tab === 'questions' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search Q#, text, options..."
                  className="rounded-md border border-neutral-200 bg-white px-2.5 py-1.5 dark:border-neutral-800 dark:bg-neutral-900"
                />
                <select
                  value={filterStatus}
                  onChange={(e) => setFilterStatus(e.target.value as typeof filterStatus)}
                  className="rounded-md border border-neutral-200 bg-white px-2.5 py-1.5 dark:border-neutral-800 dark:bg-neutral-900"
                >
                  <option value="all">All Questions ({questions.length})</option>
                  <option value="review_queue">Review Queue ({queueCount})</option>
                  <option value="needs_review">Pending Review ({reviewCount})</option>
                  <option value="ocr_required">Invalid / OCR ({invalidCount})</option>
                  <option value="verified">Verified ({verifiedCount})</option>
                  <option value="excluded">Excluded ({excludedCount})</option>
                </select>
                <select
                  value={filterSection}
                  onChange={(e) => setFilterSection(e.target.value)}
                  className="rounded-md border border-neutral-200 bg-white px-2.5 py-1.5 dark:border-neutral-800 dark:bg-neutral-900"
                >
                  <option value="all">All Sections</option>
                  {sections.map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
                <label className="inline-flex items-center gap-1.5 rounded-md border border-neutral-200 bg-white px-2.5 py-1.5 cursor-pointer dark:border-neutral-800 dark:bg-neutral-900">
                  <input
                    type="checkbox"
                    checked={showCropPreviewAll}
                    onChange={(e) => setShowCropPreviewAll(e.target.checked)}
                  />
                  <span>Show PDF Crop Preview</span>
                </label>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    if (selectedIds.size === filteredQuestions.length && filteredQuestions.length > 0) {
                      setSelectedIds(new Set());
                    } else {
                      setSelectedIds(new Set(filteredQuestions.map((q) => q._id)));
                    }
                  }}
                  className="rounded-md border border-neutral-300 bg-white px-2.5 py-1.5 font-medium hover:bg-neutral-50 dark:border-neutral-700 dark:bg-neutral-900"
                >
                  {selectedIds.size > 0 && selectedIds.size === filteredQuestions.length
                    ? 'Deselect All'
                    : `Select Filtered (${filteredQuestions.length})`}
                </button>
                <select
                  value={bulkSection}
                  onChange={(e) => setBulkSection(e.target.value)}
                  className="rounded-md border border-neutral-200 bg-white px-2.5 py-1.5 dark:border-neutral-800 dark:bg-neutral-900"
                >
                  <option value="">Bulk assign section...</option>
                  {sections.map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
                <button
                  onClick={handleBulkSectionOnly}
                  disabled={!bulkSection.trim() || targetBulkIds.length === 0}
                  className="rounded-md border border-brand-300 bg-brand-50 px-3 py-1.5 font-medium text-brand-700 hover:bg-brand-100 disabled:opacity-50 dark:border-brand-800 dark:bg-brand-950/40 dark:text-brand-300"
                >
                  Apply Section ({targetBulkIds.length})
                </button>
                <button
                  onClick={handleBulkVerify}
                  disabled={targetBulkIds.length === 0}
                  className="rounded-md border border-emerald-300 bg-emerald-50 px-3 py-1.5 font-medium text-emerald-700 hover:bg-emerald-100 disabled:opacity-50 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-300"
                >
                  <CheckCircle2 className="inline h-3.5 w-3.5 mr-1" />
                  {selectedIds.size > 0 ? `Verify Selected (${selectedIds.size})` : `Verify Validated (${filteredQuestions.length})`}
                </button>
                {selectedIds.size > 0 && (
                  <>
                    <button
                      onClick={handleBulkReprocess}
                      disabled={saving}
                      className="rounded-md border border-neutral-300 bg-white px-3 py-1.5 font-medium hover:bg-neutral-50 dark:border-neutral-700 dark:bg-neutral-900"
                    >
                      Reprocess Selected ({selectedIds.size})
                    </button>
                    <button
                      onClick={handleBulkExclude}
                      className="rounded-md border border-red-300 bg-red-50 px-3 py-1.5 font-medium text-red-700 hover:bg-red-100 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300"
                    >
                      Exclude Selected ({selectedIds.size})
                    </button>
                  </>
                )}
                <button
                  onClick={handleAddBlankQuestion}
                  className="rounded-md bg-neutral-900 px-3 py-1.5 font-medium text-white hover:bg-neutral-800 dark:bg-brand-600"
                >
                  <Plus className="inline h-3.5 w-3.5 mr-1" />
                  Add Question
                </button>
              </div>
            </div>

            {paginatedQuestions.length === 0 ? (
              <div className="rounded-lg border border-neutral-200 bg-white p-8 text-center text-xs text-neutral-500 dark:border-neutral-800 dark:bg-neutral-900">
                No questions match the current search or filter criteria.
              </div>
            ) : (
            <div className="space-y-3">
              {paginatedQuestions.map((q) => {
                const combinedText = `${q.questionText} ${q.options.A} ${q.options.B} ${q.options.C} ${q.options.D}`;
                const hindiCheck = detectCorruptedDevanagari(combinedText);
                const missingOpts = (['A', 'B', 'C', 'D'] as AnswerOption[]).filter((k) => !q.options[k]).length;
                const isHi = q.language === 'hi' || q.language === 'bilingual' || /[\u0900-\u097F]/.test(combinedText);
                const hasCropPreview =
                  showCropPreviewAll &&
                  (Boolean(q.questionImage?.storedName) ||
                    (Boolean(q.extraction?.sourceCrop) &&
                      (isHi || q.extraction?.status !== 'verified')));
                return (
                <div
                  key={q._id}
                  className={`rounded-lg border bg-white p-4 dark:bg-neutral-900 ${
                    q.isExcluded
                      ? 'border-neutral-200/60 opacity-60 dark:border-neutral-800/60'
                      : selectedIds.has(q._id)
                      ? 'border-brand-500 ring-1 ring-brand-500/30 dark:border-brand-500'
                      : 'border-neutral-200 dark:border-neutral-800'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <input
                        type="checkbox"
                        checked={selectedIds.has(q._id)}
                        onChange={() => toggleSelectId(q._id)}
                        aria-label={`Select question ${q.questionNumber}`}
                        className="rounded border-neutral-300 text-brand-600 focus:ring-brand-500"
                      />
                      <span className="font-mono font-semibold text-brand-600">Q.{q.questionNumber}</span>
                      <select
                        value={q.section}
                        onChange={(e) => handleQuickSectionChange(q, e.target.value)}
                        aria-label={`Section for question ${q.questionNumber}`}
                        className="rounded border border-neutral-200 bg-neutral-50 px-2 py-0.5 text-[11px] font-medium text-neutral-800 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-200"
                      >
                        {sections.map((s) => (
                          <option key={s} value={s}>{s}</option>
                        ))}
                      </select>
                      <Badge
                        variant={
                          q.extraction?.status === 'verified'
                            ? 'green'
                            : q.extraction?.status === 'ocr_required' || q.extraction?.status === 'flagged'
                            ? 'red'
                            : 'amber'
                        }
                      >
                        {q.extraction?.status === 'verified'
                          ? 'Verified'
                          : q.extraction?.status === 'flagged'
                          ? 'Extraction Failed'
                          : q.extraction?.status === 'ocr_required'
                          ? 'Extraction Failed / OCR'
                          : 'Needs Review'}
                      </Badge>
                      {q.correctAnswer && (
                        <Badge variant="blue">Ans: {q.correctAnswer}</Badge>
                      )}
                      {missingOpts > 0 && (
                        <Badge variant="red">{missingOpts} Missing Option{missingOpts > 1 ? 's' : ''}</Badge>
                      )}
                      {hindiCheck.corrupted && (
                        <Badge variant="red">Hindi Corrupted</Badge>
                      )}
                      {q.extraction?.flags?.map((f) => (
                        <span key={f} className="rounded bg-red-50 px-1.5 py-0.5 text-[10px] font-mono text-red-600 dark:bg-red-950/40 dark:text-red-300">
                          {f}
                        </span>
                      ))}
                    </div>
                    <div className="flex items-center gap-1.5 text-xs">
                      <label className="cursor-pointer rounded border border-neutral-200 px-2 py-1 hover:bg-neutral-50 dark:border-neutral-700">
                        <ImagePlus className="inline h-3.5 w-3.5 mr-1" />
                        Diagram
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={(e) => handleUploadImage(q._id, e.target.files?.[0] || null)}
                        />
                      </label>
                      <button
                        onClick={() => handleReextractQuestion(q._id)}
                        className="rounded border border-neutral-200 px-2 py-1 hover:bg-neutral-50 dark:border-neutral-700"
                        title="Re-extract this question from original PDF"
                      >
                        Re-extract
                      </button>
                      <button
                        onClick={() => {
                          setEditing(q);
                          setShowPdfCropper(
                            q.extraction?.status === 'ocr_required' ||
                              q.extraction?.status === 'flagged' ||
                              q.language === 'hi' ||
                              q.language === 'bilingual'
                          );
                        }}
                        className="rounded border border-neutral-200 px-2.5 py-1 font-medium hover:bg-neutral-50 dark:border-neutral-700"
                      >
                        Edit
                      </button>
                      <button
                        onClick={() => handleDeleteQuestion(q._id)}
                        className="rounded p-1 text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className={`mt-2.5 grid gap-4 ${hasCropPreview ? 'grid-cols-1 lg:grid-cols-12 items-start' : 'grid-cols-1'}`}>
                    <div className={hasCropPreview ? 'lg:col-span-7 min-w-0' : 'min-w-0'}>
                      <p
                        lang={isHi ? 'hi' : undefined}
                        className={`text-sm text-neutral-900 dark:text-neutral-100 whitespace-pre-line ${
                          isHi ? 'font-devanagari text-[15px] leading-[1.75]' : 'font-sans'
                        }`}
                      >
                        {normalizeDevanagariText(q.questionText)}
                      </p>

                      <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                        {(['A', 'B', 'C', 'D'] as AnswerOption[]).map((opt) => (
                          <div
                            key={opt}
                            lang={isHi ? 'hi' : undefined}
                            className={`rounded border px-3 py-1.5 ${
                              isHi ? 'font-devanagari text-[13px]' : 'font-sans'
                            } ${
                              q.correctAnswer === opt
                                ? 'border-emerald-300 bg-emerald-50/70 dark:border-emerald-800 dark:bg-emerald-950/30'
                                : 'border-neutral-200 bg-neutral-50/50 dark:border-neutral-800 dark:bg-neutral-950/50'
                            }`}
                          >
                            <span className="font-semibold mr-1.5">({opt})</span>
                            {normalizeDevanagariText(q.options[opt]) || <span className="text-red-500 italic">Missing option</span>}
                          </div>
                        ))}
                      </div>
                    </div>

                    {hasCropPreview && (
                      <div className="lg:col-span-5 rounded-md border border-neutral-200 bg-neutral-50 p-2.5 dark:border-neutral-800 dark:bg-neutral-950">
                        <div className="mb-1.5 flex items-center justify-between text-[11px] text-neutral-500">
                          <span className="font-medium">
                            Original PDF Crop (Page {q.extraction?.sourceCrop?.page ?? q.extraction?.sourcePage ?? 1})
                          </span>
                          {q.extraction?.sourceCrop && !q.questionImage?.storedName && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditing(q);
                                setShowPdfCropper(true);
                              }}
                              className="text-brand-600 hover:underline font-medium"
                            >
                              Adjust Crop
                            </button>
                          )}
                        </div>
                        <PdfQuestionCrop
                          imageUrl={
                            q.questionImage?.storedName
                              ? `/api/admin/tests/${id}/questions/${q._id}/image`
                              : undefined
                          }
                          pdfUrl={id ? `/api/admin/tests/${id}/pdf` : undefined}
                          sourceCrop={q.extraction?.sourceCrop}
                          alt={`Original PDF crop for Question ${q.questionNumber}`}
                          maxHeightClass="max-h-64"
                        />
                      </div>
                    )}
                  </div>
                </div>
                );
              })}
            </div>
            )}

            {filteredQuestions.length > limit && (
              <div className="overflow-hidden rounded-lg border border-neutral-200 dark:border-neutral-800">
                <Pagination
                  page={page}
                  limit={limit}
                  total={filteredQuestions.length}
                  onPageChange={setPage}
                  itemLabel="questions"
                />
              </div>
            )}
          </div>
        )}

        {/* TAB 2: ANSWER KEY & CONFIG */}
        {tab === 'config' && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <div className="rounded-lg border border-neutral-200 bg-white p-5 space-y-4 dark:border-neutral-800 dark:bg-neutral-900">
              <div className="flex items-center gap-2">
                <KeyRound className="h-4 w-4 text-brand-600" />
                <h3 className="text-sm font-semibold">Import Answer Key</h3>
              </div>
              <p className="text-xs text-neutral-500">
                Upload an answer-key PDF or paste mappings (e.g., <code>1. A, 2. C, 3. B</code>). Missing answers are never invented.
              </p>
              <input
                type="file"
                accept="application/pdf,.pdf"
                onChange={(e) => setAnswerKeyPdf(e.target.files?.[0] || null)}
                className="block w-full text-xs"
              />
              <textarea
                rows={4}
                value={answerKeyText}
                onChange={(e) => setAnswerKeyText(e.target.value)}
                placeholder="1. A&#10;2. C&#10;3. B&#10;4. D"
                className="w-full rounded-md border border-neutral-300 p-2.5 text-xs font-mono dark:border-neutral-700 dark:bg-neutral-950"
              />
              <button
                onClick={handleImportAnswerKey}
                className="rounded-md bg-brand-600 px-4 py-2 text-xs font-medium text-white hover:bg-brand-700"
              >
                Apply Answer Key
              </button>
            </div>

            <div className="rounded-lg border border-neutral-200 bg-white p-5 space-y-4 dark:border-neutral-800 dark:bg-neutral-900">
              <h3 className="text-sm font-semibold">Exam Rules &amp; Marking Scheme</h3>
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="font-medium">Marks per Correct</label>
                  <input
                    type="number"
                    step="0.25"
                    value={marksPerCorrect}
                    onChange={(e) => setMarksPerCorrect(Number(e.target.value))}
                    className="mt-1 w-full rounded-md border border-neutral-300 px-3 py-1.5 dark:border-neutral-700 dark:bg-neutral-950"
                  />
                </div>
                <div>
                  <label className="font-medium">Negative Marks per Wrong</label>
                  <input
                    type="number"
                    step="0.25"
                    value={negativeMarksPerWrong}
                    onChange={(e) => setNegativeMarksPerWrong(Number(e.target.value))}
                    className="mt-1 w-full rounded-md border border-neutral-300 px-3 py-1.5 dark:border-neutral-700 dark:bg-neutral-950"
                  />
                </div>
                <div>
                  <label className="font-medium">Unattempted Marks</label>
                  <input
                    type="number"
                    step="0.25"
                    value={unattemptedMarks}
                    onChange={(e) => setUnattemptedMarks(Number(e.target.value))}
                    className="mt-1 w-full rounded-md border border-neutral-300 px-3 py-1.5 dark:border-neutral-700 dark:bg-neutral-950"
                  />
                </div>
                <div>
                  <label className="font-medium">Qualifying Score</label>
                  <input
                    type="number"
                    step="0.25"
                    value={qualifyingScore}
                    onChange={(e) => setQualifyingScore(e.target.value)}
                    placeholder="Optional"
                    className="mt-1 w-full rounded-md border border-neutral-300 px-3 py-1.5 dark:border-neutral-700 dark:bg-neutral-950"
                  />
                </div>
                <div>
                  <label className="font-medium">Duration (minutes)</label>
                  <input
                    type="number"
                    min={1}
                    value={durationMinutes}
                    onChange={(e) => setDurationMinutes(Number(e.target.value))}
                    className="mt-1 w-full rounded-md border border-neutral-300 px-3 py-1.5 dark:border-neutral-700 dark:bg-neutral-950"
                  />
                </div>
                <div>
                  <label className="font-medium">Result Release Mode</label>
                  <select
                    value={resultReleaseMode}
                    onChange={(e) => setResultReleaseMode(e.target.value as typeof resultReleaseMode)}
                    className="mt-1 w-full rounded-md border border-neutral-300 px-2 py-1.5 dark:border-neutral-700 dark:bg-neutral-950"
                  >
                    <option value="immediate">Immediate</option>
                    <option value="after_window">After Test Window</option>
                    <option value="manual">Manual Release</option>
                  </select>
                </div>
                <div>
                  <label className="font-medium">Attempt Ranking Policy</label>
                  <select
                    value={rankingPolicy}
                    onChange={(e) => setRankingPolicy(e.target.value as typeof rankingPolicy)}
                    className="mt-1 w-full rounded-md border border-neutral-300 px-2 py-1.5 dark:border-neutral-700 dark:bg-neutral-950"
                  >
                    <option value="best">Best Score</option>
                    <option value="first">First Attempt</option>
                    <option value="latest">Latest Attempt</option>
                  </select>
                </div>
                <div>
                  <label className="font-medium">Leaderboard Display</label>
                  <select
                    value={leaderboardDisplayPolicy}
                    onChange={(e) => setLeaderboardDisplayPolicy(e.target.value as typeof leaderboardDisplayPolicy)}
                    className="mt-1 w-full rounded-md border border-neutral-300 px-2 py-1.5 dark:border-neutral-700 dark:bg-neutral-950"
                  >
                    <option value="full_name">Full Name</option>
                    <option value="masked">Masked Name</option>
                    <option value="student_code">Student Code Only</option>
                  </select>
                </div>
              </div>
              <div className="flex flex-wrap gap-2 pt-2">
                <button
                  onClick={() => handleReleaseResults(!test.examConfig?.resultsReleased)}
                  className="rounded-md border border-brand-300 bg-brand-50 px-3 py-1.5 text-xs font-medium text-brand-700 dark:border-brand-800 dark:bg-brand-950/40 dark:text-brand-300"
                >
                  {test.examConfig?.resultsReleased ? 'Withhold Results' : 'Release Results Now'}
                </button>
              </div>
              <div className="space-y-2 text-xs">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={allowSectionNavigation}
                    onChange={(e) => setAllowSectionNavigation(e.target.checked)}
                  />
                  Allow Free Section Navigation
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={shuffleQuestions}
                    onChange={(e) => setShuffleQuestions(e.target.checked)}
                  />
                  Shuffle Question Order
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={revealAnswersAfterSubmit}
                    onChange={(e) => setRevealAnswersAfterSubmit(e.target.checked)}
                  />
                  Reveal Answers &amp; Solutions After Submission
                </label>
              </div>
              <div className="flex gap-2">
                <button
                  onClick={() => handleSaveConfig(false)}
                  className="rounded-md border border-neutral-300 px-3.5 py-2 text-xs font-medium dark:border-neutral-700"
                >
                  Save Settings
                </button>
                <button
                  onClick={() => handleSaveConfig(true)}
                  className="rounded-md bg-brand-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-brand-700"
                >
                  Save &amp; Apply Marks to All Questions
                </button>
              </div>
            </div>
          </div>
        )}

        {/* TAB: ANALYTICS & LEADERBOARD */}
        {tab === 'analytics' && analytics && (
          <div className="space-y-5">
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
              <div className="rounded-lg border border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-neutral-900">
                <span className="text-neutral-500 block">Participants</span>
                <span className="text-xl font-semibold">{analytics.summary.totalParticipants}</span>
              </div>
              <div className="rounded-lg border border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-neutral-900">
                <span className="text-neutral-500 block">Highest Score</span>
                <span className="text-xl font-semibold text-emerald-600">{analytics.summary.highestScore}</span>
              </div>
              <div className="rounded-lg border border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-neutral-900">
                <span className="text-neutral-500 block">Average Score</span>
                <span className="text-xl font-semibold">{analytics.summary.averageScore}</span>
              </div>
              <div className="rounded-lg border border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-neutral-900">
                <span className="text-neutral-500 block">Lowest Score</span>
                <span className="text-xl font-semibold text-red-600">{analytics.summary.lowestScore}</span>
              </div>
              <div className="rounded-lg border border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-neutral-900">
                <span className="text-neutral-500 block">Pass %</span>
                <span className="text-xl font-semibold">
                  {analytics.summary.passPercentage !== null ? `${analytics.summary.passPercentage}%` : 'N/A'}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="rounded-lg border border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-neutral-900">
                <h3 className="text-sm font-semibold mb-3">Most Difficult Questions</h3>
                <div className="divide-y divide-neutral-100 dark:divide-neutral-800 text-xs">
                  {analytics.mostDifficultQuestions.map((q) => (
                    <div key={q.questionId} className="py-2 flex items-center justify-between gap-2">
                      <span className="truncate">
                        <strong>Q.{q.questionNumber}</strong> ({q.section}) — {q.questionText}
                      </span>
                      <span className="shrink-0 font-mono text-red-600">
                        {q.incorrectPercent}% wrong
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="rounded-lg border border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-neutral-900">
                <h3 className="text-sm font-semibold mb-3">Top Leaderboard</h3>
                <div className="divide-y divide-neutral-100 dark:divide-neutral-800 text-xs">
                  {analytics.leaderboard.slice(0, 10).map((row) => (
                    <div key={row.attemptId} className="py-2 flex items-center justify-between">
                      <span>
                        <strong className="font-mono mr-2">#{row.rank}</strong>
                        {row.displayName}
                      </span>
                      <span className="font-mono font-semibold">
                        {row.totalScore}/{row.maxScore} ({row.accuracyPercent}%)
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: ORIGINAL PDF */}
        {tab === 'pdf' && (
          <div className="rounded-lg border border-neutral-200 bg-white overflow-hidden dark:border-neutral-800 dark:bg-neutral-900">
            <iframe
              src={`/api/admin/tests/${id}/pdf`}
              title="Original Question Paper PDF"
              className="w-full h-[75vh]"
            />
          </div>
        )}
      </div>

      {/* Edit Question Modal */}
      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-neutral-950/60 p-4">
          <form
            onSubmit={handleSaveQuestion}
            className="w-full max-w-4xl max-h-[92vh] overflow-y-auto rounded-lg border border-neutral-200 bg-white p-5 space-y-4 dark:border-neutral-800 dark:bg-neutral-900"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold">Edit Question #{editing.questionNumber}</h3>
              <button
                type="button"
                onClick={() => setShowPdfCropper((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-md border border-brand-300 bg-brand-50 px-3 py-1 text-xs font-medium text-brand-700 hover:bg-brand-100 dark:border-brand-800 dark:bg-brand-950/40 dark:text-brand-300"
              >
                <FileText className="h-3.5 w-3.5" />
                {showPdfCropper ? 'Hide Original PDF & Hindi OCR' : 'Original PDF Page & Hindi OCR / Crop'}
              </button>
            </div>

            {showPdfCropper && id && (
              <PdfPageCropper
                testId={id}
                questionId={editing._id}
                initialPage={editing.extraction?.sourceCrop?.page || editing.extraction?.sourcePage || 1}
                totalPages={test.pdf.pageCount}
                initialCrop={editing.extraction?.sourceCrop}
                onOcrText={(ocrText) =>
                  setEditing((prev) =>
                    prev
                      ? {
                          ...prev,
                          questionText: ocrText
                        }
                      : null
                  )
                }
                onDiagramAttached={() => loadData()}
              />
            )}

            <div className="grid grid-cols-2 sm:grid-cols-6 gap-3 text-xs">
              <div>
                <label className="font-medium">Q. Number</label>
                <input
                  type="number"
                  min={1}
                  value={editing.questionNumber}
                  onChange={(e) => setEditing({ ...editing, questionNumber: Number(e.target.value) })}
                  className="mt-1 w-full rounded-md border border-neutral-300 px-2.5 py-1.5 dark:border-neutral-700 dark:bg-neutral-950"
                />
              </div>
              <div className="col-span-2">
                <label className="font-medium">Section</label>
                <select
                  value={sections.includes(editing.section) ? editing.section : '__custom__'}
                  onChange={(e) => {
                    if (e.target.value !== '__custom__') {
                      setEditing({ ...editing, section: e.target.value });
                    }
                  }}
                  className="mt-1 w-full rounded-md border border-neutral-300 px-2.5 py-1.5 dark:border-neutral-700 dark:bg-neutral-950"
                >
                  {sections.map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                  {!sections.includes(editing.section) && (
                    <option value="__custom__">{editing.section}</option>
                  )}
                </select>
              </div>
              <div>
                <label className="font-medium">Correct Answer</label>
                <select
                  value={editing.correctAnswer || ''}
                  onChange={(e) =>
                    setEditing({
                      ...editing,
                      correctAnswer: (e.target.value || null) as AnswerOption | null
                    })
                  }
                  className="mt-1 w-full rounded-md border border-neutral-300 px-2.5 py-1.5 dark:border-neutral-700 dark:bg-neutral-950"
                >
                  <option value="">Not Set</option>
                  <option value="A">Option A</option>
                  <option value="B">Option B</option>
                  <option value="C">Option C</option>
                  <option value="D">Option D</option>
                </select>
              </div>
              <div>
                <label className="font-medium">Language</label>
                <select
                  value={editing.language || 'en'}
                  onChange={(e) =>
                    setEditing({
                      ...editing,
                      language: e.target.value as Question['language']
                    })
                  }
                  className="mt-1 w-full rounded-md border border-neutral-300 px-2.5 py-1.5 dark:border-neutral-700 dark:bg-neutral-950"
                >
                  <option value="en">English</option>
                  <option value="hi">Hindi (हिंदी)</option>
                  <option value="bilingual">Bilingual</option>
                </select>
              </div>
              <div>
                <label className="font-medium">Status</label>
                <select
                  value={editing.extraction?.status || 'verified'}
                  onChange={(e) =>
                    setEditing({
                      ...editing,
                      extraction: {
                        confidence: editing.extraction?.confidence ?? 1,
                        flags: editing.extraction?.flags ?? [],
                        sourcePage: editing.extraction?.sourcePage ?? 1,
                        status: e.target.value as NonNullable<Question['extraction']>['status']
                      }
                    })
                  }
                  className="mt-1 w-full rounded-md border border-neutral-300 px-2.5 py-1.5 dark:border-neutral-700 dark:bg-neutral-950"
                >
                  <option value="verified">Verified</option>
                  <option value="needs_review">Needs Review</option>
                  <option value="ocr_required">Extraction Failed / OCR</option>
                  <option value="flagged">Extraction Failed</option>
                </select>
              </div>
            </div>

            <div className="text-xs">
              <label className="font-medium">Question Text</label>
              <textarea
                rows={3}
                required
                lang={editing.language === 'hi' ? 'hi' : undefined}
                value={editing.questionText}
                onChange={(e) => setEditing({ ...editing, questionText: e.target.value })}
                className="mt-1 w-full rounded-md border border-neutral-300 p-2.5 text-sm font-devanagari dark:border-neutral-700 dark:bg-neutral-950"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              {(['A', 'B', 'C', 'D'] as AnswerOption[]).map((opt) => (
                <div key={opt}>
                  <label className="font-medium">Option {opt}</label>
                  <input
                    type="text"
                    lang={editing.language === 'hi' ? 'hi' : undefined}
                    value={editing.options[opt]}
                    onChange={(e) =>
                      setEditing({
                        ...editing,
                        options: { ...editing.options, [opt]: e.target.value }
                      })
                    }
                    className="mt-1 w-full rounded-md border border-neutral-300 px-2.5 py-1.5 font-devanagari dark:border-neutral-700 dark:bg-neutral-950"
                  />
                </div>
              ))}
            </div>

            {/* Live Hindi / Unicode Preview */}
            {(() => {
              const combined = `${editing.questionText} ${editing.options.A} ${editing.options.B} ${editing.options.C} ${editing.options.D}`;
              const check = detectCorruptedDevanagari(combined);
              if (!/[\u0900-\u097F]/.test(combined) && !check.corrupted) return null;
              return (
                <div
                  className={`rounded-md border p-3 text-xs space-y-1.5 ${
                    check.corrupted
                      ? 'border-red-300 bg-red-50/70 dark:border-red-900 dark:bg-red-950/30'
                      : 'border-neutral-200 bg-neutral-50 dark:border-neutral-800 dark:bg-neutral-950'
                  }`}
                >
                  <div className="flex items-center justify-between font-semibold">
                    <span>Hindi / Devanagari Live Preview</span>
                    {check.corrupted ? (
                      <span className="text-red-600">Warning: {check.reasons.join(', ')}</span>
                    ) : (
                      <span className="text-emerald-600">Clean UTF-8 Devanagari</span>
                    )}
                  </div>
                  <p lang="hi" className="font-devanagari text-sm leading-[1.75] text-neutral-900 dark:text-neutral-100">
                    {normalizeDevanagariText(editing.questionText)}
                  </p>
                </div>
              );
            })()}

            <div className="flex flex-wrap gap-4 text-xs">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={Boolean(editing.isBonus)}
                  onChange={(e) => setEditing({ ...editing, isBonus: e.target.checked })}
                />
                Mark as Bonus Question (Full marks to all)
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={Boolean(editing.isExcluded)}
                  onChange={(e) => setEditing({ ...editing, isExcluded: e.target.checked })}
                />
                Exclude Question from Evaluation
              </label>
            </div>

            <div className="text-xs">
              <label className="font-medium">Explanation (optional)</label>
              <textarea
                rows={2}
                value={editing.explanation || ''}
                onChange={(e) => setEditing({ ...editing, explanation: e.target.value })}
                className="mt-1 w-full rounded-md border border-neutral-300 p-2 dark:border-neutral-700 dark:bg-neutral-950"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="rounded-md border border-neutral-300 px-3 py-1.5 text-xs dark:border-neutral-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 rounded-md bg-brand-600 px-4 py-1.5 text-xs font-medium text-white hover:bg-brand-700"
              >
                <Save className="h-3.5 w-3.5" />
                {saving ? 'Saving...' : 'Save & Verify'}
              </button>
            </div>
          </form>
        </div>
      )}
    </AdminLayout>
  );
}
