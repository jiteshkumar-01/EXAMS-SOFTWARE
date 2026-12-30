import { Response } from 'express';
import { z } from 'zod';
import { AuthenticatedRequest } from '../middleware/auth.js';
import { CutoffDocument, ICutoffDocument } from '../models/CutoffDocument.js';
import { AdminAuditLog } from '../models/AdminAuditLog.js';
import { AppError } from '../utils/errors.js';
import { deleteStoredPdf, streamStoredFile, validateAndProcessPdf } from '../services/pdfService.js';
import { extractCutoffTablesFromPdfBuffer } from '../services/cutoffExtractionService.js';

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
  examName: z.string().trim().min(2, 'Examination name is required').max(120).default('SSC GD'),
  title: z.string().trim().min(2, 'Title is required').max(200),
  cutoffType: z.string().trim().min(2).max(120).optional(),
  category: z.string().trim().max(120).optional(),
  examYear: z.coerce.number().int().min(2015).max(2050).optional(),
  yearRange: z.string().trim().max(50).optional(),
  description: z.string().trim().max(1500).optional().default(''),
  sourceInfo: z.string().trim().max(300).optional().default(''),
  isPublished: booleanFromForm.optional().default(false)
});

const updateCutoffSchema = createCutoffSchema.partial();

const cutoffTableSchema = z.object({
  tableTitle: z.string().trim().min(1).max(150).default('All India Final Cutoff'),
  years: z.array(z.string().trim().min(1).max(20)).min(1),
  rows: z.array(
    z.object({
      category: z.string().trim().min(1).max(120),
      values: z.record(z.string())
    })
  )
});

const updateCutoffTablesSchema = z.object({
  extractedTables: z.array(cutoffTableSchema),
  yearRange: z.string().trim().max(50).optional(),
  verify: z.boolean().optional().default(true),
  isPublished: z.boolean().optional()
});

function computeYearRange(tables: Array<{ years: string[] }>): string {
  const allYears = Array.from(new Set(tables.flatMap((t) => t.years))).sort(
    (a, b) => Number(a) - Number(b)
  );
  if (allYears.length >= 2) return `${allYears[0]} - ${allYears[allYears.length - 1]}`;
  if (allYears.length === 1) return allYears[0];
  return '';
}

