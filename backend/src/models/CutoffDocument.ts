import mongoose, { Schema, Document, Types } from 'mongoose';

export interface ICutoffRow {
  category: string;
  values: Record<string, string>;
}

export interface ICutoffTable {
  tableTitle: string;
  years: string[];
  rows: ICutoffRow[];
}

export interface ICutoffDocument extends Document {
  examName: string;
  title: string;
  cutoffType: string;
  yearRange: string;
  examYear: number;
  category: string;
  description: string;
  sourceInfo: string;
  pdf: {
    originalName: string;
    storedName: string;
    storagePath: string;
    gridFsId?: string;
    mimeType: string;
    sizeBytes: number;
    sha256: string;
    pageCount: number;
  };
  extractedTables: ICutoffTable[];
  extractionStatus: 'verified' | 'needs_review' | 'manual';
  verifiedByAdmin: boolean;
  isScannedOrSparse: boolean;
  isPublished: boolean;
  uploadedBy: Types.ObjectId;
  updatedBy?: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const cutoffRowSchema = new Schema<ICutoffRow>(
  {
    category: { type: String, required: true, trim: true },
    values: { type: Schema.Types.Mixed, default: {} }
  },
  { _id: false }
);

const cutoffTableSchema = new Schema<ICutoffTable>(
  {
    tableTitle: { type: String, default: 'All India Final Cutoff', trim: true },
    years: { type: [String], default: [] },
    rows: { type: [cutoffRowSchema], default: [] }
  },
  { _id: false }
);

const cutoffDocumentSchema = new Schema<ICutoffDocument>(
  {
    examName: { type: String, required: true, trim: true, maxlength: 120, default: 'SSC GD', index: true },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    cutoffType: { type: String, trim: true, maxlength: 120, default: 'All India Final Cutoff' },
    yearRange: { type: String, trim: true, maxlength: 50, default: '' },
    examYear: { type: Number, default: 2025, min: 2015, max: 2050, index: true },
    category: { type: String, trim: true, maxlength: 120, default: 'All India Final Cutoff', index: true },
    description: { type: String, default: '', trim: true, maxlength: 1500 },
    sourceInfo: { type: String, default: '', trim: true, maxlength: 300 },
    pdf: {
      originalName: { type: String, required: true },
      storedName: { type: String, required: true },
      storagePath: { type: String, required: true },
      gridFsId: { type: String },
      mimeType: { type: String, required: true },
      sizeBytes: { type: Number, required: true },
      sha256: { type: String, required: true },
      pageCount: { type: Number, required: true, min: 1 }
    },
    extractedTables: { type: [cutoffTableSchema], default: [] },
    extractionStatus: {
      type: String,
      enum: ['verified', 'needs_review', 'manual'],
      default: 'needs_review'
    },
    verifiedByAdmin: { type: Boolean, default: false },
    isScannedOrSparse: { type: Boolean, default: false },
    isPublished: { type: Boolean, default: false, index: true },
    uploadedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User' }
  },
  { timestamps: true }
);

cutoffDocumentSchema.index({ isPublished: 1, examName: 1, createdAt: -1 });
cutoffDocumentSchema.index({ examName: 1, 'pdf.sha256': 1 });

export const CutoffDocument = mongoose.model<ICutoffDocument>('CutoffDocument', cutoffDocumentSchema);
