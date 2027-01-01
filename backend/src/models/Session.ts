import mongoose, { Schema, Document, Types } from 'mongoose';

export interface ISession extends Document {
  sessionId: string;
  userId: Types.ObjectId;
  role: 'admin' | 'student';
  userAgent?: string;
  ipAddress?: string;
  expiresAt: Date;
  refreshTokenHash?: string;
  refreshExpiresAt?: Date;
  revokedAt?: Date;
  createdAt: Date;
}

const sessionSchema = new Schema<ISession>(
  {
    sessionId: { type: String, required: true, unique: true, index: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    role: { type: String, enum: ['admin', 'student'], required: true },
    userAgent: { type: String },
    ipAddress: { type: String },
    expiresAt: { type: Date, required: true },
    refreshTokenHash: { type: String, index: true },
    refreshExpiresAt: { type: Date },
    revokedAt: { type: Date }
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

sessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const Session = mongoose.model<ISession>('Session', sessionSchema);
