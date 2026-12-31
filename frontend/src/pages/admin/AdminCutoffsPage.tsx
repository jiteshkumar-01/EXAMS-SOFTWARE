import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Award,
  CheckCircle2,
  Edit3,
  Eye,
  FileText,
  Globe,
  Lock,
  Plus,
  RefreshCw,
  Table2,
  Trash2,
  Upload,
  X
} from 'lucide-react';
import { AdminLayout } from '../../components/layout/AdminLayout';
import { Badge } from '../../components/ui/Badge';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { EmptyState } from '../../components/ui/EmptyState';
import { DEFAULT_PAGE_SIZE, Pagination } from '../../components/ui/Pagination';
import { PdfViewerModal } from '../../components/ui/PdfViewerModal';
import { TableSkeleton } from '../../components/ui/Skeleton';
import { useToast } from '../../contexts/ToastContext';
import { api, ApiError } from '../../services/api';
import { CutoffDocument, CutoffTable } from '../../types';
import { formatBytes, formatDate } from '../../utils/format';

const PRESET_EXAMS = [
  'SSC GD',
  'SSC CGL',
  'SSC CHSL',
  'SSC MTS',
  'SSC CPO',
  'SSC JE',
  'Railway RRB NTPC',
  'Railway Group D',
  'Delhi Police',
  'Other Competitive Exams'
];

const PRESET_CUTOFF_TYPES = [
  'All India Final Cutoff',
  'State-wise Cutoff',
  'Category-wise Cutoff',
  'PET/PST Cutoff',
  'Written / Tier-1 Cutoff',
  'Force-wise Cutoff'
];

function buildEmptyTable(): CutoffTable {
  return {
    tableTitle: 'All India Final Cutoff',
    years: ['2022', '2023', '2024', '2025', '2026'],
    rows: [
      { category: 'UR', values: { '2022': 'N/A', '2023': 'N/A', '2024': 'N/A', '2025': 'N/A', '2026': 'N/A' } },
      { category: 'OBC', values: { '2022': 'N/A', '2023': 'N/A', '2024': 'N/A', '2025': 'N/A', '2026': 'N/A' } },
      { category: 'SC', values: { '2022': 'N/A', '2023': 'N/A', '2024': 'N/A', '2025': 'N/A', '2026': 'N/A' } },
      { category: 'ST', values: { '2022': 'N/A', '2023': 'N/A', '2024': 'N/A', '2025': 'N/A', '2026': 'N/A' } }
    ]
  };
}

