import React, { useCallback, useEffect, useState } from 'react';
import {
  Award,
  Edit3,
  Eye,
  FileText,
  Globe,
  Lock,
  Plus,
  RefreshCw,
  Trash2,
  Upload,
  X
} from 'lucide-react';
import { AdminLayout } from '../../components/layout/AdminLayout';
import { Badge } from '../../components/ui/Badge';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { EmptyState } from '../../components/ui/EmptyState';
import { PdfViewerModal } from '../../components/ui/PdfViewerModal';
import { TableSkeleton } from '../../components/ui/Skeleton';
import { useToast } from '../../contexts/ToastContext';
import { api, ApiError } from '../../services/api';
import { CutoffDocument } from '../../types';
import { formatBytes, formatDate } from '../../utils/format';

const PRESET_CATEGORIES = [
  'Official Cutoff',
  'State-wise Cutoff',
  'Category-wise Cutoff (UR, OBC, EWS, SC, ST)',
  'Male Cutoff',
  'Female Cutoff',
  'Force-wise Cutoff',
  'Final Result Cutoff',
  'PET/PST Cutoff'
];

const YEAR_OPTIONS = [2027, 2026, 2025, 2024, 2023, 2022, 2021];

export function AdminCutoffsPage() {
  const { toast } = useToast();

  const [docs, setDocs] = useState<CutoffDocument[]>([]);
  const [loading, setLoading] = useState(true);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingDoc, setEditingDoc] = useState<CutoffDocument | null>(null);
  const [title, setTitle] = useState('');
  const [examYear, setExamYear] = useState<number>(2025);
  const [categorySelect, setCategorySelect] = useState<string>(PRESET_CATEGORIES[0]);
  const [customCategory, setCustomCategory] = useState('');
  const [description, setDescription] = useState('');
  const [sourceInfo, setSourceInfo] = useState('');
  const [isPublished, setIsPublished] = useState(true);
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number>(0);

  const [previewDoc, setPreviewDoc] = useState<CutoffDocument | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<CutoffDocument | null>(null);

  const loadDocs = useCallback(async () => {
    setLoading(true);
    try {
      const list = await api.get<CutoffDocument[]>('/api/admin/cutoffs');
      setDocs(list);
    } catch (err) {
      toast(
        'error',
        'Failed to load cutoff documents',
        err instanceof ApiError ? err.message : 'Error'
      );
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadDocs();
  }, [loadDocs]);

  const openCreateModal = () => {
    setEditingDoc(null);
    setTitle('');
    setExamYear(2025);
    setCategorySelect(PRESET_CATEGORIES[0]);
    setCustomCategory('');
    setDescription('');
    setSourceInfo('');
    setIsPublished(true);
    setPdfFile(null);
    setUploadProgress(0);
    setModalOpen(true);
  };

  const openEditModal = (doc: CutoffDocument) => {
    setEditingDoc(doc);
    setTitle(doc.title);
    setExamYear(doc.examYear);
    if (PRESET_CATEGORIES.includes(doc.category)) {
      setCategorySelect(doc.category);
      setCustomCategory('');
    } else {
      setCategorySelect('__custom__');
      setCustomCategory(doc.category);
    }
    setDescription(doc.description || '');
    setSourceInfo(doc.sourceInfo || '');
    setIsPublished(doc.isPublished);
    setPdfFile(null);
    setUploadProgress(0);
    setModalOpen(true);
  };

  const handleFileChange = (file: File | null) => {
    if (!file) {
      setPdfFile(null);
      return;
    }
    if (!file.name.toLowerCase().endsWith('.pdf') && file.type !== 'application/pdf') {
      toast('error', 'Invalid file', 'Only valid PDF files are accepted.');
      return;
    }
    if (file.size > 50 * 1024 * 1024) {
      toast('error', 'File too large', 'Maximum allowed PDF size is 50 MB.');
      return;
    }
    setPdfFile(file);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const resolvedCategory =
      categorySelect === '__custom__' ? customCategory.trim() : categorySelect;

    if (!resolvedCategory) {
      toast('error', 'Validation error', 'Please enter or select a cutoff category.');
      return;
    }

    if (!editingDoc && !pdfFile) {
      toast('error', 'PDF required', 'Please select a PDF file to upload.');
      return;
    }

    setSaving(true);
    setUploadProgress(25);
    try {
      if (editingDoc) {
        await api.put<CutoffDocument>(`/api/admin/cutoffs/${editingDoc._id}`, {
          title,
          examYear,
          category: resolvedCategory,
          description,
          sourceInfo,
          isPublished
        });
        setUploadProgress(65);
        if (pdfFile) {
          const fd = new FormData();
          fd.append('pdf', pdfFile);
          await api.put<CutoffDocument>(`/api/admin/cutoffs/${editingDoc._id}/pdf`, fd);
        }
        setUploadProgress(100);
        toast('success', 'Cutoff document updated');
      } else {
        const fd = new FormData();
        fd.append('title', title);
        fd.append('examYear', String(examYear));
        fd.append('category', resolvedCategory);
        fd.append('description', description);
        fd.append('sourceInfo', sourceInfo);
        fd.append('isPublished', String(isPublished));
        if (pdfFile) fd.append('pdf', pdfFile);

        setUploadProgress(60);
        await api.post<CutoffDocument>('/api/admin/cutoffs', fd);
        setUploadProgress(100);
        toast('success', 'Cutoff PDF uploaded successfully');
      }

      setModalOpen(false);
      await loadDocs();
    } catch (err) {
      toast('error', 'Operation failed', err instanceof ApiError ? err.message : 'Error');
    } finally {
      setSaving(false);
      setUploadProgress(0);
    }
  };

  const handleTogglePublish = async (doc: CutoffDocument) => {
    try {
      await api.post(`/api/admin/cutoffs/${doc._id}/publish`, {
        isPublished: !doc.isPublished
      });
      toast(
        'success',
        !doc.isPublished ? 'Cutoff published to students' : 'Cutoff unpublished'
      );
      await loadDocs();
    } catch (err) {
      toast('error', 'Update failed', err instanceof ApiError ? err.message : 'Error');
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await api.delete(`/api/admin/cutoffs/${deleteTarget._id}`);
      toast('success', 'Cutoff document deleted');
      setDeleteTarget(null);
      await loadDocs();
    } catch (err) {
      toast('error', 'Delete failed', err instanceof ApiError ? err.message : 'Error');
    }
  };

  return (
    <AdminLayout title="Manage SSC GD Cutoffs">
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <Award className="h-5 w-5 text-brand-600 mt-0.5 shrink-0" />
            <div>
              <h2 className="text-base sm:text-lg font-semibold text-neutral-900 dark:text-neutral-100">
                Manage SSC GD Cutoffs
              </h2>
              <p className="text-xs text-neutral-500 dark:text-neutral-400">
                Upload, categorize, preview, and publish year-wise SSC GD cutoff PDFs for students.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center justify-center gap-1.5 rounded-md bg-brand-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-brand-700 shrink-0"
          >
            <Plus className="h-4 w-4" />
            Upload Cutoff PDF
          </button>
        </div>

        {loading ? (
          <TableSkeleton rows={5} />
        ) : docs.length === 0 ? (
          <EmptyState
            icon={<Award className="h-6 w-6" />}
            title="No SSC GD cutoff PDFs uploaded"
            description="Upload official SSC GD cutoff PDFs by year and category so students can view and download them."
            action={
              <button
                type="button"
                onClick={openCreateModal}
                className="rounded-md bg-brand-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-brand-700"
              >
                Upload First Cutoff PDF
              </button>
            }
          />
        ) : (
          <div className="overflow-x-auto rounded-lg border border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-900">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-neutral-200 bg-neutral-50 text-neutral-500 dark:border-neutral-800 dark:bg-neutral-950">
                <tr>
                  <th className="px-4 py-3 font-medium">Year</th>
                  <th className="px-4 py-3 font-medium">Title</th>
                  <th className="px-4 py-3 font-medium">Category</th>
                  <th className="px-4 py-3 font-medium">PDF Info</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium">Uploaded</th>
                  <th className="px-4 py-3 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                {docs.map((doc) => (
                  <tr key={doc._id}>
                    <td className="px-4 py-3 font-mono font-semibold text-neutral-900 dark:text-neutral-100">
                      {doc.examYear}
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-medium text-neutral-900 dark:text-neutral-100">
                        {doc.title}
                      </p>
                      {doc.sourceInfo && (
                        <p className="text-[11px] text-neutral-500">{doc.sourceInfo}</p>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <Badge variant="amber">{doc.category}</Badge>
                    </td>
                    <td className="px-4 py-3 text-neutral-500">
                      <span className="flex items-center gap-1">
                        <FileText className="h-3.5 w-3.5" />
                        {doc.pdf?.pageCount || 1}p · {formatBytes(doc.pdf?.sizeBytes || 0)}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <Badge variant={doc.isPublished ? 'green' : 'neutral'}>
                        {doc.isPublished ? 'Published' : 'Draft'}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-neutral-500">{formatDate(doc.createdAt)}</td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => setPreviewDoc(doc)}
                          title="Preview PDF"
                          className="rounded border border-neutral-200 p-1.5 hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800"
                        >
                          <Eye className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleTogglePublish(doc)}
                          title={doc.isPublished ? 'Unpublish' : 'Publish'}
                          className="rounded border border-neutral-200 p-1.5 hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800"
                        >
                          {doc.isPublished ? (
                            <Lock className="h-3.5 w-3.5 text-amber-600" />
                          ) : (
                            <Globe className="h-3.5 w-3.5 text-emerald-600" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditModal(doc)}
                          title="Edit / Replace PDF"
                          className="rounded border border-neutral-200 p-1.5 hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(doc)}
                          title="Delete"
                          className="rounded border border-red-200 p-1.5 text-red-600 hover:bg-red-50 dark:border-red-900 dark:hover:bg-red-950/40"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Create / Edit Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-neutral-950/70 p-4"
          onClick={() => !saving && setModalOpen(false)}
        >
          <div
            className="w-full max-w-lg rounded-xl border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-neutral-900 max-h-[92vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-neutral-100 pb-3 dark:border-neutral-800">
              <h3 className="text-sm font-semibold">
                {editingDoc ? 'Edit Cutoff Document' : 'Upload SSC GD Cutoff PDF'}
              </h3>
              <button
                type="button"
                disabled={saving}
                onClick={() => setModalOpen(false)}
                className="rounded p-1 hover:bg-neutral-100 dark:hover:bg-neutral-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="mt-4 space-y-3.5 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block font-medium">Examination Year</label>
                  <select
                    value={examYear}
                    onChange={(e) => setExamYear(Number(e.target.value))}
                    className="w-full rounded-md border border-neutral-200 bg-white px-3 py-2 text-xs dark:border-neutral-700 dark:bg-neutral-950"
                  >
                    {YEAR_OPTIONS.map((yr) => (
                      <option key={yr} value={yr}>
                        SSC GD {yr}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block font-medium">Cutoff Category</label>
                  <select
                    value={categorySelect}
                    onChange={(e) => setCategorySelect(e.target.value)}
                    className="w-full rounded-md border border-neutral-200 bg-white px-3 py-2 text-xs dark:border-neutral-700 dark:bg-neutral-950"
                  >
                    {PRESET_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                    <option value="__custom__">+ Custom Category...</option>
                  </select>
                </div>
              </div>

              {categorySelect === '__custom__' && (
                <div>
                  <label className="mb-1 block font-medium">Custom Category Name</label>
                  <input
                    type="text"
                    required
                    value={customCategory}
                    onChange={(e) => setCustomCategory(e.target.value)}
                    placeholder="e.g. Border District Cutoff"
                    className="w-full rounded-md border border-neutral-200 bg-white px-3 py-2 text-xs dark:border-neutral-700 dark:bg-neutral-950"
                  />
                </div>
              )}

              <div>
                <label className="mb-1 block font-medium">PDF Title</label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. SSC GD 2025 Official State-wise Cutoff List"
                  className="w-full rounded-md border border-neutral-200 bg-white px-3 py-2 text-xs dark:border-neutral-700 dark:bg-neutral-950"
                />
              </div>

              <div>
                <label className="mb-1 block font-medium">Description (Optional)</label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Brief summary of what this cutoff document contains..."
                  className="w-full rounded-md border border-neutral-200 bg-white px-3 py-2 text-xs dark:border-neutral-700 dark:bg-neutral-950"
                />
              </div>

              <div>
                <label className="mb-1 block font-medium">Source / Notice Reference (Optional)</label>
                <input
                  type="text"
                  value={sourceInfo}
                  onChange={(e) => setSourceInfo(e.target.value)}
                  placeholder="e.g. SSC Official Notice dated 12-Nov-2025"
                  className="w-full rounded-md border border-neutral-200 bg-white px-3 py-2 text-xs dark:border-neutral-700 dark:bg-neutral-950"
                />
              </div>

              <div>
                <label className="mb-1 block font-medium">
                  {editingDoc ? 'Replace PDF File (Optional)' : 'Cutoff PDF File (Required)'}
                </label>
                <label className="flex cursor-pointer items-center justify-center gap-2 rounded-md border border-dashed border-neutral-300 bg-neutral-50 px-3 py-3 text-xs text-neutral-600 hover:border-brand-500 dark:border-neutral-700 dark:bg-neutral-950 dark:text-neutral-300">
                  <Upload className="h-4 w-4 text-brand-600" />
                  <span className="truncate">
                    {pdfFile
                      ? pdfFile.name
                      : editingDoc
                      ? `Current: ${editingDoc.pdf?.originalName || 'cutoff.pdf'} (click to replace)`
                      : 'Choose PDF file (max 50 MB)'}
                  </span>
                  <input
                    type="file"
                    accept="application/pdf,.pdf"
                    onChange={(e) => handleFileChange(e.target.files?.[0] || null)}
                    className="hidden"
                  />
                </label>
              </div>

              <label className="flex items-center gap-2 pt-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isPublished}
                  onChange={(e) => setIsPublished(e.target.checked)}
                  className="h-4 w-4 rounded accent-brand-600"
                />
                <span>Publish immediately to student portal</span>
              </label>

              {saving && uploadProgress > 0 && (
                <div className="space-y-1">
                  <div className="flex justify-between text-[11px] text-neutral-500">
                    <span>Uploading &amp; storing in persistent storage...</span>
                    <span>{uploadProgress}%</span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-neutral-200 dark:bg-neutral-800">
                    <div
                      className="h-full bg-brand-600 transition-all"
                      style={{ width: `${uploadProgress}%` }}
                    />
                  </div>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2 border-t border-neutral-100 dark:border-neutral-800">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => setModalOpen(false)}
                  className="rounded-md border border-neutral-200 px-3.5 py-2 text-xs font-medium hover:bg-neutral-50 dark:border-neutral-700 dark:hover:bg-neutral-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 rounded-md bg-brand-600 px-4 py-2 text-xs font-medium text-white hover:bg-brand-700 disabled:opacity-50"
                >
                  {saving && <RefreshCw className="h-3.5 w-3.5 animate-spin" />}
                  {saving ? 'Saving...' : editingDoc ? 'Save Changes' : 'Upload Cutoff PDF'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Preview PDF Modal */}
      <PdfViewerModal
        open={Boolean(previewDoc)}
        onClose={() => setPreviewDoc(null)}
        title={previewDoc ? `${previewDoc.title} (SSC GD ${previewDoc.examYear})` : 'Preview PDF'}
        pdfUrl={previewDoc ? `/api/admin/cutoffs/${previewDoc._id}/pdf` : ''}
        downloadFileName={previewDoc?.pdf?.originalName || 'ssc-gd-cutoff.pdf'}
      />

      {/* Delete Confirmation */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Cutoff Document?"
        description={`This will permanently delete "${deleteTarget?.title}" (${deleteTarget?.examYear}) and its stored PDF.`}
        confirmLabel="Delete Cutoff"
        danger
        onConfirm={handleDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </AdminLayout>
  );
}
