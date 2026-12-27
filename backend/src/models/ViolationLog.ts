import mongoose, { Schema, Document, Types } from 'mongoose';

export type ViolationType =
  | 'TAB_SWITCH'
  | 'FULLSCREEN_EXIT'
  | 'WINDOW_BLUR'
  | 'BACK_NAVIGATION'
  | 'CONTEXT_MENU'
  | 'COPY_ATTEMPT'
  | 'OTHER';

export interface IViolationLog extends Document {
  studentId: Types.ObjectId;
  testId: Types.ObjectId;
  attemptId: Types.ObjectId;
  sessionId: string;
  type: ViolationType;
  severity: 'warning' | 'critical';
  actionTaken: 'logged' | 'warned' | 'locked';
  details: string;
  metadata?: Record<string, unknown>;
  occurredAt: Date;
}

const violationLogSchema = new Schema<IViolationLog>(
  {
    studentId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    testId: { type: Schema.Types.ObjectId, ref: 'Test', required: true, index: true },
    attemptId: { type: Schema.Types.ObjectId, ref: 'TestAttempt', required: true, index: true },
    sessionId: { type: String, required: true },
    type: {
      type: String,
      enum: ['TAB_SWITCH', 'FULLSCREEN_EXIT', 'WINDOW_BLUR', 'BACK_NAVIGATION', 'CONTEXT_MENU', 'COPY_ATTEMPT', 'OTHER'],
      required: true,
      index: true
    },
    severity: { type: String, enum: ['warning', 'critical'], default: 'warning' },
    actionTaken: { type: String, enum: ['logged', 'warned', 'locked'], default: 'logged' },
    details: { type: String, default: '' },
    metadata: { type: Schema.Types.Mixed },
    occurredAt: { type: Date, default: Date.now, index: true }
  },
  { timestamps: true }
);

export const ViolationLog = mongoose.model<IViolationLog>('ViolationLog', violationLogSchema);