export function AdminCutoffsPage() {
  const { toast } = useToast();

  const [docs, setDocs] = useState<CutoffDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const limit = DEFAULT_PAGE_SIZE;

  const pagedDocs = useMemo(
    () => docs.slice((page - 1) * limit, page * limit),
    [docs, page, limit]
  );

  // Create / Edit Metadata Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingDoc, setEditingDoc] = useState<CutoffDocument | null>(null);
  const [examSelect, setExamSelect] = useState<string>('SSC GD');
  const [customExam, setCustomExam] = useState('');
  const [title, setTitle] = useState('');
  const [typeSelect, setTypeSelect] = useState<string>('All India Final Cutoff');
  const [customType, setCustomType] = useState('');
  const [description, setDescription] = useState('');
  const [sourceInfo, setSourceInfo] = useState('');
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number>(0);

  // Table Verification / Editor Modal
  const [tableModalDoc, setTableModalDoc] = useState<CutoffDocument | null>(null);
  const [tablesDraft, setTablesDraft] = useState<CutoffTable[]>([]);
  const [newYearInput, setNewYearInput] = useState('');
  const [savingTable, setSavingTable] = useState(false);

  // Preview PDF & Delete Confirmation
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
        'Failed to load cutoff entries',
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
    setExamSelect('SSC GD');
    setCustomExam('');
    setTitle('');
    setTypeSelect('All India Final Cutoff');
    setCustomType('');
    setDescription('');
    setSourceInfo('');
    setPdfFile(null);
    setUploadProgress(0);
    setModalOpen(true);
  };

  const openEditModal = (doc: CutoffDocument) => {
    setEditingDoc(doc);
    if (PRESET_EXAMS.includes(doc.examName)) {
      setExamSelect(doc.examName);
      setCustomExam('');
    } else {
      setExamSelect('__custom__');
      setCustomExam(doc.examName);
    }
    setTitle(doc.title);
    const t = doc.cutoffType || doc.category || 'All India Final Cutoff';
    if (PRESET_CUTOFF_TYPES.includes(t)) {
      setTypeSelect(t);
      setCustomType('');
    } else {
      setTypeSelect('__custom__');
      setCustomType(t);
    }
    setDescription(doc.description || '');
    setSourceInfo(doc.sourceInfo || '');
    setPdfFile(null);
    setUploadProgress(0);
    setModalOpen(true);
  };

  const openTableEditor = (doc: CutoffDocument) => {
    setTableModalDoc(doc);
    setTablesDraft(
      doc.extractedTables && doc.extractedTables.length > 0
        ? JSON.parse(JSON.stringify(doc.extractedTables))
        : [buildEmptyTable()]
    );
    setNewYearInput('');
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

  const handleSubmitMeta = async (e: React.FormEvent) => {
    e.preventDefault();
    const resolvedExam = examSelect === '__custom__' ? customExam.trim() : examSelect;
    const resolvedType = typeSelect === '__custom__' ? customType.trim() : typeSelect;

    if (!resolvedExam) {
      toast('error', 'Validation error', 'Please select or enter an examination name.');
      return;
    }
    if (!resolvedType) {
      toast('error', 'Validation error', 'Please select or enter a cutoff type.');
      return;
    }
    if (!editingDoc && !pdfFile) {
      toast('error', 'PDF required', 'Please upload one consolidated cutoff PDF.');
      return;
    }

    setSaving(true);
    setUploadProgress(25);
    try {
      if (editingDoc) {
        let updated = await api.put<CutoffDocument>(`/api/admin/cutoffs/${editingDoc._id}`, {
          examName: resolvedExam,
          title,
          cutoffType: resolvedType,
          description,
          sourceInfo
        });
        setUploadProgress(65);
        if (pdfFile) {
          const fd = new FormData();
          fd.append('pdf', pdfFile);
          updated = await api.put<CutoffDocument>(`/api/admin/cutoffs/${editingDoc._id}/pdf`, fd);
        }
        setUploadProgress(100);
        setModalOpen(false);
        await loadDocs();
        if (pdfFile) {
          toast('success', 'PDF replaced & extracted', 'Please verify the extracted table before publishing.');
          openTableEditor(updated);
        } else {
          toast('success', 'Cutoff entry updated');
        }
      } else {
        const fd = new FormData();
        fd.append('examName', resolvedExam);
        fd.append('title', title);
        fd.append('cutoffType', resolvedType);
        fd.append('description', description);
        fd.append('sourceInfo', sourceInfo);
        fd.append('isPublished', 'false');
        if (pdfFile) fd.append('pdf', pdfFile);

        setUploadProgress(60);
        const created = await api.post<CutoffDocument>('/api/admin/cutoffs', fd);
        setUploadProgress(100);
        setModalOpen(false);
        await loadDocs();
        toast(
          'success',
          'Consolidated PDF uploaded & processed',
          'Review and verify the extracted table, then publish.'
        );
        openTableEditor(created);
      }
    } catch (err) {
      toast('error', 'Operation failed', err instanceof ApiError ? err.message : 'Error');
    } finally {
      setSaving(false);
      setUploadProgress(0);
    }
  };

  const handleSaveTable = async (publishNow: boolean) => {
    if (!tableModalDoc) return;
    setSavingTable(true);
    try {
      const cleanedTables = tablesDraft.map((t) => ({
        tableTitle: t.tableTitle.trim() || 'All India Final Cutoff',
        years: t.years.map((y) => y.trim()).filter(Boolean),
        rows: t.rows
          .filter((r) => r.category.trim())
          .map((r) => ({
            category: r.category.trim(),
            values: r.values
          }))
      }));

      await api.put<CutoffDocument>(`/api/admin/cutoffs/${tableModalDoc._id}/table`, {
        extractedTables: cleanedTables,
        verify: true,
        isPublished: publishNow
      });
      toast(
        'success',
        publishNow ? 'Verified & published to students' : 'Extracted table verified & saved'
      );
      setTableModalDoc(null);
      await loadDocs();
    } catch (err) {
      toast('error', 'Failed to save table', err instanceof ApiError ? err.message : 'Error');
    } finally {
      setSavingTable(false);
    }
  };

  const handleTogglePublish = async (doc: CutoffDocument) => {
    try {
      await api.post(`/api/admin/cutoffs/${doc._id}/publish`, {
        isPublished: !doc.isPublished
      });
      toast('success', !doc.isPublished ? 'Published to students' : 'Unpublished');
      await loadDocs();
    } catch (err) {
      toast('error', 'Update failed', err instanceof ApiError ? err.message : 'Error');
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await api.delete(`/api/admin/cutoffs/${deleteTarget._id}`);
      toast('success', 'Cutoff entry deleted');
      setDeleteTarget(null);
      await loadDocs();
    } catch (err) {
      toast('error', 'Delete failed', err instanceof ApiError ? err.message : 'Error');
    }
  };

  // Table editor helpers
  const updateCellValue = (tIdx: number, rIdx: number, year: string, val: string) => {
    setTablesDraft((prev) =>
      prev.map((tbl, i) =>
        i !== tIdx
          ? tbl
          : {
              ...tbl,
              rows: tbl.rows.map((row, j) =>
                j !== rIdx ? row : { ...row, values: { ...row.values, [year]: val } }
              )
            }
      )
    );
  };

  const updateRowCategory = (tIdx: number, rIdx: number, cat: string) => {
    setTablesDraft((prev) =>
      prev.map((tbl, i) =>
        i !== tIdx
          ? tbl
          : {
              ...tbl,
              rows: tbl.rows.map((row, j) => (j !== rIdx ? row : { ...row, category: cat }))
            }
      )
    );
  };

  const addRowToTable = (tIdx: number) => {
    setTablesDraft((prev) =>
      prev.map((tbl, i) => {
        if (i !== tIdx) return tbl;
        const emptyVals: Record<string, string> = {};
        tbl.years.forEach((y) => (emptyVals[y] = 'N/A'));
        return { ...tbl, rows: [...tbl.rows, { category: 'NEW', values: emptyVals }] };
      })
    );
  };

  const removeRowFromTable = (tIdx: number, rIdx: number) => {
    setTablesDraft((prev) =>
      prev.map((tbl, i) =>
        i !== tIdx ? tbl : { ...tbl, rows: tbl.rows.filter((_, j) => j !== rIdx) }
      )
    );
  };

  const addYearColumn = (tIdx: number) => {
    const yr = newYearInput.trim();
    if (!yr) return;
    setTablesDraft((prev) =>
      prev.map((tbl, i) => {
        if (i !== tIdx || tbl.years.includes(yr)) return tbl;
        return {
          ...tbl,
          years: [...tbl.years, yr],
          rows: tbl.rows.map((r) => ({ ...r, values: { ...r.values, [yr]: 'N/A' } }))
        };
      })
    );
    setNewYearInput('');
  };

  const removeYearColumn = (tIdx: number, year: string) => {
    setTablesDraft((prev) =>
      prev.map((tbl, i) => {
        if (i !== tIdx || tbl.years.length <= 1) return tbl;
        return {
          ...tbl,
          years: tbl.years.filter((y) => y !== year),
          rows: tbl.rows.map((r) => {
            const copy = { ...r.values };
            delete copy[year];
            return { ...r, values: copy };
          })
        };
      })
    );
  };

  return (
    <AdminLayout title="Manage Competitive Exam Cutoffs">
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <Award className="h-5 w-5 text-brand-600 mt-0.5 shrink-0" />
            <div>
              <h2 className="text-base sm:text-lg font-semibold text-neutral-900 dark:text-neutral-100">
                Manage Competitive Exam Cutoffs
              </h2>
              <p className="text-xs text-neutral-500 dark:text-neutral-400">
                Upload ONE consolidated multi-year cutoff PDF per exam entry, verify the extracted
                comparison table, and publish to students.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center justify-center gap-1.5 rounded-md bg-brand-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-brand-700 shrink-0"
          >
            <Plus className="h-4 w-4" />
            Upload Consolidated Cutoff PDF
          </button>
        </div>

        {loading ? (
          <TableSkeleton rows={5} />
        ) : docs.length === 0 ? (
          <EmptyState
            icon={<Award className="h-6 w-6" />}
            title="No competitive exam cutoffs uploaded"
            description="Upload one consolidated multi-year cutoff PDF (e.g. SSC GD 2022–2026 All India Final Cutoff) to automatically extract and publish the comparison table."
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
                  <th className="px-4 py-3 font-medium">Exam</th>
                  <th className="px-4 py-3 font-medium">Title &amp; Type</th>
                  <th className="px-4 py-3 font-medium">Years</th>
                  <th className="px-4 py-3 font-medium">Extraction</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium">PDF</th>
                  <th className="px-4 py-3 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                {pagedDocs.map((doc) => (
                  <tr key={doc._id}>
                    <td className="px-4 py-3 font-semibold text-neutral-900 dark:text-neutral-100">
                      <Badge variant="amber">{doc.examName}</Badge>
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-medium text-neutral-900 dark:text-neutral-100">
                        {doc.title}
                      </p>
                      <p className="text-[11px] text-neutral-500">{doc.cutoffType}</p>
                    </td>
                    <td className="px-4 py-3 font-mono text-neutral-700 dark:text-neutral-300">
                      {doc.yearRange || '—'}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-col gap-1">
                        <Badge variant={doc.verifiedByAdmin ? 'green' : 'orange'}>
                          {doc.verifiedByAdmin
                            ? `Verified (${doc.extractedTables?.length || 0} table)`
                            : `Needs Review (${doc.extractedTables?.length || 0} table)`}
                        </Badge>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <Badge variant={doc.isPublished ? 'green' : 'neutral'}>
                        {doc.isPublished ? 'Published' : 'Draft'}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-neutral-500">
                      <span className="flex items-center gap-1">
                        <FileText className="h-3.5 w-3.5" />
                        {doc.pdf?.pageCount || 1}p · {formatBytes(doc.pdf?.sizeBytes || 0)}
                      </span>
                      <span className="block text-[10px]">{formatDate(doc.createdAt)}</span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => openTableEditor(doc)}
                          title="Verify / Edit Extracted Table"
                          className="inline-flex items-center gap-1 rounded border border-brand-500/40 bg-brand-50 px-2 py-1 text-[11px] font-medium text-brand-700 hover:bg-brand-100 dark:bg-brand-950/40 dark:text-brand-300"
                        >
                          <Table2 className="h-3.5 w-3.5" />
                          Table
                        </button>
                        <button
                          type="button"
                          onClick={() => setPreviewDoc(doc)}
                          title="Preview Original PDF"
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
                          title="Edit Metadata / Replace PDF"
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
            <Pagination
              page={page}
              limit={limit}
              total={docs.length}
              onPageChange={setPage}
              itemLabel="cutoff documents"
            />
          </div>
        )}
      </div>

      {/* Create / Edit Metadata Modal */}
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
                {editingDoc ? 'Edit Cutoff Entry' : 'Upload Consolidated Cutoff PDF'}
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

            <form onSubmit={handleSubmitMeta} className="mt-4 space-y-3.5 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block font-medium">Competitive Examination</label>
                  <select
                    value={examSelect}
                    onChange={(e) => setExamSelect(e.target.value)}
                    className="w-full rounded-md border border-neutral-200 bg-white px-3 py-2 text-xs dark:border-neutral-700 dark:bg-neutral-950"
                  >
                    {PRESET_EXAMS.map((ex) => (
                      <option key={ex} value={ex}>
                        {ex}
                      </option>
                    ))}
                    <option value="__custom__">+ Add New Exam Name...</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1 block font-medium">Cutoff Type</label>
                  <select
                    value={typeSelect}
                    onChange={(e) => setTypeSelect(e.target.value)}
                    className="w-full rounded-md border border-neutral-200 bg-white px-3 py-2 text-xs dark:border-neutral-700 dark:bg-neutral-950"
                  >
                    {PRESET_CUTOFF_TYPES.map((ct) => (
                      <option key={ct} value={ct}>
                        {ct}
                      </option>
                    ))}
                    <option value="__custom__">+ Custom Type...</option>
                  </select>
                </div>
              </div>

              {examSelect === '__custom__' && (
                <div>
                  <label className="mb-1 block font-medium">Custom Examination Name</label>
                  <input
                    type="text"
                    required
                    value={customExam}
                    onChange={(e) => setCustomExam(e.target.value)}
                    placeholder="e.g. UP Police Constable"
                    className="w-full rounded-md border border-neutral-200 bg-white px-3 py-2 text-xs dark:border-neutral-700 dark:bg-neutral-950"
                  />
                </div>
              )}

              {typeSelect === '__custom__' && (
                <div>
                  <label className="mb-1 block font-medium">Custom Cutoff Type</label>
                  <input
                    type="text"
                    required
                    value={customType}
                    onChange={(e) => setCustomType(e.target.value)}
                    placeholder="e.g. Medical / DV Cutoff"
                    className="w-full rounded-md border border-neutral-200 bg-white px-3 py-2 text-xs dark:border-neutral-700 dark:bg-neutral-950"
                  />
                </div>
              )}

              <div>
                <label className="mb-1 block font-medium">Cutoff Title</label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. SSC GD Last 5 Years All India Final Cutoff (2022–2026)"
                  className="w-full rounded-md border border-neutral-200 bg-white px-3 py-2 text-xs dark:border-neutral-700 dark:bg-neutral-950"
                />
              </div>

              <div>
                <label className="mb-1 block font-medium">Description</label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Complete category-wise final cutoff comparison from 2022 to 2026."
                  className="w-full rounded-md border border-neutral-200 bg-white px-3 py-2 text-xs dark:border-neutral-700 dark:bg-neutral-950"
                />
              </div>

              <div>
                <label className="mb-1 block font-medium">Source / Reference (Optional)</label>
                <input
                  type="text"
                  value={sourceInfo}
                  onChange={(e) => setSourceInfo(e.target.value)}
                  placeholder="e.g. SSC Official Final Result Notices 2022–2026"
                  className="w-full rounded-md border border-neutral-200 bg-white px-3 py-2 text-xs dark:border-neutral-700 dark:bg-neutral-950"
                />
              </div>

              <div>
                <label className="mb-1 block font-medium">
                  {editingDoc
                    ? 'Replace Consolidated PDF (Optional — re-runs extraction)'
                    : 'Consolidated Cutoff PDF (Required)'}
                </label>
                <label className="flex cursor-pointer items-center justify-center gap-2 rounded-md border border-dashed border-neutral-300 bg-neutral-50 px-3 py-3 text-xs text-neutral-600 hover:border-brand-500 dark:border-neutral-700 dark:bg-neutral-950 dark:text-neutral-300">
                  <Upload className="h-4 w-4 text-brand-600" />
                  <span className="truncate">
                    {pdfFile
                      ? pdfFile.name
                      : editingDoc
                      ? `Current: ${editingDoc.pdf?.originalName || 'cutoff.pdf'} (click to replace)`
                      : 'Choose ONE consolidated PDF (max 50 MB)'}
                  </span>
                  <input
                    type="file"
                    accept="application/pdf,.pdf"
                    onChange={(e) => handleFileChange(e.target.files?.[0] || null)}
                    className="hidden"
                  />
                </label>
              </div>

              {saving && uploadProgress > 0 && (
                <div className="space-y-1">
                  <div className="flex justify-between text-[11px] text-neutral-500">
                    <span>Uploading &amp; extracting cutoff table...</span>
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
                  {saving ? 'Processing...' : editingDoc ? 'Save Changes' : 'Upload & Extract Table'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Extracted Table Verification & Editor Modal */}
      {tableModalDoc && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-neutral-950/75 sm:p-4"
          onClick={() => !savingTable && setTableModalDoc(null)}
        >
          <div
            className="flex h-[100dvh] w-full flex-col overflow-hidden bg-white dark:bg-neutral-900 sm:h-auto sm:max-h-[92vh] sm:max-w-5xl sm:rounded-xl sm:border sm:border-neutral-200 dark:sm:border-neutral-800"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 border-b border-neutral-200 px-4 py-3 dark:border-neutral-800">
              <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-brand-600">
                  {tableModalDoc.examName} · Verify Extracted Cutoff Table
                </p>
                <h3 className="truncate text-sm font-semibold">{tableModalDoc.title}</h3>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setPreviewDoc(tableModalDoc)}
                  className="inline-flex items-center gap-1 rounded border border-neutral-200 px-2.5 py-1.5 text-xs font-medium hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800"
                >
                  <Eye className="h-3.5 w-3.5" />
                  Original PDF
                </button>
                <button
                  type="button"
                  disabled={savingTable}
                  onClick={() => setTableModalDoc(null)}
                  className="rounded p-1.5 hover:bg-neutral-100 dark:hover:bg-neutral-800"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-6 text-xs">
              {tableModalDoc.isScannedOrSparse && (
                <div className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 p-3 text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/40 dark:text-amber-300">
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>
                    This PDF appears to be scanned or image-based. Please verify or enter the exact
                    cutoff values from the Original PDF below before publishing.
                  </span>
                </div>
              )}

              {tablesDraft.map((tbl, tIdx) => (
                <div
                  key={tIdx}
                  className="rounded-lg border border-neutral-200 p-4 space-y-3 dark:border-neutral-800"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <input
                      type="text"
                      value={tbl.tableTitle}
                      onChange={(e) =>
                        setTablesDraft((prev) =>
                          prev.map((t, i) =>
                            i === tIdx ? { ...t, tableTitle: e.target.value } : t
                          )
                        )
                      }
                      className="rounded border border-neutral-200 bg-neutral-50 px-2.5 py-1.5 text-xs font-semibold dark:border-neutral-700 dark:bg-neutral-950"
                      placeholder="Dataset title (e.g. All India Final Cutoff / Male / Female)"
                    />

                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        value={newYearInput}
                        onChange={(e) => setNewYearInput(e.target.value)}
                        placeholder="Add year (e.g. 2026)"
                        className="w-32 rounded border border-neutral-200 bg-white px-2 py-1 text-xs dark:border-neutral-700 dark:bg-neutral-950"
                      />
                      <button
                        type="button"
                        onClick={() => addYearColumn(tIdx)}
                        className="rounded border border-neutral-200 bg-white px-2.5 py-1 font-medium hover:bg-neutral-100 dark:border-neutral-700 dark:bg-neutral-800"
                      >
                        + Year
                      </button>
                    </div>
                  </div>

                  <div className="overflow-x-auto rounded border border-neutral-200 dark:border-neutral-800">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-neutral-200 bg-neutral-50 dark:border-neutral-800 dark:bg-neutral-950">
                        <tr>
                          <th className="px-3 py-2 font-semibold">Category</th>
                          {tbl.years.map((yr) => (
                            <th key={yr} className="px-3 py-2 font-semibold">
                              <div className="flex items-center justify-between gap-1">
                                <span>{yr}</span>
                                {tbl.years.length > 1 && (
                                  <button
                                    type="button"
                                    onClick={() => removeYearColumn(tIdx, yr)}
                                    className="text-neutral-400 hover:text-red-500"
                                    title={`Remove ${yr}`}
                                  >
                                    <X className="h-3 w-3" />
                                  </button>
                                )}
                              </div>
                            </th>
                          ))}
                          <th className="w-10 px-2 py-2" />
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                        {tbl.rows.map((row, rIdx) => (
                          <tr key={rIdx}>
                            <td className="px-2 py-1.5">
                              <input
                                type="text"
                                value={row.category}
                                onChange={(e) => updateRowCategory(tIdx, rIdx, e.target.value)}
                                className="w-28 sm:w-36 rounded border border-neutral-200 bg-white px-2 py-1 font-semibold dark:border-neutral-700 dark:bg-neutral-950"
                              />
                            </td>
                            {tbl.years.map((yr) => (
                              <td key={yr} className="px-2 py-1.5">
                                <input
                                  type="text"
                                  value={row.values?.[yr] ?? 'N/A'}
                                  onChange={(e) =>
                                    updateCellValue(tIdx, rIdx, yr, e.target.value)
                                  }
                                  className="w-24 rounded border border-neutral-200 bg-white px-2 py-1 font-mono dark:border-neutral-700 dark:bg-neutral-950"
                                />
                              </td>
                            ))}
                            <td className="px-2 py-1.5 text-center">
                              <button
                                type="button"
                                onClick={() => removeRowFromTable(tIdx, rIdx)}
                                className="text-red-500 hover:text-red-700"
                                title="Remove row"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <div className="flex items-center justify-between">
                    <button
                      type="button"
                      onClick={() => addRowToTable(tIdx)}
                      className="inline-flex items-center gap-1 rounded border border-neutral-200 px-2.5 py-1 font-medium hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Add Category Row
                    </button>
                    {tablesDraft.length > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          setTablesDraft((prev) => prev.filter((_, i) => i !== tIdx))
                        }
                        className="text-red-600 hover:underline"
                      >
                        Remove Table
                      </button>
                    )}
                  </div>
                </div>
              ))}

              <button
                type="button"
                onClick={() => setTablesDraft((prev) => [...prev, buildEmptyTable()])}
                className="inline-flex items-center gap-1.5 rounded-md border border-dashed border-neutral-300 px-3 py-2 font-medium text-neutral-600 hover:border-brand-500 dark:border-neutral-700 dark:text-neutral-300"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Separate Sub-Table (e.g. Male / Female)
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-neutral-200 bg-neutral-50 px-4 py-3 dark:border-neutral-800 dark:bg-neutral-950">
              <button
                type="button"
                disabled={savingTable}
                onClick={() => setTableModalDoc(null)}
                className="rounded-md border border-neutral-200 bg-white px-3.5 py-2 text-xs font-medium dark:border-neutral-700 dark:bg-neutral-900"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={savingTable}
                onClick={() => handleSaveTable(false)}
                className="rounded-md border border-brand-600 px-4 py-2 text-xs font-medium text-brand-600 hover:bg-brand-50 dark:hover:bg-brand-950/30"
              >
                Save &amp; Verify (Draft)
              </button>
              <button
                type="button"
                disabled={savingTable}
                onClick={() => handleSaveTable(true)}
                className="inline-flex items-center gap-1.5 rounded-md bg-brand-600 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-700"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                Verify &amp; Publish
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Preview Original PDF Modal */}
      <PdfViewerModal
        open={Boolean(previewDoc)}
        onClose={() => setPreviewDoc(null)}
        title={previewDoc ? `${previewDoc.examName} — ${previewDoc.title}` : 'Preview PDF'}
        pdfUrl={previewDoc ? `/api/admin/cutoffs/${previewDoc._id}/pdf` : ''}
        downloadFileName={previewDoc?.pdf?.originalName || 'exam-cutoff.pdf'}
      />

      {/* Delete Confirmation */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Cutoff Entry?"
        description={`This will permanently delete "${deleteTarget?.title}" (${deleteTarget?.examName}) and its stored PDF.`}
        confirmLabel="Delete Cutoff"
        danger
        onConfirm={handleDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </AdminLayout>
  );
}
