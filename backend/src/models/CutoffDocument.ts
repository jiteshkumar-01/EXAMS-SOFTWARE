import mongoose, { Schema, Document, Types } from 'mongoose';

export interface ICutoffDocument extends Document {
  title: string;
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
  isPublished: boolean;
  uploadedBy: Types.ObjectId;
  updatedBy?: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const cutoffDocumentSchema = new Schema<ICutoffDocument>(
  {
    title: { type: String, required: true, trim: true, maxlength: 200 },
    examYear: { type: Number, required: true, min: 2015, max: 2050, index: true },
    category: { type: String, required: true, trim: true, maxlength: 120, index: true },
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
    isPublished: { type: Boolean, default: false, index: true },
    uploadedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User' }
  },
  { timestamps: true }
);

cutoffDocumentSchema.index({ isPublished: 1, examYear: -1, createdAt: -1 });
cutoffDocumentSchema.index({ examYear: 1, category: 1, 'pdf.sha256': 1 });

export const CutoffDocument = mongoose.model<ICutoffDocument>('CutoffDocument', cutoffDocumentSchema);
