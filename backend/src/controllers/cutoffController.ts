import { Response } from 'express';
import { z } from 'zod';
import { AuthenticatedRequest } from '../middleware/auth.js';
import { CutoffDocument, ICutoffDocument } from '../models/CutoffDocument.js';
import { AdminAuditLog } from '../models/AdminAuditLog.js';
import { AppError } from '../utils/errors.js';
import { deleteStoredPdf, streamStoredFile, validateAndProcessPdf } from '../services/pdfService.js';

const booleanFromForm = z.preprocess((val) => {
  if (typeof val === 'boolean') return val;
  if (typeof val === 'string') {
    const v = val.trim().toLowerCase();
    if (v === 'false' || v === '0' || v === '') return false;
    if (v === 'true' || v === '1') return true;
  }
  return Boolean(val);
}, z.boolean());

const createCutoffSchema = z.object({
  title: z.string().trim().min(2, 'PDF title is required').max(200),
  examYear: z.coerce.number().int().min(2015).max(2050),
  category: z.string().trim().min(2, 'Cutoff category is required').max(120),
  description: z.string().trim().max(1500).optional().default(''),
  sourceInfo: z.string().trim().max(300).optional().default(''),
  isPublished: booleanFromForm.optional().default(false)
});

const updateCutoffSchema = createCutoffSchema.partial();

function sanitizeCutoffForStudent(doc: ICutoffDocument | Record<string, unknown>) {
  const obj =
    typeof (doc as ICutoffDocument).toObject === 'function'
      ? (doc as ICutoffDocument).toObject()
      : { ...doc };
  const pdf = (obj as Record<string, unknown>).pdf as Record<string, unknown> | undefined;
  return {
    _id: obj._id,
    title: obj.title,
    examYear: obj.examYear,
    category: obj.category,
    description: obj.description,
    sourceInfo: obj.sourceInfo,
    isPublished: obj.isPublished,
    createdAt: obj.createdAt,
    updatedAt: obj.updatedAt,
    pdf: pdf
      ? {
          originalName: pdf.originalName,
          sizeBytes: pdf.sizeBytes,
          pageCount: pdf.pageCount
        }
      : undefined
  };
}

export async function listAdminCutoffs(_req: AuthenticatedRequest, res: Response): Promise<void> {
  const docs = await CutoffDocument.find().sort({ examYear: -1, createdAt: -1 }).lean();
  res.json({ success: true, data: docs.map((d) => sanitizeCutoffForStudent(d)) });
}

export async function createAdminCutoff(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.file) {
    throw new AppError('A valid PDF file is required.', 400, 'FILE_REQUIRED');
  }

  const parsed = createCutoffSchema.parse(req.body);
  const processed = await validateAndProcessPdf(
    req.file.buffer,
    req.file.originalname,
    req.file.mimetype
  );

  // Prevent duplicate upload for same year, category, and file hash
  const existingDuplicate = await CutoffDocument.findOne({
    examYear: parsed.examYear,
    category: parsed.category,
    'pdf.sha256': processed.sha256
  });
  if (existingDuplicate) {
    await deleteStoredPdf(processed.storagePath, processed.gridFsId);
    throw new AppError(
      `This exact PDF has already been uploaded for ${parsed.examYear} (${parsed.category}).`,
      409,
      'DUPLICATE_CUTOFF_PDF'
    );
  }

  try {
    const doc = await CutoffDocument.create({
      title: parsed.title,
      examYear: parsed.examYear,
      category: parsed.category,
      description: parsed.description,
      sourceInfo: parsed.sourceInfo,
      pdf: {
        originalName: processed.originalName,
        storedName: processed.storedName,
        storagePath: processed.storagePath,
        gridFsId: processed.gridFsId,
        mimeType: processed.mimeType,
        sizeBytes: processed.sizeBytes,
        sha256: processed.sha256,
        pageCount: processed.pageCount
      },
      isPublished: Boolean(parsed.isPublished),
      uploadedBy: req.user!.id
    });

    await AdminAuditLog.create({
      adminId: req.user!.id,
      action: 'CREATE_CUTOFF_PDF',
      targetType: 'cutoff_document',
      targetId: doc._id,
      details: { title: doc.title, examYear: doc.examYear, category: doc.category },
      ipAddress: req.ip
    });

    res.status(201).json({ success: true, data: sanitizeCutoffForStudent(doc) });
  } catch (err) {
    await deleteStoredPdf(processed.storagePath, processed.gridFsId);
    throw err;
  }
}

export async function updateAdminCutoff(req: AuthenticatedRequest, res: Response): Promise<void> {
  const doc = await CutoffDocument.findById(req.params.id);
  if (!doc) {
    throw new AppError('Cutoff document not found.', 404, 'NOT_FOUND');
  }

  const parsed = updateCutoffSchema.parse(req.body);
  if (parsed.title !== undefined) doc.title = parsed.title;
  if (parsed.examYear !== undefined) doc.examYear = parsed.examYear;
  if (parsed.category !== undefined) doc.category = parsed.category;
  if (parsed.description !== undefined) doc.description = parsed.description;
  if (parsed.sourceInfo !== undefined) doc.sourceInfo = parsed.sourceInfo;
  if (parsed.isPublished !== undefined) doc.isPublished = parsed.isPublished;
  doc.updatedBy = req.user!.id as unknown as typeof doc.updatedBy;
  await doc.save();

  res.json({ success: true, data: sanitizeCutoffForStudent(doc) });
}

