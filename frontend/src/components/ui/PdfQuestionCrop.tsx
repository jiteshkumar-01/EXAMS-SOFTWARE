import { useEffect, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import { ImageIcon, X, ZoomIn } from 'lucide-react';
import { SourceCropBox } from '../../types';

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  'pdfjs-dist/build/pdf.worker.min.mjs',
  import.meta.url
).toString();

// Module-level cache so multiple questions on the same PDF reuse one fetch & parsed document
const pdfDocCache = new Map<string, Promise<pdfjsLib.PDFDocumentProxy>>();

function getCachedPdfDocument(pdfUrl: string): Promise<pdfjsLib.PDFDocumentProxy> {
  const existing = pdfDocCache.get(pdfUrl);
  if (existing) return existing;

  const promise = (async () => {
    const res = await fetch(pdfUrl, { credentials: 'include' });
    if (!res.ok) {
      throw new Error(`Failed to fetch PDF (${res.status})`);
    }
    const buf = await res.arrayBuffer();
    const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(buf) });
    return loadingTask.promise;
  })();

  pdfDocCache.set(pdfUrl, promise);
  promise.catch(() => {
    pdfDocCache.delete(pdfUrl);
  });
  return promise;
}

interface PdfQuestionCropProps {
  imageUrl?: string;
  pdfUrl?: string;
  sourceCrop?: SourceCropBox | null;
  alt: string;
  className?: string;
  maxHeightClass?: string;
  allowZoom?: boolean;
}

export function PdfQuestionCrop({
  imageUrl,
  pdfUrl,
  sourceCrop,
  alt,
  className = '',
  maxHeightClass = 'max-h-96',
  allowZoom = true
}: PdfQuestionCropProps) {
  const [dataUrl, setDataUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [zoomed, setZoomed] = useState(false);

  useEffect(() => {
    if (imageUrl || !pdfUrl || !sourceCrop) {
      setDataUrl(null);
      setLoading(false);
      setError(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(false);

    (async () => {
      try {
        const pdf = await getCachedPdfDocument(pdfUrl);
        if (cancelled) return;
        const pageNum = Math.max(1, Math.min(pdf.numPages, sourceCrop.page || 1));
        const page = await pdf.getPage(pageNum);
        const viewport = page.getViewport({ scale: 2.5 });

        const fullCanvas = document.createElement('canvas');
        fullCanvas.width = viewport.width;
        fullCanvas.height = viewport.height;
        const fullCtx = fullCanvas.getContext('2d');
        if (!fullCtx) throw new Error('Canvas 2D context unavailable');

        await page.render({ canvasContext: fullCtx, viewport }).promise;
        if (cancelled) return;

        const sx = Math.max(0, Math.floor(sourceCrop.x * viewport.width));
        const sy = Math.max(0, Math.floor(sourceCrop.y * viewport.height));
        const sw = Math.max(20, Math.min(viewport.width - sx, Math.ceil(sourceCrop.width * viewport.width)));
        const sh = Math.max(20, Math.min(viewport.height - sy, Math.ceil(sourceCrop.height * viewport.height)));

        const cropCanvas = document.createElement('canvas');
        cropCanvas.width = sw;
        cropCanvas.height = sh;
        const cropCtx = cropCanvas.getContext('2d');
        if (!cropCtx) throw new Error('Crop canvas context unavailable');

        cropCtx.drawImage(fullCanvas, sx, sy, sw, sh, 0, 0, sw, sh);
        if (!cancelled) {
          setDataUrl(cropCanvas.toDataURL('image/png'));
        }
      } catch {
        if (!cancelled) setError(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    imageUrl,
    pdfUrl,
    sourceCrop?.page,
    sourceCrop?.x,
    sourceCrop?.y,
    sourceCrop?.width,
    sourceCrop?.height
  ]);

  const resolvedSrc = imageUrl || dataUrl;

  if (!imageUrl && (!pdfUrl || !sourceCrop)) return null;

  if (!imageUrl && loading) {
    return (
      <div
        className={`flex h-36 w-full items-center justify-center rounded border border-neutral-200 bg-neutral-50 text-xs text-neutral-500 dark:border-neutral-800 dark:bg-neutral-950 ${className}`}
      >
        <span className="animate-pulse">Rendering high-resolution PDF crop (Page {sourceCrop?.page})...</span>
      </div>
    );
  }

  if (!imageUrl && (error || !resolvedSrc)) {
    return (
      <div
        className={`flex h-24 w-full items-center justify-center gap-1.5 rounded border border-dashed border-neutral-300 bg-neutral-50 text-xs text-neutral-500 dark:border-neutral-700 dark:bg-neutral-950 ${className}`}
      >
        <ImageIcon className="h-4 w-4" />
        <span>Original PDF crop unavailable (Page {sourceCrop?.page})</span>
      </div>
    );
  }

  return (
    <>
      <div className="relative group">
        <img
          src={resolvedSrc!}
          alt={alt}
          loading="lazy"
          onClick={() => allowZoom && setZoomed(true)}
          className={`w-full ${maxHeightClass} rounded border border-neutral-200 bg-white object-contain dark:border-neutral-700 ${
            allowZoom ? 'cursor-zoom-in' : ''
          } ${className}`}
        />
        {allowZoom && (
          <button
            type="button"
            onClick={() => setZoomed(true)}
            title="Zoom image"
            className="absolute bottom-2 right-2 inline-flex items-center gap-1 rounded bg-neutral-900/75 px-2 py-1 text-[10px] font-medium text-white opacity-85 hover:opacity-100"
          >
            <ZoomIn className="h-3 w-3" />
            Zoom
          </button>
        )}
      </div>

      {zoomed && resolvedSrc && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-neutral-950/85 p-3 sm:p-6"
          onClick={() => setZoomed(false)}
        >
          <div
            className="relative max-h-[92vh] max-w-4xl w-full overflow-auto rounded-lg bg-white p-2 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setZoomed(false)}
              className="absolute right-3 top-3 rounded-full bg-neutral-900/80 p-1.5 text-white hover:bg-neutral-900"
              aria-label="Close zoom"
            >
              <X className="h-4 w-4" />
            </button>
            <img src={resolvedSrc} alt={alt} className="w-full h-auto object-contain" />
          </div>
        </div>
      )}
    </>
  );
}
