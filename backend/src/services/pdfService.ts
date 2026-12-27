import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import { PDFDocument } from 'pdf-lib';
import { env } from '../config/env.js';
import { AppError } from '../utils/errors.js';

export interface ParsedPdfInfo {
  originalName: string;
  storedName: string;
  storagePath: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  pageCount: number;
  metadata: {
    title?: string;
    author?: string;
    subject?: string;
    creator?: string;
    producer?: string;
  };
  ocrStatus: 'none' | 'pending' | 'completed' | 'failed';
  extractedTextSnippet?: string;
}

export function getImageStorageDir(): string {
  return path.resolve(env.pdfStorageDir, '../images');
}

export async function ensurePdfStorageDir(): Promise<void> {
  await fs.mkdir(env.pdfStorageDir, { recursive: true });
  await fs.mkdir(getImageStorageDir(), { recursive: true });
}

export async function validateAndProcessPdf(
  buffer: Buffer,
  originalName: string,
  mimeType: string
): Promise<ParsedPdfInfo> {
  if (!buffer || buffer.length < 5) {
    throw new AppError('Uploaded file is empty or corrupted.', 400, 'INVALID_PDF');
  }

  const header = buffer.subarray(0, 5).toString('ascii');
  if (header !== '%PDF-') {
    throw new AppError('Invalid file format. Only genuine PDF files are accepted.', 400, 'INVALID_PDF');
  }

  let pdfDoc: PDFDocument;
  try {
    pdfDoc = await PDFDocument.load(buffer, { ignoreEncryption: true });
  } catch {
    throw new AppError(
      'Unable to parse PDF. Ensure the file is a valid PDF document.',
      400,
      'CORRUPT_OR_ENCRYPTED_PDF'
    );
  }

  const pageCount = pdfDoc.getPageCount();
  if (pageCount < 1) {
    throw new AppError('PDF document contains zero pages.', 400, 'EMPTY_PDF');
  }

  const metadata = {
    title: pdfDoc.getTitle() || undefined,
    author: pdfDoc.getAuthor() || undefined,
    subject: pdfDoc.getSubject() || undefined,
    creator: pdfDoc.getCreator() || undefined,
    producer: pdfDoc.getProducer() || undefined
  };

  const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
  const storedName = `${Date.now()}-${crypto.randomBytes(12).toString('hex')}.pdf`;

  await ensurePdfStorageDir();
  const storagePath = path.join(env.pdfStorageDir, storedName);
  await fs.writeFile(storagePath, buffer);

  return {
    originalName,
    storedName,
    storagePath,
    mimeType: mimeType || 'application/pdf',
    sizeBytes: buffer.length,
    sha256,
    pageCount,
    metadata,
    ocrStatus: env.ocrMode === 'tesseract' ? 'pending' : 'none'
  };
}

export async function saveQuestionImage(
  buffer: Buffer,
  originalName: string,
  mimeType: string
): Promise<{ originalName: string; storedName: string; storagePath: string; mimeType: string }> {
  await ensurePdfStorageDir();
  const ext = path.extname(originalName) || '.png';
  const storedName = `qimg-${Date.now()}-${crypto.randomBytes(8).toString('hex')}${ext}`;
  const storagePath = path.join(getImageStorageDir(), storedName);
  await fs.writeFile(storagePath, buffer);
  return { originalName, storedName, storagePath, mimeType };
}

export async function deleteStoredPdf(storagePath: string): Promise<void> {
  if (!storagePath) return;
  try {
    await fs.unlink(storagePath);
  } catch {
    // Ignore if already deleted
  }
}

export async function copyStoredPdf(sourcePath: string): Promise<{ storedName: string; storagePath: string }> {
  await ensurePdfStorageDir();
  const storedName = `${Date.now()}-${crypto.randomBytes(12).toString('hex')}.pdf`;
  const storagePath = path.join(env.pdfStorageDir, storedName);
  await fs.copyFile(sourcePath, storagePath);
  return { storedName, storagePath };
}
