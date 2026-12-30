import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Award,
  Calendar,
  Download,
  Eye,
  FileText,
  FolderOpen,
  Search
} from 'lucide-react';
import { StudentLayout } from '../../components/layout/StudentLayout';
import { Badge } from '../../components/ui/Badge';
import { PdfViewerModal } from '../../components/ui/PdfViewerModal';
import { CardSkeleton } from '../../components/ui/Skeleton';
import { useToast } from '../../contexts/ToastContext';
import { api, ApiError } from '../../services/api';
import { CutoffDocument } from '../../types';
import { formatBytes, formatDate } from '../../utils/format';

const DEFAULT_YEARS = [2026, 2025, 2024, 2023, 2022];

export function StudentCutoffsPage() {
  const { toast } = useToast();
  const [docs, setDocs] = useState<CutoffDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedYear, setSelectedYear] = useState<number | 'all'>('all');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [viewerDoc, setViewerDoc] = useState<CutoffDocument | null>(null);

  const loadCutoffs = useCallback(async () => {
    setLoading(true);
    try {
      const list = await api.get<CutoffDocument[]>('/api/student/cutoffs');
      setDocs(list);
    } catch (err) {
      toast(
        'error',
        'Failed to load cutoffs',
        err instanceof ApiError ? err.message : 'Unable to fetch cutoff documents'
      );
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadCutoffs();
  }, [loadCutoffs]);

  const years = useMemo(() => {
    const yearSet = new Set<number>(DEFAULT_YEARS);
    for (const d of docs) {
      yearSet.add(d.examYear);
    }
    return Array.from(yearSet).sort((a, b) => b - a);
  }, [docs]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const d of docs) {
      if (d.category) set.add(d.category);
    }
    return Array.from(set).sort();
  }, [docs]);

  const filteredDocs = useMemo(() => {
    return docs.filter((d) => {
      if (selectedYear !== 'all' && d.examYear !== selectedYear) return false;
      if (selectedCategory !== 'all' && d.category !== selectedCategory) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        return (
          d.title.toLowerCase().includes(q) ||
          d.category.toLowerCase().includes(q) ||
          String(d.examYear).includes(q) ||
          (d.description || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [docs, selectedYear, selectedCategory, search]);

  const visibleYears = useMemo(() => {
    if (selectedYear !== 'all') return [selectedYear];
    return years;
  }, [years, selectedYear]);

  const docsByYear = useMemo(() => {
    const map = new Map<number, CutoffDocument[]>();
    for (const d of filteredDocs) {
      const list = map.get(d.examYear) || [];
      list.push(d);
      map.set(d.examYear, list);
    }
    return map;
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
      a.download = doc.pdf?.originalName || `SSC-GD-${doc.examYear}-${doc.title}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      toast('error', 'Download failed', err instanceof Error ? err.message : 'Please try again.');
    }
  };

  return (
    <StudentLayout title="SSC GD Cutoffs">
      <div className="space-y-6 min-w-0">
        {/* Header Banner */}
        <div className="rounded-lg border border-neutral-200 bg-white p-4 sm:p-5 dark:border-neutral-800 dark:bg-neutral-900">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-600 dark:bg-brand-950/60 dark:text-brand-400">
                <Award className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-base sm:text-lg font-semibold text-neutral-900 dark:text-neutral-100">
                  SSC GD Cutoffs
                </h2>
                <p className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
                  Official year-wise SSC GD cutoff PDFs (State-wise, Category-wise, Male/Female,
                  Force-wise, and Final Result cutoffs).
                </p>
              </div>
            </div>
            <div className="text-xs text-neutral-500 shrink-0">
              <span className="font-mono font-semibold text-brand-600">{docs.length}</span>{' '}
              published PDF{docs.length === 1 ? '' : 's'}
            </div>
          </div>
        </div>

        {/* Filters */}
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setSelectedYear('all')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                selectedYear === 'all'
                  ? 'bg-brand-600 text-white'
                  : 'border border-neutral-200 bg-white text-neutral-700 hover:bg-neutral-100 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-300 dark:hover:bg-neutral-800'
              }`}
            >
              All Years
            </button>
            {years.map((yr) => (
              <button
                key={yr}
                type="button"
                onClick={() => setSelectedYear(yr)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                  selectedYear === yr
                    ? 'bg-brand-600 text-white'
                    : 'border border-neutral-200 bg-white text-neutral-700 hover:bg-neutral-100 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-300 dark:hover:bg-neutral-800'
                }`}
              >
                {yr}
              </button>
            ))}
          </div>

          <div className="flex flex-col sm:flex-row gap-2.5">
            <div className="relative flex-1 max-w-md">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-neutral-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search cutoff title, category, or year..."
                className="w-full rounded-md border border-neutral-200 bg-white py-1.5 pl-9 pr-3 text-sm dark:border-neutral-800 dark:bg-neutral-900"
              />
            </div>
            {categories.length > 0 && (
              <select
                value={selectedCategory}
                onChange={(e) => setSelectedCategory(e.target.value)}
                className="rounded-md border border-neutral-200 bg-white px-3 py-1.5 text-sm dark:border-neutral-800 dark:bg-neutral-900"
              >
                <option value="all">All Categories</option>
                {categories.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>

        {/* Year-wise Sections */}
        {loading ? (
          <CardSkeleton count={4} />
        ) : (
          <div className="space-y-6">
            {visibleYears.map((year) => {
              const yearDocs = docsByYear.get(year) || [];
              return (
                <section
                  key={year}
                  className="rounded-lg border border-neutral-200 bg-white p-4 sm:p-5 dark:border-neutral-800 dark:bg-neutral-900"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-100 pb-3 dark:border-neutral-800">
                    <div className="flex items-center gap-2">
                      <Calendar className="h-4 w-4 text-brand-600" />
                      <h3 className="text-sm sm:text-base font-bold text-neutral-900 dark:text-neutral-100">
                        SSC GD {year}
                      </h3>
                    </div>
                    <Badge variant={yearDocs.length > 0 ? 'amber' : 'neutral'}>
                      {yearDocs.length > 0
                        ? `${yearDocs.length} Document${yearDocs.length > 1 ? 's' : ''}`
                        : 'Not Uploaded Yet'}
                    </Badge>
                  </div>

                  {yearDocs.length === 0 ? (
                    <div className="flex items-center gap-2.5 py-5 text-xs text-neutral-500 dark:text-neutral-400">
                      <FolderOpen className="h-4 w-4 shrink-0 text-neutral-400" />
                      <span>
                        Not Uploaded Yet — Official SSC GD {year} cutoff PDFs will appear here once
                        uploaded and published by the administrator.
                      </span>
                    </div>
                  ) : (
                    <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
                      {yearDocs.map((doc) => (
                        <div
                          key={doc._id}
                          className="flex flex-col justify-between rounded-lg border border-neutral-200 bg-neutral-50/70 p-4 dark:border-neutral-800 dark:bg-neutral-950/60"
                        >
                          <div className="space-y-2 min-w-0">
                            <div className="flex flex-wrap items-center justify-between gap-1.5">
                              <Badge variant="amber">{doc.category}</Badge>
                              <span className="font-mono text-[11px] text-neutral-500">
                                {doc.examYear}
                              </span>
                            </div>

                            <h4 className="line-clamp-2 text-sm font-semibold text-neutral-900 dark:text-neutral-100">
                              {doc.title}
                            </h4>

                            {doc.description && (
                              <p className="line-clamp-2 text-xs text-neutral-500 dark:text-neutral-400">
                                {doc.description}
                              </p>
                            )}

                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-1 text-[11px] text-neutral-500">
                              <span className="flex items-center gap-1">
                                <FileText className="h-3 w-3" />
                                {doc.pdf?.pageCount || 1} page
                                {(doc.pdf?.pageCount || 1) > 1 ? 's' : ''}
                              </span>
                              {doc.pdf?.sizeBytes && <span>{formatBytes(doc.pdf.sizeBytes)}</span>}
                              <span>Uploaded {formatDate(doc.createdAt)}</span>
                            </div>
                          </div>

                          <div className="mt-4 grid grid-cols-2 gap-2">
                            <button
                              type="button"
                              onClick={() => setViewerDoc(doc)}
                              className="inline-flex items-center justify-center gap-1.5 rounded-md bg-brand-600 px-3 py-2 text-xs font-medium text-white hover:bg-brand-700"
                            >
                              <Eye className="h-3.5 w-3.5" />
                              View PDF
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDownload(doc)}
                              className="inline-flex items-center justify-center gap-1.5 rounded-md border border-neutral-300 bg-white px-3 py-2 text-xs font-medium text-neutral-700 hover:bg-neutral-100 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-200 dark:hover:bg-neutral-800"
                            >
                              <Download className="h-3.5 w-3.5" />
                              Download
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              );
            })}
          </div>
        )}
      </div>

      <PdfViewerModal
        open={Boolean(viewerDoc)}
        onClose={() => setViewerDoc(null)}
        title={viewerDoc ? `${viewerDoc.title} (SSC GD ${viewerDoc.examYear})` : 'Cutoff PDF'}
        pdfUrl={viewerDoc ? `/api/student/cutoffs/${viewerDoc._id}/pdf` : ''}
        downloadFileName={viewerDoc?.pdf?.originalName || 'ssc-gd-cutoff.pdf'}
      />
    </StudentLayout>
  );
}
