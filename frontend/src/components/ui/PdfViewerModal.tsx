import { useCallback, useEffect, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Download,
  Loader2,
  RefreshCw,
  X,
  ZoomIn,
  ZoomOut
} from 'lucide-react';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

interface PdfViewerModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  pdfUrl: string;
  downloadFileName?: string;
}

function PdfPageCanvas({
  pdfDoc,
  pageNumber,
  scale
}: {
  pdfDoc: PDFDocumentProxy;
  pageNumber: number;
  scale: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [rendered, setRendered] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let renderTask: { cancel?: () => void; promise: Promise<void> } | null = null;

    async function renderPage() {
      const canvas = canvasRef.current;
      const container = containerRef.current;
      if (!canvas || !container) return;

      try {
        const page = await pdfDoc.getPage(pageNumber);
        if (cancelled) return;

        // Fit container width on initial scale 1, then multiply by user zoom
        const baseViewport = page.getViewport({ scale: 1 });
        const maxAvailableWidth = Math.max(280, container.clientWidth - 16);
        const fitScale = Math.min(1.5, maxAvailableWidth / baseViewport.width);
        const effectiveScale = fitScale * scale;

        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const viewport = page.getViewport({ scale: effectiveScale });

        canvas.width = Math.floor(viewport.width * dpr);
        canvas.height = Math.floor(viewport.height * dpr);
        canvas.style.width = `${Math.floor(viewport.width)}px`;
        canvas.style.height = `${Math.floor(viewport.height)}px`;

        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        renderTask = page.render({ canvasContext: ctx, viewport });
        await renderTask.promise;
        if (!cancelled) setRendered(true);
      } catch {
        // Ignore cancelled render tasks during rapid zoom/unmount
      }
    }

    setRendered(false);
    renderPage();

    return () => {
      cancelled = true;
      if (renderTask?.cancel) renderTask.cancel();
    };
  }, [pdfDoc, pageNumber, scale]);

  return (
    <div
      ref={containerRef}
      data-page={pageNumber}
      className="relative flex w-full justify-center py-2"
    >
      {!rendered && (
        <div className="flex h-48 w-full max-w-2xl items-center justify-center rounded-lg border border-neutral-800 bg-neutral-900/60 text-xs text-neutral-400">
          Rendering page {pageNumber}...
        </div>
      )}
      <canvas
        ref={canvasRef}
        className={`rounded shadow-md bg-white ${rendered ? 'block' : 'hidden'}`}
      />
    </div>
  );
}

