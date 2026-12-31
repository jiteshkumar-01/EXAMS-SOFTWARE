import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Download, FileText, ShieldAlert, UploadCloud, X } from 'lucide-react';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { AdminLayout } from '../../components/layout/AdminLayout';
import { api, ApiError } from '../../services/api';
import { useToast } from '../../contexts/ToastContext';
import { TestCategory } from '../../types';
import { formatBytes } from '../../utils/format';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorker;

export function AdminUploadTestPage() {
  const navigate = useNavigate();
  const { toast } = useToast();

  const [file, setFile] = useState<File | null>(null);
  const [answerKeyFile, setAnswerKeyFile] = useState<File | null>(null);
  const [detectedPages, setDetectedPages] = useState<number | null>(null);
  const [categories, setCategories] = useState<TestCategory[]>([]);

  const [title, setTitle] = useState('');
  const [subject, setSubject] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [description, setDescription] = useState('');
  const [durationMinutes, setDurationMinutes] = useState(60);
  const [maxAttempts, setMaxAttempts] = useState(1);
  const [marksPerCorrect, setMarksPerCorrect] = useState(2);
  const [negativeMarksPerWrong, setNegativeMarksPerWrong] = useState(0.5);
  const [unattemptedMarks, setUnattemptedMarks] = useState(0);
  const [qualifyingScore, setQualifyingScore] = useState('');
  const [resultReleaseMode, setResultReleaseMode] = useState<'immediate' | 'after_window' | 'manual'>('immediate');
  const [availableFrom, setAvailableFrom] = useState('');
  const [availableUntil, setAvailableUntil] = useState('');
  const [instructions, setInstructions] = useState(
    'Select one option per question. Use Save & Next to record your answer, or Mark for Review to revisit later.'
  );
  const [requireFullscreen, setRequireFullscreen] = useState(true);
  const [lockOnTabSwitch, setLockOnTabSwitch] = useState(true);
  const [lockOnFullscreenExit, setLockOnFullscreenExit] = useState(true);
  const [lockOnBackNavigation, setLockOnBackNavigation] = useState(true);

  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    api.get<TestCategory[]>('/api/admin/categories').then(setCategories).catch(() => {});
  }, []);

  const handleFileSelect = async (selected: File | null) => {
    if (!selected) return;
    if (selected.type !== 'application/pdf' && !selected.name.toLowerCase().endsWith('.pdf')) {
      toast('error', 'Invalid file type', 'Please select a valid PDF document.');
      return;
    }

    setFile(selected);
    if (!title) {
      setTitle(selected.name.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' '));
    }

    try {
      const arrayBuf = await selected.arrayBuffer();
      const pdf = await pdfjsLib.getDocument({ data: arrayBuf }).promise;
      setDetectedPages(pdf.numPages);
    } catch {
      setDetectedPages(null);
      toast('warning', 'PDF preview note', 'Server will validate PDF pages upon upload.');
    }
  };

  const submitForm = async (publishNow: boolean) => {
    if (!file) {
      toast('error', 'PDF required', 'Please select a question paper PDF first.');
      return;
    }
    if (!title.trim() || !subject.trim()) {
      toast('error', 'Missing details', 'Test title and subject are required.');
      return;
    }

    setSubmitting(true);
    try {
      const formData = new FormData();
      formData.append('pdf', file);
      if (answerKeyFile) formData.append('answerKeyPdf', answerKeyFile);
      formData.append('title', title.trim());
      formData.append('subject', subject.trim());
      if (categoryId) formData.append('categoryId', categoryId);
      formData.append('description', description.trim());
      formData.append('durationMinutes', String(durationMinutes));
      formData.append('maxAttempts', String(maxAttempts));
      formData.append('marksPerCorrect', String(marksPerCorrect));
      formData.append('negativeMarksPerWrong', String(negativeMarksPerWrong));
      formData.append('unattemptedMarks', String(unattemptedMarks));
      if (qualifyingScore.trim()) formData.append('qualifyingScore', qualifyingScore.trim());
      formData.append('resultReleaseMode', resultReleaseMode);
      formData.append('instructions', instructions.trim());
      formData.append('status', publishNow ? 'published' : 'draft');
      if (availableFrom) formData.append('availableFrom', new Date(availableFrom).toISOString());
      if (availableUntil) formData.append('availableUntil', new Date(availableUntil).toISOString());
      formData.append(
        'securityPolicy',
        JSON.stringify({
          requireFullscreen,
          lockOnTabSwitch,
          lockOnFullscreenExit,
          lockOnBackNavigation,
          maxFocusWarnings: 3
        })
      );

      const created = await api.post<{ _id: string }>('/api/admin/tests/upload', formData);
      toast(
        'success',
        'PDF Extracted & Mock Test Created',
        'Review extracted questions and verify before publishing.'
      );
      navigate(`/admin/tests/${created._id}/review`);
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : err instanceof Error
          ? err.message
          : 'Unable to upload PDF.';
      toast('error', 'Upload failed', msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AdminLayout title="Upload PDF Mock Test">
      <div className="max-w-3xl mx-auto space-y-6">
        <div>
          <h2 className="text-lg font-semibold text-neutral-900 dark:text-neutral-100">
            Create Mock Test from PDF
          </h2>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-neutral-500 dark:text-neutral-400">
            Upload your original question paper PDF. Metadata and page count are extracted automatically.
          </p>
          <a
            href="/api/admin/tests/template/ssc-gd-pdf"
            download="SSC-GD-Mock-Test-Template.pdf"
            className="inline-flex items-center gap-1.5 rounded-md border border-brand-300 bg-brand-50 px-3 py-1.5 text-xs font-medium text-brand-700 hover:bg-brand-100 dark:border-brand-800 dark:bg-brand-950/40 dark:text-brand-300"
          >
            <Download className="h-3.5 w-3.5" />
            Download SSC GD PDF Template
          </a>
        </div>

        {/* Dropzone */}
        <div className="rounded-lg border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-neutral-900">
          {!file ? (
            <label
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                handleFileSelect(e.dataTransfer.files?.[0] || null);
              }}
              className="flex cursor-pointer flex-col items-center justify-center rounded-md border-2 border-dashed border-neutral-300 px-6 py-10 text-center hover:border-brand-500 dark:border-neutral-700"
            >
              <UploadCloud className="h-8 w-8 text-brand-600" />
              <p className="mt-2 text-sm font-medium text-neutral-900 dark:text-neutral-100">
                Click to select or drag &amp; drop a PDF file
              </p>
              <p className="mt-1 text-xs text-neutral-500">
                Supports text-based and scanned PDFs. Original formatting is preserved.
              </p>
              <input
                type="file"
                accept="application/pdf,.pdf"
                className="hidden"
                onChange={(e) => handleFileSelect(e.target.files?.[0] || null)}
              />
            </label>
          ) : (
            <div className="flex items-center justify-between rounded-md border border-brand-200 bg-brand-50/50 p-3.5 dark:border-brand-900 dark:bg-brand-950/30">
              <div className="flex items-center gap-3 min-w-0">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-brand-600 text-white">
                  <FileText className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-neutral-900 dark:text-neutral-100">
                    {file.name}
                  </p>
                  <p className="text-xs text-neutral-500 dark:text-neutral-400">
                    {formatBytes(file.size)}
                    {detectedPages !== null ? ` · ${detectedPages} pages detected` : ''}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setFile(null);
                  setDetectedPages(null);
                }}
                className="rounded p-1 text-neutral-500 hover:bg-neutral-200/60 dark:hover:bg-neutral-800"
                aria-label="Remove PDF"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}
        </div>

        {/* Answer Key PDF Upload (Dual Upload) */}
        <div className="rounded-lg border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-neutral-900">
          <div className="flex items-center justify-between mb-3">
            <div>
              <h3 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
                B. Answer Key PDF (For Automatic Evaluation)
              </h3>
              <p className="text-xs text-neutral-500">
                Upload the matching Answer Key PDF to automatically map correct answers by question number.
              </p>
            </div>
          </div>
          {!answerKeyFile ? (
            <label className="flex cursor-pointer items-center justify-between rounded-md border border-dashed border-neutral-300 px-4 py-3 text-xs hover:border-brand-500 dark:border-neutral-700">
              <span className="text-neutral-600 dark:text-neutral-400">
                Click to select Answer Key PDF (optional now, can also import in Review Studio)
              </span>
              <span className="rounded bg-neutral-100 px-2.5 py-1 font-medium text-neutral-700 dark:bg-neutral-800 dark:text-neutral-200">
                Browse PDF
              </span>
              <input
                type="file"
                accept="application/pdf,.pdf"
                className="hidden"
                onChange={(e) => setAnswerKeyFile(e.target.files?.[0] || null)}
              />
            </label>
          ) : (
            <div className="flex items-center justify-between rounded-md border border-emerald-200 bg-emerald-50/50 p-3 text-xs dark:border-emerald-900 dark:bg-emerald-950/30">
              <span className="font-medium text-emerald-800 dark:text-emerald-300">
                {answerKeyFile.name} ({formatBytes(answerKeyFile.size)})
              </span>
              <button
                type="button"
                onClick={() => setAnswerKeyFile(null)}
                className="text-neutral-500 hover:text-neutral-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}
        </div>

        {/* Test Configuration */}
        <div className="rounded-lg border border-neutral-200 bg-white p-5 space-y-4 dark:border-neutral-800 dark:bg-neutral-900">
          <h3 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
            Test Settings
          </h3>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300">
                Test Title *
              </label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., JEE Advanced Physics Mock Test #4"
                className="mt-1 w-full rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm dark:border-neutral-700 dark:bg-neutral-950"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300">
                Subject *
              </label>
              <input
                type="text"
                required
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="e.g., Physics"
                className="mt-1 w-full rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm dark:border-neutral-700 dark:bg-neutral-950"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300">
                Category
              </label>
              <select
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                className="mt-1 w-full rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm dark:border-neutral-700 dark:bg-neutral-950"
              >
                <option value="">Select category (optional)</option>
                {categories.map((c) => (
                  <option key={c._id} value={c._id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300">
                Duration (minutes) *
              </label>
              <input
                type="number"
                min={1}
                max={600}
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(Number(e.target.value))}
                className="mt-1 w-full rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm dark:border-neutral-700 dark:bg-neutral-950"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300">
                Maximum Attempts *
              </label>
              <input
                type="number"
                min={1}
                max={50}
                value={maxAttempts}
                onChange={(e) => setMaxAttempts(Number(e.target.value))}
                className="mt-1 w-full rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm dark:border-neutral-700 dark:bg-neutral-950"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300">
                Marks per Correct
              </label>
              <input
                type="number"
                step="0.01"
                value={marksPerCorrect}
                onChange={(e) => setMarksPerCorrect(Number(e.target.value))}
                className="mt-1 w-full rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm dark:border-neutral-700 dark:bg-neutral-950"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300">
                Negative Marks (Wrong)
              </label>
              <input
                type="number"
                step="0.01"
                value={negativeMarksPerWrong}
                onChange={(e) => setNegativeMarksPerWrong(Number(e.target.value))}
                className="mt-1 w-full rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm dark:border-neutral-700 dark:bg-neutral-950"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300">
                Unattempted Marks
              </label>
              <input
                type="number"
                step="0.01"
                value={unattemptedMarks}
                onChange={(e) => setUnattemptedMarks(Number(e.target.value))}
                className="mt-1 w-full rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm dark:border-neutral-700 dark:bg-neutral-950"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300">
                Qualifying Score (optional)
              </label>
              <input
                type="number"
                step="0.01"
                value={qualifyingScore}
                onChange={(e) => setQualifyingScore(e.target.value)}
                placeholder="e.g., 40"
                className="mt-1 w-full rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm dark:border-neutral-700 dark:bg-neutral-950"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300">
                Result Release Control
              </label>
              <select
                value={resultReleaseMode}
                onChange={(e) => setResultReleaseMode(e.target.value as typeof resultReleaseMode)}
                className="mt-1 w-full rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm dark:border-neutral-700 dark:bg-neutral-950"
              >
                <option value="immediate">Release immediately after submission</option>
                <option value="after_window">Release after availability window closes</option>
                <option value="manual">Manual release by administrator</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300">
                Available From (optional)
              </label>
              <input
                type="datetime-local"
                value={availableFrom}
                onChange={(e) => setAvailableFrom(e.target.value)}
                className="mt-1 w-full rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm dark:border-neutral-700 dark:bg-neutral-950"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300">
                Available Until (optional)
              </label>
              <input
                type="datetime-local"
                value={availableUntil}
                onChange={(e) => setAvailableUntil(e.target.value)}
                className="mt-1 w-full rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm dark:border-neutral-700 dark:bg-neutral-950"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300">
                Description
              </label>
              <textarea
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Syllabus coverage, difficulty level, etc."
                className="mt-1 w-full rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm dark:border-neutral-700 dark:bg-neutral-950"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300">
                Exam Instructions
              </label>
              <textarea
                rows={3}
                value={instructions}
                onChange={(e) => setInstructions(e.target.value)}
                className="mt-1 w-full rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm dark:border-neutral-700 dark:bg-neutral-950"
              />
            </div>
          </div>

          {/* Security Lockdown Policy */}
          <div className="border-t border-neutral-200 pt-4 dark:border-neutral-800">
            <div className="flex items-center gap-2 mb-3">
              <ShieldAlert className="h-4 w-4 text-brand-600" />
              <h4 className="text-xs font-semibold uppercase tracking-wider text-neutral-700 dark:text-neutral-300">
                Lockdown Security Policy
              </h4>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={requireFullscreen}
                  onChange={(e) => setRequireFullscreen(e.target.checked)}
                  className="rounded border-neutral-300 text-brand-600 focus:ring-brand-500"
                />
                Require Fullscreen Mode
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={lockOnTabSwitch}
                  onChange={(e) => setLockOnTabSwitch(e.target.checked)}
                  className="rounded border-neutral-300 text-brand-600 focus:ring-brand-500"
                />
                Auto-lock on Tab Switch
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={lockOnFullscreenExit}
                  onChange={(e) => setLockOnFullscreenExit(e.target.checked)}
                  className="rounded border-neutral-300 text-brand-600 focus:ring-brand-500"
                />
                Auto-lock on Fullscreen Exit
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={lockOnBackNavigation}
                  onChange={(e) => setLockOnBackNavigation(e.target.checked)}
                  className="rounded border-neutral-300 text-brand-600 focus:ring-brand-500"
                />
                Auto-lock on Back Navigation
              </label>
            </div>
          </div>

          <div className="flex flex-wrap justify-end gap-2.5 border-t border-neutral-200 pt-4 dark:border-neutral-800">
            <button
              type="button"
              disabled={submitting}
              onClick={() => submitForm(false)}
              className="rounded-md border border-neutral-300 bg-white px-4 py-2 text-xs font-medium text-neutral-700 hover:bg-neutral-50 disabled:opacity-50 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-200"
            >
              Save as Draft
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => submitForm(true)}
              className="rounded-md bg-brand-600 px-4 py-2 text-xs font-medium text-white hover:bg-brand-700 disabled:opacity-50"
            >
              {submitting ? 'Uploading...' : 'Create & Publish Test'}
            </button>
          </div>
        </div>
      </div>
    </AdminLayout>
  );
}
