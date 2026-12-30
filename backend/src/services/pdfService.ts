import crypto from 'crypto';
import fsSync from 'fs';
import fs from 'fs/promises';
import path from 'path';
import { Readable } from 'stream';
import { Response } from 'express';
import mongoose from 'mongoose';
import { GridFSBucket, ObjectId } from 'mongodb';
import { PDFDocument } from 'pdf-lib';
import { env } from '../config/env.js';
import { AppError } from '../utils/errors.js';

export interface ParsedPdfInfo {
  originalName: string;
  storedName: string;
  storagePath: string;
  gridFsId?: string;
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

const GRIDFS_BUCKET = 'study_files';

function getGridFSBucket(): GridFSBucket | null {
  const db = mongoose.connection?.db;
  if (mongoose.connection.readyState !== 1 || !db) return null;
  return new GridFSBucket(db, { bucketName: GRIDFS_BUCKET });
}

export async function uploadBufferToGridFS(
  buffer: Buffer,
  filename: string,
  contentType: string
): Promise<string | undefined> {
  const bucket = getGridFSBucket();
  if (!bucket) return undefined;

  return new Promise((resolve, reject) => {
    const uploadStream = bucket.openUploadStream(filename, {
      contentType
    });
    const readable = Readable.from(buffer);
    readable
      .pipe(uploadStream)
      .on('error', (err) => reject(err))
      .on('finish', () => resolve(uploadStream.id.toString()));
  });
}

export async function readBufferFromGridFS(gridFsId: string): Promise<Buffer | null> {
  const bucket = getGridFSBucket();
  if (!bucket || !ObjectId.isValid(gridFsId)) return null;
  const _id = new ObjectId(gridFsId);
  const files = await bucket.find({ _id }).limit(1).toArray();
  if (!files.length) return null;

  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    bucket
      .openDownloadStream(_id)
      .on('data', (chunk: Buffer) => chunks.push(chunk))
      .on('error', (err) => reject(err))
      .on('end', () => resolve(Buffer.concat(chunks)));
  });
}

export async function readStoredPdfBuffer(
  fileRef: { storagePath?: string; gridFsId?: string } | undefined | null
): Promise<Buffer | null> {
  if (!fileRef) return null;
  if (fileRef.storagePath && fsSync.existsSync(fileRef.storagePath)) {
    return fs.readFile(fileRef.storagePath);
  }
  if (fileRef.gridFsId) {
    return readBufferFromGridFS(fileRef.gridFsId);
  }
  return null;
}

export async function streamStoredFile(
  fileRef: { storagePath?: string; gridFsId?: string } | undefined | null,
  res: Response,
  headers: Record<string, string>
): Promise<boolean> {
  if (!fileRef) return false;

  // 1. Prefer fast local disk cache if file exists
  if (fileRef.storagePath && fsSync.existsSync(fileRef.storagePath)) {
    for (const [key, val] of Object.entries(headers)) {
      res.setHeader(key, val);
    }
    fsSync.createReadStream(fileRef.storagePath).pipe(res);
    return true;
  }

  // 2. Fallback to persistent MongoDB GridFS (survives Render ephemeral filesystem restarts)
  if (fileRef.gridFsId && ObjectId.isValid(fileRef.gridFsId)) {
    const bucket = getGridFSBucket();
    if (bucket) {
      const _id = new ObjectId(fileRef.gridFsId);
      const files = await bucket.find({ _id }).limit(1).toArray();
      if (files.length > 0) {
        for (const [key, val] of Object.entries(headers)) {
          res.setHeader(key, val);
        }
        bucket.openDownloadStream(_id).pipe(res);
        return true;
      }
    }
  }

  return false;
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
  const resolvedMime = mimeType || 'application/pdf';

  await ensurePdfStorageDir();
  const storagePath = path.join(env.pdfStorageDir, storedName);
  await fs.writeFile(storagePath, buffer);

  const gridFsId = await uploadBufferToGridFS(buffer, storedName, resolvedMime);

  return {
    originalName,
    storedName,
    storagePath,
    gridFsId,
    mimeType: resolvedMime,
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
): Promise<{
  originalName: string;
  storedName: string;
  storagePath: string;
  gridFsId?: string;
  mimeType: string;
}> {
  await ensurePdfStorageDir();
  const ext = path.extname(originalName) || '.png';
  const storedName = `qimg-${Date.now()}-${crypto.randomBytes(8).toString('hex')}${ext}`;
  const storagePath = path.join(getImageStorageDir(), storedName);
  await fs.writeFile(storagePath, buffer);
  const gridFsId = await uploadBufferToGridFS(buffer, storedName, mimeType || 'image/png');
  return { originalName, storedName, storagePath, gridFsId, mimeType };
}

export async function deleteStoredPdf(storagePath?: string, gridFsId?: string): Promise<void> {
  if (storagePath) {
    try {
      await fs.unlink(storagePath);
    } catch {
      // Ignore if already deleted
    }
  }
  if (gridFsId && ObjectId.isValid(gridFsId)) {
    try {
      const bucket = getGridFSBucket();
      if (bucket) await bucket.delete(new ObjectId(gridFsId));
    } catch {
      // Ignore if already deleted
    }
  }
}

export async function copyStoredPdf(
  sourcePath?: string,
  sourceGridFsId?: string
): Promise<{ storedName: string; storagePath: string; gridFsId?: string }> {
  await ensurePdfStorageDir();
  const storedName = `${Date.now()}-${crypto.randomBytes(12).toString('hex')}.pdf`;
  const storagePath = path.join(env.pdfStorageDir, storedName);

  let buffer: Buffer | null = null;
  if (sourcePath && fsSync.existsSync(sourcePath)) {
    buffer = await fs.readFile(sourcePath);
  } else if (sourceGridFsId) {
    buffer = await readBufferFromGridFS(sourceGridFsId);
  }

  if (!buffer) {
    throw new AppError('Source PDF file not found for duplication.', 404, 'PDF_NOT_FOUND');
  }

  await fs.writeFile(storagePath, buffer);
  const gridFsId = await uploadBufferToGridFS(buffer, storedName, 'application/pdf');
  return { storedName, storagePath, gridFsId };
}
