import React, { useEffect, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import { ChevronLeft, ChevronRight, ImagePlus, ScanText } from 'lucide-react';
import { api, ApiError } from '../../services/api';
import { useToast } from '../../contexts/ToastContext';
import { SourceCropBox } from '../../types';

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  'pdfjs-dist/build/pdf.worker.min.mjs',
  import.meta.url
).toString();

interface PdfPageCropperProps {
  testId: string;
  questionId: string;
  initialPage: number;
  totalPages: number;
  initialCrop?: SourceCropBox | null;
  onOcrText: (text: string) => void;
  onDiagramAttached: () => void;
}

interface CropRect {
  startX: number;
  startY: number;
  endX: number;
  endY: number;
}

export function PdfPageCropper({
  testId,
  questionId,
  initialPage,
  totalPages,
  initialCrop,
  onOcrText,
  onDiagramAttached
}: PdfPageCropperProps) {
  const { toast } = useToast();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [page, setPage] = useState(Math.max(1, Math.min(totalPages || 1, initialPage || 1)));
  const [rendering, setRendering] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [crop, setCrop] = useState<CropRect | null>(null);

  useEffect(() => {
    setPage(Math.max(1, Math.min(totalPages || 1, initialPage || 1)));
    setCrop(null);
  }, [initialPage, totalPages, questionId]);

  useEffect(() => {
    let cancelled = false;
    let loadingTask: pdfjsLib.PDFDocumentLoadingTask | null = null;

    const renderPage = async () => {
      setRendering(true);
      try {
        const res = await fetch(`/api/admin/tests/${testId}/pdf`, { credentials: 'include' });
        if (!res.ok) throw new Error('Failed to load PDF');
        const buf = await res.arrayBuffer();
        if (cancelled) return;

        loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(buf) });
        const pdf = await loadingTask.promise;
        if (cancelled) return;

        const targetPage = Math.max(1, Math.min(pdf.numPages, page));
        const pdfPage = await pdf.getPage(targetPage);
        const viewport = pdfPage.getViewport({ scale: 1.6 });

        const canvas = canvasRef.current;
        if (!canvas || cancelled) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        canvas.width = viewport.width;
        canvas.height = viewport.height;
        await pdfPage.render({ canvasContext: ctx, viewport }).promise;
        if (!cancelled && initialCrop && (initialCrop.page || 1) === targetPage) {
          setCrop({
            startX: initialCrop.x * viewport.width,
            startY: initialCrop.y * viewport.height,
            endX: (initialCrop.x + initialCrop.width) * viewport.width,
            endY: (initialCrop.y + initialCrop.height) * viewport.height
          });
        }
      } catch {
        // Ignore render errors if modal closed
      } finally {
        if (!cancelled) setRendering(false);
        if (loadingTask) loadingTask.destroy().catch(() => {});
      }
    };

    renderPage();
    return () => {
      cancelled = true;
      if (loadingTask) loadingTask.destroy().catch(() => {});
    };
  }, [testId, page]);

  const getRelativeCoords = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    return {
      x: Math.max(0, Math.min(canvas.width, (e.clientX - rect.left) * scaleX)),
      y: Math.max(0, Math.min(canvas.height, (e.clientY - rect.top) * scaleY))
    };
  };

  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const pt = getRelativeCoords(e);
    setDragging(true);
    setCrop({ startX: pt.x, startY: pt.y, endX: pt.x, endY: pt.y });
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!dragging || !crop) return;
    const pt = getRelativeCoords(e);
    setCrop({ ...crop, endX: pt.x, endY: pt.y });
  };

  const handleMouseUp = () => {
    setDragging(false);
  };

  const extractBlob = async (): Promise<Blob | null> => {
    const canvas = canvasRef.current;
    if (!canvas) return null;

    let sx = 0;
    let sy = 0;
    let sw = canvas.width;
    let sh = canvas.height;

    if (crop) {
      const x1 = Math.min(crop.startX, crop.endX);
      const y1 = Math.min(crop.startY, crop.endY);
      const x2 = Math.max(crop.startX, crop.endX);
      const y2 = Math.max(crop.startY, crop.endY);
      if (x2 - x1 > 12 && y2 - y1 > 12) {
        sx = x1;
        sy = y1;
        sw = x2 - x1;
        sh = y2 - y1;
      }
    }

    const out = document.createElement('canvas');
    out.width = Math.round(sw);
    out.height = Math.round(sh);
    const outCtx = out.getContext('2d');
    if (!outCtx) return null;
    outCtx.drawImage(canvas, sx, sy, sw, sh, 0, 0, sw, sh);

    return new Promise((resolve) => out.toBlob((b) => resolve(b), 'image/png'));
  };

  const handleRunOcr = async () => {
    setProcessing(true);
    try {
      const blob = await extractBlob();
      if (!blob) throw new Error('Unable to capture PDF region');
      const fd = new FormData();
      fd.append('image', blob, `page-${page}-crop.png`);
      fd.append('lang', 'hin+eng');
      const res = await api.post<{ text: string; confidence: number }>(
        `/api/admin/tests/${testId}/questions/${questionId}/ocr`,
        fd
      );
      if (!res.text) {
        toast('info', 'No text detected', 'Try selecting a tighter region around the question.');
      } else {
        onOcrText(res.text);
        toast(
          'success',
          'Hindi OCR Complete',
          `Confidence: ${Math.round(res.confidence * 100)}%. Review text before saving.`
        );
      }
    } catch (err) {
      toast('error', 'OCR failed', err instanceof ApiError ? err.message : 'Error');
    } finally {
      setProcessing(false);
    }
  };

  const handleAttachCropAsImage = async () => {
    setProcessing(true);
    try {
      const blob = await extractBlob();
      if (!blob) throw new Error('Unable to capture PDF region');
      const fd = new FormData();
      fd.append('image', blob, `diagram-p${page}.png`);
      await api.post(`/api/admin/tests/${testId}/questions/${questionId}/image`, fd);
      onDiagramAttached();
      toast('success', 'Cropped image saved to question');
    } catch (err) {
      toast('error', 'Attach failed', err instanceof ApiError ? err.message : 'Error');
    } finally {
      setProcessing(false);
    }
  };

  const handleSaveCropCoords = async () => {
    if (!crop || !canvasRef.current) {
      toast('warning', 'Select a region first', 'Drag on the PDF page to select the question box.');
      return;
    }
    const cw = canvasRef.current.width || 1;
    const ch = canvasRef.current.height || 1;
    const x1 = Math.min(crop.startX, crop.endX);
    const y1 = Math.min(crop.startY, crop.endY);
    const w = Math.abs(crop.endX - crop.startX);
    const h = Math.abs(crop.endY - crop.startY);
    if (w < 12 || h < 12) {
      toast('warning', 'Selection too small', 'Drag a larger box covering the question and options.');
      return;
    }
    setProcessing(true);
    try {
      await api.put(`/api/admin/tests/${testId}/questions/${questionId}`, {
        sourceCrop: {
          page,
          x: Number((x1 / cw).toFixed(4)),
          y: Number((y1 / ch).toFixed(4)),
          width: Number((w / cw).toFixed(4)),
          height: Number((h / ch).toFixed(4)),
          confidence: 1
        }
      });
      onDiagramAttached();
      toast('success', 'Crop coordinates updated', `Saved Page ${page} crop region.`);
    } catch (err) {
      toast('error', 'Save crop failed', err instanceof ApiError ? err.message : 'Error');
    } finally {
      setProcessing(false);
    }
  };

  const overlayStyle = (() => {
    if (!crop || !canvasRef.current) return null;
    const cw = canvasRef.current.width || 1;
    const ch = canvasRef.current.height || 1;
    const x1 = Math.min(crop.startX, crop.endX);
    const y1 = Math.min(crop.startY, crop.endY);
    const w = Math.abs(crop.endX - crop.startX);
    const h = Math.abs(crop.endY - crop.startY);
    if (w < 6 || h < 6) return null;
    return {
      left: `${(x1 / cw) * 100}%`,
      top: `${(y1 / ch) * 100}%`,
      width: `${(w / cw) * 100}%`,
      height: `${(h / ch) * 100}%`
    };
  })();

  return (
    <div className="rounded-lg border border-neutral-200 bg-neutral-50 p-3 space-y-2.5 dark:border-neutral-800 dark:bg-neutral-950">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => {
              setPage((p) => Math.max(1, p - 1));
              setCrop(null);
            }}
            className="rounded border border-neutral-300 bg-white p-1 disabled:opacity-40 dark:border-neutral-700 dark:bg-neutral-900"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </button>
          <span className="font-mono font-medium">
            Page {page} / {totalPages || 1}
          </span>
          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => {
              setPage((p) => Math.min(totalPages, p + 1));
              setCrop(null);
            }}
            className="rounded border border-neutral-300 bg-white p-1 disabled:opacity-40 dark:border-neutral-700 dark:bg-neutral-900"
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={processing || rendering}
            onClick={handleRunOcr}
            className="inline-flex items-center gap-1 rounded bg-brand-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-brand-700 disabled:opacity-50"
          >
            <ScanText className="h-3.5 w-3.5" />
            {processing ? 'Running OCR...' : 'Hindi OCR (hin+eng)'}
          </button>
          <button
            type="button"
            disabled={processing || rendering || !crop}
            onClick={handleSaveCropCoords}
            className="inline-flex items-center gap-1 rounded border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-[11px] font-medium text-emerald-700 hover:bg-emerald-100 disabled:opacity-50 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
          >
            Save Crop Region
          </button>
          <button
            type="button"
            disabled={processing || rendering}
            onClick={handleAttachCropAsImage}
            className="inline-flex items-center gap-1 rounded border border-neutral-300 bg-white px-2.5 py-1 text-[11px] font-medium text-neutral-700 hover:bg-neutral-100 disabled:opacity-50 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-200"
          >
            <ImagePlus className="h-3.5 w-3.5" />
            Attach Crop as Image
          </button>
        </div>
      </div>

      <p className="text-[11px] text-neutral-500">
        Drag on the PDF page below to crop a specific question or diagram (leave unselected to OCR the full page).
      </p>

      <div className="relative max-h-[420px] overflow-auto rounded border border-neutral-300 bg-white dark:border-neutral-700">
        <div className="relative inline-block w-full">
          <canvas
            ref={canvasRef}
            onMouseDown={handleMouseDown}
            onMouseMove={handleMouseMove}
            onMouseUp={handleMouseUp}
            onMouseLeave={handleMouseUp}
            className="block w-full h-auto cursor-crosshair select-none"
          />
          {overlayStyle && (
            <div
              style={overlayStyle}
              className="pointer-events-none absolute border-2 border-brand-500 bg-brand-500/15"
            />
          )}
        </div>
        {rendering && (
          <div className="absolute inset-0 flex items-center justify-center bg-neutral-950/30 text-xs font-medium text-white">
            Rendering PDF page...
          </div>
        )}
      </div>
    </div>
  );
}