export async function replaceAdminCutoffPdf(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.file) {
    throw new AppError('A valid PDF file is required.', 400, 'FILE_REQUIRED');
  }
  const doc = await CutoffDocument.findById(req.params.id);
  if (!doc) {
    throw new AppError('Cutoff document not found.', 404, 'NOT_FOUND');
  }

  const processed = await validateAndProcessPdf(
    req.file.buffer,
    req.file.originalname,
    req.file.mimetype
  );
  const oldPath = doc.pdf?.storagePath;
  const oldGridFsId = doc.pdf?.gridFsId;

  doc.pdf = {
    originalName: processed.originalName,
    storedName: processed.storedName,
    storagePath: processed.storagePath,
    gridFsId: processed.gridFsId,
    mimeType: processed.mimeType,
    sizeBytes: processed.sizeBytes,
    sha256: processed.sha256,
    pageCount: processed.pageCount
  };
  doc.updatedBy = req.user!.id as unknown as typeof doc.updatedBy;
  await doc.save();

  if (oldPath || oldGridFsId) {
    await deleteStoredPdf(oldPath, oldGridFsId);
  }

  res.json({ success: true, data: sanitizeCutoffForStudent(doc) });
}

export async function publishAdminCutoff(req: AuthenticatedRequest, res: Response): Promise<void> {
  const doc = await CutoffDocument.findById(req.params.id);
  if (!doc) {
    throw new AppError('Cutoff document not found.', 404, 'NOT_FOUND');
  }

  doc.isPublished =
    req.body?.isPublished !== undefined ? Boolean(req.body.isPublished) : !doc.isPublished;
  doc.updatedBy = req.user!.id as unknown as typeof doc.updatedBy;
  await doc.save();

  res.json({ success: true, data: sanitizeCutoffForStudent(doc) });
}

export async function deleteAdminCutoff(req: AuthenticatedRequest, res: Response): Promise<void> {
  const doc = await CutoffDocument.findById(req.params.id);
  if (!doc) {
    throw new AppError('Cutoff document not found.', 404, 'NOT_FOUND');
  }

  const oldPath = doc.pdf?.storagePath;
  const oldGridFsId = doc.pdf?.gridFsId;
  await CutoffDocument.findByIdAndDelete(doc._id);
  if (oldPath || oldGridFsId) {
    await deleteStoredPdf(oldPath, oldGridFsId);
  }

  await AdminAuditLog.create({
    adminId: req.user!.id,
    action: 'DELETE_CUTOFF_PDF',
    targetType: 'cutoff_document',
    targetId: doc._id,
    details: { title: doc.title, examYear: doc.examYear },
    ipAddress: req.ip
  });

  res.json({ success: true, message: 'Cutoff document deleted.' });
}

export async function streamAdminCutoffPdf(req: AuthenticatedRequest, res: Response): Promise<void> {
  const doc = await CutoffDocument.findById(req.params.id).lean();
  if (!doc || !doc.pdf) {
    throw new AppError('Cutoff PDF not found.', 404, 'PDF_NOT_FOUND');
  }

  const safeFilename = encodeURIComponent(doc.pdf.originalName || 'ssc-gd-cutoff.pdf');
  const streamed = await streamStoredFile(doc.pdf, res, {
    'Content-Type': 'application/pdf',
    'Content-Disposition': `inline; filename*=UTF-8''${safeFilename}`,
    'Cache-Control': 'no-store, private'
  });

  if (!streamed) {
    throw new AppError('Cutoff PDF not found.', 404, 'PDF_NOT_FOUND');
  }
}

export async function listPublishedCutoffs(_req: AuthenticatedRequest, res: Response): Promise<void> {
  const docs = await CutoffDocument.find({ isPublished: true })
    .sort({ examYear: -1, createdAt: -1 })
    .lean();
  res.json({ success: true, data: docs.map((d) => sanitizeCutoffForStudent(d)) });
}

export async function streamStudentCutoffPdf(req: AuthenticatedRequest, res: Response): Promise<void> {
  const doc = await CutoffDocument.findOne({
    _id: req.params.id,
    isPublished: true
  }).lean();

  if (!doc || !doc.pdf) {
    throw new AppError('Cutoff PDF not found.', 404, 'PDF_NOT_FOUND');
  }

  const safeFilename = encodeURIComponent(doc.pdf.originalName || 'ssc-gd-cutoff.pdf');
  const disposition = req.query.download === '1' ? 'attachment' : 'inline';
  const streamed = await streamStoredFile(doc.pdf, res, {
    'Content-Type': 'application/pdf',
    'Content-Disposition': `${disposition}; filename*=UTF-8''${safeFilename}`,
    'Cache-Control': 'no-store, no-cache, must-revalidate, private',
    'X-Content-Type-Options': 'nosniff'
  });

  if (!streamed) {
    throw new AppError('Cutoff PDF not found.', 404, 'PDF_NOT_FOUND');
  }
}
