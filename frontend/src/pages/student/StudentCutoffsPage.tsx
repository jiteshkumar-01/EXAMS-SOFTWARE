import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Award,
  Calendar,
  ChevronRight,
  Download,
  Eye,
  FileText,
  Search
} from 'lucide-react';
import { StudentLayout } from '../../components/layout/StudentLayout';
import { Badge } from '../../components/ui/Badge';
import { EmptyState } from '../../components/ui/EmptyState';
import { PdfViewerModal } from '../../components/ui/PdfViewerModal';
import { CardSkeleton } from '../../components/ui/Skeleton';
import { useToast } from '../../contexts/ToastContext';
import { api, ApiError } from '../../services/api';
import { CutoffDocument } from '../../types';
import { formatDate } from '../../utils/format';

export function StudentCutoffsPage() {
  const { toast } = useToast();
  const [docs, setDocs] = useState<CutoffDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');

  // Selected cutoff entry for comparison table view
  const [selectedDoc, setSelectedDoc] = useState<CutoffDocument | null>(null);
  const [pdfViewerOpen, setPdfViewerOpen] = useState(false);

  const loadCutoffs = useCallback(async () => {
    setLoading(true);
    try {
      const list = await api.get<CutoffDocument[]>('/api/student/cutoffs');
      setDocs(list);
    } catch (err) {
      toast(
        'error',
        'Failed to load cutoffs',
        err instanceof ApiError ? err.message : 'Unable to load cutoff data'
      );
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadCutoffs();
  }, [loadCutoffs]);

  const filteredDocs = useMemo(() => {
    if (!search.trim()) return docs;
    const q = search.trim().toLowerCase();
    return docs.filter(
      (d) =>
        d.examName.toLowerCase().includes(q) ||
        d.title.toLowerCase().includes(q) ||
        (d.cutoffType || '').toLowerCase().includes(q) ||
        (d.description || '').toLowerCase().includes(q)
    );
  }, [docs, search]);

  // Group published entries by examName — only exams with published entries appear
  const groupedByExam = useMemo(() => {
    const map = new Map<string, CutoffDocument[]>();
    for (const d of filteredDocs) {
      const key = d.examName || 'Competitive Exam';
      const arr = map.get(key) || [];
      arr.push(d);
      map.set(key, arr);
    }
    return Array.from(map.entries()).map(([examName, entries]) => ({
      examName,
      entries
    }));
  }, [filteredDocs]);

  const handleDownload = async (doc: CutoffDocument) => {
    try {
      const res = await fetch(`/api/student/cutoffs/${doc._id}/pdf?download=1`, {
        credentials: 'include'
      });
      if (!res.ok) {
        throw new Error('Cutoff PDF could not be downloaded right now.');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = doc.pdf?.originalName || `${doc.examName}-${doc.title}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      toast('error', 'Download failed', err instanceof Error ? err.message : 'Please try again.');
    }
  };

  // DETAIL VIEW: Year-wise Category Comparison Table + Original PDF
  if (selectedDoc) {
    const tables = selectedDoc.extractedTables || [];

    return (
      <StudentLayout title={`${selectedDoc.examName} — Cutoffs`}>
        <div className="space-y-5 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => setSelectedDoc(null)}
              className="inline-flex items-center gap-1.5 rounded-md border border-neutral-200 bg-white px-3 py-1.5 text-xs font-medium text-neutral-700 hover:bg-neutral-50 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-200 dark:hover:bg-neutral-800"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Competitive Exam Cutoffs
            </button>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setPdfViewerOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-md bg-brand-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-brand-700"
              >
                <Eye className="h-3.5 w-3.5" />
                View Original PDF
              </button>
              <button
                type="button"
                onClick={() => handleDownload(selectedDoc)}
                className="inline-flex items-center gap-1.5 rounded-md border border-neutral-300 bg-white px-3.5 py-1.5 text-xs font-medium text-neutral-700 hover:bg-neutral-50 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-200 dark:hover:bg-neutral-800"
              >
                <Download className="h-3.5 w-3.5" />
                Download PDF
              </button>
            </div>
          </div>

          {/* Cutoff Header Card */}
          <div className="rounded-lg border border-neutral-200 bg-white p-4 sm:p-5 dark:border-neutral-800 dark:bg-neutral-900">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="amber">{selectedDoc.examName}</Badge>
              <Badge variant="neutral">{selectedDoc.cutoffType}</Badge>
              {selectedDoc.yearRange && (
                <span className="inline-flex items-center gap-1 text-xs font-mono text-neutral-500">
                  <Calendar className="h-3.5 w-3.5" />
                  {selectedDoc.yearRange}
                </span>
              )}
            </div>
            <h2 className="mt-2.5 text-base sm:text-lg font-bold text-neutral-900 dark:text-neutral-100">
              {selectedDoc.title}
            </h2>
            {selectedDoc.description && (
              <p className="mt-1 text-xs text-neutral-600 dark:text-neutral-400">
                {selectedDoc.description}
              </p>
            )}
            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-neutral-500">
              {selectedDoc.sourceInfo && <span>Source: {selectedDoc.sourceInfo}</span>}
              <span>Updated: {formatDate(selectedDoc.updatedAt)}</span>
            </div>
          </div>

          {/* Extracted Comparison Tables */}
          {tables.length === 0 ? (
            <EmptyState
              icon={<FileText className="h-6 w-6" />}
              title="Structured comparison table not yet added"
              description="Open the original PDF above to view the complete cutoff figures."
              action={
                <button
                  type="button"
                  onClick={() => setPdfViewerOpen(true)}
                  className="rounded-md bg-brand-600 px-4 py-2 text-xs font-medium text-white hover:bg-brand-700"
                >
                  View Original PDF
                </button>
              }
            />
          ) : (
            <div className="space-y-6">
              {tables.map((tbl, idx) => (
                <div
                  key={idx}
                  className="rounded-lg border border-neutral-200 bg-white overflow-hidden dark:border-neutral-800 dark:bg-neutral-900"
                >
                  <div className="border-b border-neutral-200 bg-neutral-50 px-4 py-3 dark:border-neutral-800 dark:bg-neutral-950">
                    <h3 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
                      {selectedDoc.examName} — {tbl.tableTitle}
                    </h3>
                  </div>

                  {/* Horizontally scrollable on mobile with sticky first Category column */}
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-left text-xs sm:text-sm">
                      <thead>
                        <tr className="border-b border-neutral-200 bg-neutral-50/70 text-neutral-600 dark:border-neutral-800 dark:bg-neutral-950/70 dark:text-neutral-300">
                          <th className="sticky left-0 z-10 min-w-[110px] border-r border-neutral-200 bg-neutral-50 px-4 py-3 font-semibold dark:border-neutral-800 dark:bg-neutral-950">
                            Category
                          </th>
                          {tbl.years.map((yr) => (
                            <th
                              key={yr}
                              className="min-w-[90px] border-r border-neutral-100 px-4 py-3 text-center font-mono font-semibold last:border-r-0 dark:border-neutral-800"
                            >
                              {yr}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                        {tbl.rows.map((row, rIdx) => (
                          <tr
                            key={rIdx}
                            className="hover:bg-neutral-50/60 dark:hover:bg-neutral-800/40"
                          >
                            <td className="sticky left-0 z-10 border-r border-neutral-200 bg-white px-4 py-3 font-semibold text-neutral-900 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-100">
                              {row.category}
                            </td>
                            {tbl.years.map((yr) => {
                              const val = row.values?.[yr];
                              const display = val && val.trim() ? val.trim() : 'N/A';
                              return (
                                <td
                                  key={yr}
                                  className={`border-r border-neutral-100 px-4 py-3 text-center font-mono last:border-r-0 dark:border-neutral-800 ${
                                    display === 'N/A'
                                      ? 'text-neutral-400 dark:text-neutral-600'
                                      : 'font-medium text-neutral-900 dark:text-neutral-100'
                                  }`}
                                >
                                  {display}
                                </td>
                              );
                            })}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <PdfViewerModal
          open={pdfViewerOpen}
          onClose={() => setPdfViewerOpen(false)}
          title={`${selectedDoc.examName} — ${selectedDoc.title}`}
          pdfUrl={`/api/student/cutoffs/${selectedDoc._id}/pdf`}
          downloadFileName={selectedDoc.pdf?.originalName || 'exam-cutoff.pdf'}
        />
      </StudentLayout>
    );
  }

  // EXAM-WISE BOXES VIEW
  return (
    <StudentLayout title="Competitive Exam Cutoffs">
      <div className="space-y-6 min-w-0">
        <div className="rounded-lg border border-neutral-200 bg-white p-4 sm:p-5 dark:border-neutral-800 dark:bg-neutral-900">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-600 dark:bg-brand-950/60 dark:text-brand-400">
                <Award className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-base sm:text-lg font-semibold text-neutral-900 dark:text-neutral-100">
                  Competitive Exam Cutoffs
                </h2>
                <p className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
                  Select an examination below to view its consolidated multi-year category-wise
                  cutoff comparison table and original PDF.
                </p>
              </div>
            </div>

            <div className="relative w-full sm:w-64 shrink-0">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-neutral-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search exam or cutoff title..."
                className="w-full rounded-md border border-neutral-200 bg-white py-1.5 pl-9 pr-3 text-xs dark:border-neutral-800 dark:bg-neutral-950"
              />
            </div>
          </div>
        </div>

        {loading ? (
          <CardSkeleton count={4} />
        ) : groupedByExam.length === 0 ? (
          <EmptyState
            icon={<Award className="h-6 w-6" />}
            title="No published exam cutoffs yet"
            description="Published competitive exam cutoff tables and PDFs will appear here once uploaded by your administrator."
          />
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {groupedByExam.map(({ examName, entries }) => {
              const primary = entries[0];
              return (
                <div
                  key={examName}
                  className="flex flex-col justify-between rounded-lg border border-neutral-200 bg-white p-5 shadow-2xs dark:border-neutral-800 dark:bg-neutral-900"
                >
                  <div className="space-y-3 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <Badge variant="amber">{examName}</Badge>
                      {primary.yearRange && (
                        <span className="font-mono text-[11px] text-neutral-500">
                          {primary.yearRange}
                        </span>
                      )}
                    </div>

                    {entries.length === 1 ? (
                      <>
                        <h3 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
                          {primary.title}
                        </h3>
                        {primary.description && (
                          <p className="line-clamp-2 text-xs text-neutral-500 dark:text-neutral-400">
                            {primary.description}
                          </p>
                        )}
                      </>
                    ) : (
                      <div className="space-y-1.5">
                        <p className="text-[11px] font-medium text-neutral-500">
                          {entries.length} Cutoff Reports Available:
                        </p>
                        <div className="space-y-1.5">
                          {entries.map((entry) => (
                            <button
                              key={entry._id}
                              type="button"
                              onClick={() => setSelectedDoc(entry)}
                              className="flex w-full items-center justify-between gap-2 rounded-md border border-neutral-200 bg-neutral-50 px-3 py-2 text-left text-xs hover:border-brand-500 dark:border-neutral-800 dark:bg-neutral-950"
                            >
                              <div className="min-w-0">
                                <p className="truncate font-semibold text-neutral-900 dark:text-neutral-100">
                                  {entry.title}
                                </p>
                                <p className="text-[10px] text-neutral-500">
                                  {entry.cutoffType}
                                  {entry.yearRange ? ` · ${entry.yearRange}` : ''}
                                </p>
                              </div>
                              <ChevronRight className="h-3.5 w-3.5 shrink-0 text-neutral-400" />
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  {entries.length === 1 && (
                    <button
                      type="button"
                      onClick={() => setSelectedDoc(primary)}
                      className="mt-4 inline-flex w-full items-center justify-center gap-1.5 rounded-md bg-brand-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-brand-700"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      View Cutoff
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </StudentLayout>
  );
}
