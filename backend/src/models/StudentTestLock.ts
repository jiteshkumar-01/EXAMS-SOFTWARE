import mongoose, { Schema, Document, Types } from 'mongoose';

export interface IStudentTestLock extends Document {
  studentId: Types.ObjectId;
  testId: Types.ObjectId;
  attemptId: Types.ObjectId;
  bestScore: number;
  maxScore: number;
  percentage: number;
  attemptsUsed: number;
  locked: boolean;
  lockReason: string;
  lockedAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const studentTestLockSchema = new Schema<IStudentTestLock>(
  {
    studentId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    testId: { type: Schema.Types.ObjectId, ref: 'Test', required: true, index: true },
    attemptId: { type: Schema.Types.ObjectId, ref: 'TestAttempt', required: true },
    bestScore: { type: Number, required: true },
    maxScore: { type: Number, required: true },
    percentage: { type: Number, required: true },
    attemptsUsed: { type: Number, required: true, min: 1, default: 1 },
    locked: { type: Boolean, default: true, index: true },
    lockReason: { type: String, required: true, default: 'SCORE_ABOVE_60' },
    lockedAt: { type: Date, required: true, default: Date.now }
  },
  { timestamps: true }
);

studentTestLockSchema.index({ studentId: 1, testId: 1 }, { unique: true });
studentTestLockSchema.index({ locked: 1, lockedAt: -1 });

export const StudentTestLock = mongoose.model<IStudentTestLock>(
  'StudentTestLock',
  studentTestLockSchema
);
