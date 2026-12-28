import mongoose, { Schema, Document } from 'mongoose';

export type UserRole = 'admin' | 'student';

export interface IUser extends Document {
  name: string;
  email: string;
  passwordHash: string;
  role: UserRole;
  isActive: boolean;
  studentCode?: string;
  targetExam?: string;
  lastLoginAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const userSchema = new Schema<IUser>(
  {
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 100 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true },
    role: { type: String, enum: ['admin', 'student'], default: 'student', index: true },
    isActive: { type: Boolean, default: true, index: true },
    studentCode: { type: String, sparse: true, unique: true },
    targetExam: { type: String, trim: true, maxlength: 100, default: '' },
    lastLoginAt: { type: Date }
  },
  { timestamps: true }
);

userSchema.index({ role: 1, isActive: 1, createdAt: -1 });

export const User = mongoose.model<IUser>('User', userSchema);