function sanitizeCutoff(doc: ICutoffDocument | Record<string, unknown>) {
  const obj =
    typeof (doc as ICutoffDocument).toObject === 'function'
      ? (doc as ICutoffDocument).toObject()
      : { ...doc };
  const pdf = (obj as Record<string, unknown>).pdf as Record<string, unknown> | undefined;
  return {
    _id: obj._id,
    examName: obj.examName || 'SSC GD',
    title: obj.title,
    cutoffType: obj.cutoffType || obj.category || 'All India Final Cutoff',
    yearRange: obj.yearRange || (obj.examYear ? String(obj.examYear) : ''),
    examYear: obj.examYear,
    category: obj.category || obj.cutoffType || 'All India Final Cutoff',
    description: obj.description || '',
    sourceInfo: obj.sourceInfo || '',
    extractedTables: obj.extractedTables || [],
    extractionStatus: obj.extractionStatus || 'needs_review',
    verifiedByAdmin: Boolean(obj.verifiedByAdmin),
    isScannedOrSparse: Boolean(obj.isScannedOrSparse),
    isPublished: Boolean(obj.isPublished),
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
  const docs = await CutoffDocument.find().sort({ createdAt: -1 }).lean();
  res.json({ success: true, data: docs.map((d) => sanitizeCutoff(d)) });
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

  const resolvedType = parsed.cutoffType || parsed.category || 'All India Final Cutoff';

  // Prevent duplicate upload for same exam & file hash
  const existingDuplicate = await CutoffDocument.findOne({
    examName: parsed.examName,
    'pdf.sha256': processed.sha256
  });
  if (existingDuplicate) {
    await deleteStoredPdf(processed.storagePath, processed.gridFsId);
    throw new AppError(
      `This exact PDF has already been uploaded for ${parsed.examName}.`,
      409,
      'DUPLICATE_CUTOFF_PDF'
    );
  }

  const extraction = await extractCutoffTablesFromPdfBuffer(req.file.buffer);
  const resolvedYearRange = parsed.yearRange || extraction.yearRange;
  const yearsNumeric = extraction.tables
    .flatMap((t) => t.years)
    .map((y) => Number(y))
    .filter((n) => Number.isFinite(n));
  const latestYear =
    parsed.examYear || (yearsNumeric.length > 0 ? Math.max(...yearsNumeric) : 2025);

  try {
    const doc = await CutoffDocument.create({
      examName: parsed.examName,
      title: parsed.title,
      cutoffType: resolvedType,
      category: resolvedType,
      yearRange: resolvedYearRange,
      examYear: latestYear,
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
      extractedTables: extraction.tables,
      extractionStatus: extraction.extractionStatus,
      verifiedByAdmin: false,
      isScannedOrSparse: extraction.isScannedOrSparse,
      isPublished: Boolean(parsed.isPublished),
      uploadedBy: req.user!.id
    });

    await AdminAuditLog.create({
      adminId: req.user!.id,
      action: 'CREATE_CUTOFF_PDF',
      targetType: 'cutoff_document',
      targetId: doc._id,
      details: {
        examName: doc.examName,
        title: doc.title,
        cutoffType: doc.cutoffType,
        tablesExtracted: extraction.tables.length
      },
      ipAddress: req.ip
    });

    res.status(201).json({ success: true, data: sanitizeCutoff(doc) });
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
  if (parsed.examName !== undefined) doc.examName = parsed.examName;
  if (parsed.title !== undefined) doc.title = parsed.title;
  if (parsed.cutoffType !== undefined) {
    doc.cutoffType = parsed.cutoffType;
    doc.category = parsed.cutoffType;
  } else if (parsed.category !== undefined) {
    doc.category = parsed.category;
    doc.cutoffType = parsed.category;
  }
  if (parsed.yearRange !== undefined) doc.yearRange = parsed.yearRange;
  if (parsed.examYear !== undefined) doc.examYear = parsed.examYear;
  if (parsed.description !== undefined) doc.description = parsed.description;
  if (parsed.sourceInfo !== undefined) doc.sourceInfo = parsed.sourceInfo;
  if (parsed.isPublished !== undefined) doc.isPublished = parsed.isPublished;
  doc.updatedBy = req.user!.id as unknown as typeof doc.updatedBy;
  await doc.save();

  res.json({ success: true, data: sanitizeCutoff(doc) });
}

export async function updateAdminCutoffTables(req: AuthenticatedRequest, res: Response): Promise<void> {
  const doc = await CutoffDocument.findById(req.params.id);
  if (!doc) {
    throw new AppError('Cutoff document not found.', 404, 'NOT_FOUND');
  }

  const parsed = updateCutoffTablesSchema.parse(req.body);
  doc.extractedTables = parsed.extractedTables;
  doc.yearRange = parsed.yearRange || computeYearRange(parsed.extractedTables);
  if (parsed.verify) {
    doc.verifiedByAdmin = true;
    doc.extractionStatus = 'verified';
  }
  if (parsed.isPublished !== undefined) {
    doc.isPublished = parsed.isPublished;
  }
  doc.updatedBy = req.user!.id as unknown as typeof doc.updatedBy;
  await doc.save();

  res.json({ success: true, data: sanitizeCutoff(doc) });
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
  const extraction = await extractCutoffTablesFromPdfBuffer(req.file.buffer);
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
  doc.extractedTables = extraction.tables;
  doc.yearRange = extraction.yearRange || doc.yearRange;
  doc.extractionStatus = extraction.extractionStatus;
  doc.verifiedByAdmin = false;
  doc.isScannedOrSparse = extraction.isScannedOrSparse;
  doc.updatedBy = req.user!.id as unknown as typeof doc.updatedBy;
  await doc.save();

  if (oldPath || oldGridFsId) {
    await deleteStoredPdf(oldPath, oldGridFsId);
  }

  res.json({ success: true, data: sanitizeCutoff(doc) });
}

export async function publishAdminCutoff(req: AuthenticatedRequest, res: Response): Promise<void> {
  const doc = await CutoffDocument.findById(req.params.id);
  if (!doc) {
    throw new AppError('Cutoff document not found.', 404, 'NOT_FOUND');
  }

  doc.isPublished =
    req.body?.isPublished !== undefined ? Boolean(req.body.isPublished) : !doc.isPublished;
  if (doc.isPublished) {
    doc.verifiedByAdmin = true;
    if (doc.extractedTables.length > 0) doc.extractionStatus = 'verified';
  }
  doc.updatedBy = req.user!.id as unknown as typeof doc.updatedBy;
  await doc.save();

  res.json({ success: true, data: sanitizeCutoff(doc) });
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
    details: { examName: doc.examName, title: doc.title },
    ipAddress: req.ip
  });

  res.json({ success: true, message: 'Cutoff document deleted.' });
}

export async function streamAdminCutoffPdf(req: AuthenticatedRequest, res: Response): Promise<void> {
  const doc = await CutoffDocument.findById(req.params.id).lean();
  if (!doc || !doc.pdf) {
    throw new AppError('Cutoff PDF not found.', 404, 'PDF_NOT_FOUND');
  }

  const safeFilename = encodeURIComponent(doc.pdf.originalName || 'exam-cutoff.pdf');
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
    .sort({ examName: 1, createdAt: -1 })
    .lean();
  res.json({ success: true, data: docs.map((d) => sanitizeCutoff(d)) });
}

export async function getPublishedCutoffById(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  const doc = await CutoffDocument.findOne({
    _id: req.params.id,
    isPublished: true
  }).lean();
  if (!doc) {
    throw new AppError('Cutoff entry not found or not published.', 404, 'NOT_FOUND');
  }
  res.json({ success: true, data: sanitizeCutoff(doc) });
}

export async function streamStudentCutoffPdf(req: AuthenticatedRequest, res: Response): Promise<void> {
  const doc = await CutoffDocument.findOne({
    _id: req.params.id,
    isPublished: true
  }).lean();

  if (!doc || !doc.pdf) {
    throw new AppError('Cutoff PDF not found.', 404, 'PDF_NOT_FOUND');
  }

  const safeFilename = encodeURIComponent(doc.pdf.originalName || 'exam-cutoff.pdf');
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
