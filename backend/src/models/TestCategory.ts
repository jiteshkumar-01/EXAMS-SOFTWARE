import mongoose, { Schema, Document } from 'mongoose';

export interface ITestCategory extends Document {
  name: string;
  slug: string;
  description?: string;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const testCategorySchema = new Schema<ITestCategory>(
  {
    name: { type: String, required: true, unique: true, trim: true, maxlength: 80 },
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
    description: { type: String, trim: true, maxlength: 300 },
    isActive: { type: Boolean, default: true }
  },
  { timestamps: true }
);

export const TestCategory = mongoose.model<ITestCategory>('TestCategory', testCategorySchema);
