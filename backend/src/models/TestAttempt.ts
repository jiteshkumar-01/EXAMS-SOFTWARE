import mongoose, { Schema, Document, Types } from 'mongoose';
import { AnswerOption } from './Question.js';

export type AttemptStatus = 'in_progress' | 'locked' | 'completed' | 'cancelled' | 'terminated' | 'expired';

export interface IAttemptResponse {
  questionId: Types.ObjectId;
  selectedOption: AnswerOption | null;
  markedForReview: boolean;
  visited: boolean;
  timeSpentSeconds: number;
  updatedAt: Date;
}

export interface ISectionResult {
  section: string;
  total: number;
  attempted: number;
  correct: number;
  incorrect: number;
  unattempted: number;
  score: number;
  maxScore: number;
}

export interface IAttemptResult {
  totalQuestions: number;
  attempted: number;
  correct: number;
  incorrect: number;
  unattempted: number;
  positiveMarks: number;
  negativeMarksDeducted: number;
  totalScore: number;
  maxScore: number;
  accuracyPercent: number;
  passed?: boolean | null;
  hasAnswerKey: boolean;
  evaluatedAt: Date;
  sectionWise: ISectionResult[];
}

export interface ITestAttempt extends Document {
  attemptCode: string;
  testId: Types.ObjectId;
  studentId: Types.ObjectId;
  attemptNumber: number;
  status: AttemptStatus;
  startedAt: Date;
  lastResumedAt: Date;
  remainingSeconds: number;
  submittedAt?: Date;
  durationUsedSeconds: number;
  currentPage: number;
  currentQuestionIndex: number;
  fullscreenActive: boolean;
  lockReason?: string;
  lockedAt?: Date;
  violationCount: number;
  unlockedBy?: Types.ObjectId;
  unlockedAt?: Date;
  sessionId: string;
  responses: IAttemptResponse[];
  result?: IAttemptResult;
  evaluationHistory: IAttemptResult[];
  createdAt: Date;
  updatedAt: Date;
}

const resultSubSchema = {
  totalQuestions: Number,
  attempted: Number,
  correct: Number,
  incorrect: Number,
  unattempted: Number,
  positiveMarks: Number,
  negativeMarksDeducted: Number,
  totalScore: Number,
  maxScore: Number,
  accuracyPercent: Number,
  passed: { type: Boolean, default: null },
  hasAnswerKey: Boolean,
  evaluatedAt: Date,
  sectionWise: [
    {
      section: String,
      total: Number,
      attempted: Number,
      correct: Number,
      incorrect: Number,
      unattempted: Number,
      score: Number,
      maxScore: Number
    }
  ]
};

const testAttemptSchema = new Schema<ITestAttempt>(
  {
    attemptCode: { type: String, required: true, unique: true, index: true },
    testId: { type: Schema.Types.ObjectId, ref: 'Test', required: true, index: true },
    studentId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    attemptNumber: { type: Number, required: true, min: 1 },
    status: {
      type: String,
      enum: ['in_progress', 'locked', 'completed', 'cancelled', 'terminated', 'expired'],
      default: 'in_progress',
      index: true
    },
    startedAt: { type: Date, required: true, default: Date.now },
    lastResumedAt: { type: Date, required: true, default: Date.now },
    remainingSeconds: { type: Number, required: true, min: 0 },
    submittedAt: { type: Date },
    durationUsedSeconds: { type: Number, default: 0, min: 0 },
    currentPage: { type: Number, default: 1, min: 1 },
    currentQuestionIndex: { type: Number, default: 0, min: 0 },
    fullscreenActive: { type: Boolean, default: false },
    lockReason: { type: String },
    lockedAt: { type: Date },
    violationCount: { type: Number, default: 0, min: 0 },
    unlockedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    unlockedAt: { type: Date },
    sessionId: { type: String, required: true },
    responses: [
      {
        questionId: { type: Schema.Types.ObjectId, ref: 'Question', required: true },
        selectedOption: { type: String, enum: ['A', 'B', 'C', 'D', null], default: null },
        markedForReview: { type: Boolean, default: false },
        visited: { type: Boolean, default: true },
        timeSpentSeconds: { type: Number, default: 0 },
        updatedAt: { type: Date, default: Date.now }
      }
    ],
    result: resultSubSchema,
    evaluationHistory: { type: [resultSubSchema], default: [] }
  },
  { timestamps: true }
);

testAttemptSchema.index({ studentId: 1, testId: 1, attemptNumber: 1 }, { unique: true });
testAttemptSchema.index({ status: 1, updatedAt: -1 });
testAttemptSchema.index({ testId: 1, status: 1, 'result.totalScore': -1 });

export const TestAttempt = mongoose.model<ITestAttempt>('TestAttempt', testAttemptSchema);