export function PdfViewerModal({
  open,
  onClose,
  title,
  pdfUrl,
  downloadFileName = 'document.pdf'
}: PdfViewerModalProps) {
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null);
  const [numPages, setNumPages] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [zoom, setZoom] = useState(1);
  const [pdfBytes, setPdfBytes] = useState<Uint8Array | null>(null);

  const scrollRef = useRef<HTMLDivElement | null>(null);

  const loadPdf = useCallback(async () => {
    if (!open || !pdfUrl) return;
    setLoading(true);
    setErrorMsg(null);
    setPdfDoc(null);
    setNumPages(0);
    setCurrentPage(1);

    try {
      const res = await fetch(pdfUrl, { credentials: 'include' });
      if (!res.ok) {
        let friendly = 'Unable to load this PDF right now. Please try again.';
        const ct = res.headers.get('content-type') || '';
        if (ct.includes('application/json')) {
          const body = await res.json().catch(() => null);
          const code = body?.error?.code;
          if (code === 'PDF_NOT_FOUND' || res.status === 404) {
            friendly =
              'This PDF file is currently unavailable or has not been uploaded yet. Please contact your administrator or try again later.';
          } else if (res.status === 401 || res.status === 403) {
            friendly = 'Your session may have expired. Please refresh the page or sign in again.';
          } else if (body?.error?.message) {
            friendly = body.error.message;
          }
        }
        throw new Error(friendly);
      }

      const buf = await res.arrayBuffer();
      const bytes = new Uint8Array(buf);
      setPdfBytes(bytes);

      const loadingTask = pdfjsLib.getDocument({ data: bytes.slice(0) });
      const doc = await loadingTask.promise;
      setPdfDoc(doc);
      setNumPages(doc.numPages);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Failed to load PDF document. Please check your connection and retry.'
      );
    } finally {
      setLoading(false);
    }
  }, [open, pdfUrl]);

  useEffect(() => {
    if (open) {
      loadPdf();
    } else {
      setPdfDoc(null);
      setPdfBytes(null);
      setErrorMsg(null);
      setZoom(1);
    }
  }, [open, loadPdf]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const jumpToPage = (target: number) => {
    const clamped = Math.max(1, Math.min(numPages, target));
    setCurrentPage(clamped);
    const el = scrollRef.current?.querySelector(`[data-page="${clamped}"]`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const handleScroll = () => {
    const container = scrollRef.current;
    if (!container || numPages === 0) return;
    const containerTop = container.getBoundingClientRect().top;
    const pages = container.querySelectorAll<HTMLElement>('[data-page]');
    let bestPage = currentPage;
    let bestDist = Infinity;
    pages.forEach((p) => {
      const dist = Math.abs(p.getBoundingClientRect().top - containerTop - 16);
      if (dist < bestDist) {
        bestDist = dist;
        bestPage = Number(p.dataset.page || 1);
      }
    });
    if (bestPage !== currentPage) setCurrentPage(bestPage);
  };

  const handleDownload = () => {
    if (!pdfBytes) return;
    const blob = new Blob([new Uint8Array(pdfBytes)], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = downloadFileName.endsWith('.pdf') ? downloadFileName : `${downloadFileName}.pdf`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-neutral-950/80 sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        className="flex h-[100dvh] w-full flex-col overflow-hidden bg-white dark:bg-neutral-900 sm:h-[90vh] sm:max-w-5xl sm:rounded-xl sm:border sm:border-neutral-200 dark:sm:border-neutral-800"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 border-b border-neutral-200 px-3 py-2.5 sm:px-4 sm:py-3 dark:border-neutral-800">
          <h3 className="truncate text-sm font-semibold text-neutral-900 dark:text-neutral-100">
            {title}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close PDF viewer"
            className="shrink-0 rounded-md p-1.5 text-neutral-600 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-200 bg-neutral-50 px-3 py-2 text-xs dark:border-neutral-800 dark:bg-neutral-950">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={!pdfDoc || currentPage <= 1}
              onClick={() => jumpToPage(currentPage - 1)}
              className="inline-flex items-center rounded border border-neutral-200 bg-white p-1.5 hover:bg-neutral-100 disabled:opacity-40 dark:border-neutral-700 dark:bg-neutral-900 dark:hover:bg-neutral-800"
              aria-label="Previous page"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
            <span className="px-2 font-mono text-[11px] text-neutral-700 dark:text-neutral-300">
              {numPages > 0 ? `Page ${currentPage} / ${numPages}` : '—'}
            </span>
            <button
              type="button"
              disabled={!pdfDoc || currentPage >= numPages}
              onClick={() => jumpToPage(currentPage + 1)}
              className="inline-flex items-center rounded border border-neutral-200 bg-white p-1.5 hover:bg-neutral-100 disabled:opacity-40 dark:border-neutral-700 dark:bg-neutral-900 dark:hover:bg-neutral-800"
              aria-label="Next page"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={!pdfDoc || zoom <= 0.6}
              onClick={() => setZoom((z) => Math.max(0.6, Math.round((z - 0.2) * 10) / 10))}
              className="inline-flex items-center rounded border border-neutral-200 bg-white p-1.5 hover:bg-neutral-100 disabled:opacity-40 dark:border-neutral-700 dark:bg-neutral-900 dark:hover:bg-neutral-800"
              aria-label="Zoom out"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              disabled={!pdfDoc}
              onClick={() => setZoom(1)}
              className="rounded border border-neutral-200 bg-white px-2 py-1 font-mono text-[11px] hover:bg-neutral-100 disabled:opacity-40 dark:border-neutral-700 dark:bg-neutral-900 dark:hover:bg-neutral-800"
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              disabled={!pdfDoc || zoom >= 2.4}
              onClick={() => setZoom((z) => Math.min(2.4, Math.round((z + 0.2) * 10) / 10))}
              className="inline-flex items-center rounded border border-neutral-200 bg-white p-1.5 hover:bg-neutral-100 disabled:opacity-40 dark:border-neutral-700 dark:bg-neutral-900 dark:hover:bg-neutral-800"
              aria-label="Zoom in"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              disabled={!pdfBytes}
              onClick={handleDownload}
              className="ml-1 inline-flex items-center gap-1.5 rounded-md bg-brand-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-brand-700 disabled:opacity-40"
            >
              <Download className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Download PDF</span>
              <span className="sm:hidden">Save</span>
            </button>
          </div>
        </div>

        {/* Viewer Body */}
        <div
          ref={scrollRef}
          onScroll={handleScroll}
          className="flex-1 overflow-y-auto overflow-x-auto bg-neutral-200/70 p-2 sm:p-4 dark:bg-neutral-950"
        >
          {loading ? (
            <div className="flex h-full flex-col items-center justify-center gap-3 text-xs text-neutral-500">
              <Loader2 className="h-7 w-7 animate-spin text-brand-600" />
              <span>Loading PDF document...</span>
            </div>
          ) : errorMsg ? (
            <div className="flex h-full flex-col items-center justify-center gap-4 px-4 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-red-50 text-red-600 dark:bg-red-950/60 dark:text-red-400">
                <AlertCircle className="h-6 w-6" />
              </div>
              <div className="max-w-md space-y-1">
                <p className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
                  Unable to Open PDF
                </p>
                <p className="text-xs text-neutral-500 dark:text-neutral-400">{errorMsg}</p>
              </div>
              <button
                type="button"
                onClick={loadPdf}
                className="inline-flex items-center gap-1.5 rounded-md bg-brand-600 px-4 py-2 text-xs font-medium text-white hover:bg-brand-700"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Retry Loading PDF
              </button>
            </div>
          ) : pdfDoc ? (
            <div className="mx-auto flex flex-col items-center gap-2">
              {Array.from({ length: numPages }, (_, idx) => (
                <PdfPageCanvas
                  key={idx + 1}
                  pdfDoc={pdfDoc}
                  pageNumber={idx + 1}
                  scale={zoom}
                />
              ))}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
