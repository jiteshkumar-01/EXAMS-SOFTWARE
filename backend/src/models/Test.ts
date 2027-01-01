import mongoose, { Schema, Document, Types } from 'mongoose';

export type TestStatus = 'draft' | 'scheduled' | 'published' | 'active' | 'completed' | 'archived';
export type ResultReleaseMode = 'immediate' | 'after_window' | 'manual';
export type RankingAttemptPolicy = 'best' | 'first' | 'latest';
export type DisplayNamePolicy = 'full_name' | 'masked' | 'student_code';

export interface ISectionConfig {
  name: string;
  durationMinutes?: number;
  questionCount: number;
  marksPerCorrect?: number;
  negativeMarksPerWrong?: number;
}

export interface ITest extends Document {
  testCode: string;
  title: string;
  subject: string;
  categoryId?: Types.ObjectId;
  description: string;
  instructions: string;
  customInstructions: string;
  durationMinutes: number;
  maxAttempts: number;
  status: TestStatus;
  availableFrom?: Date;
  availableUntil?: Date;
  pdf: {
    originalName: string;
    storedName: string;
    storagePath: string;
    gridFsId?: string;
    mimeType: string;
    sizeBytes: number;
    sha256: string;
    pageCount: number;
    metadata: {
      title?: string;
      author?: string;
      subject?: string;
      creator?: string;
      producer?: string;
    };
    ocrStatus: 'none' | 'pending' | 'completed' | 'failed';
    extractedTextSnippet?: string;
  };
  answerKeyPdf?: {
    originalName: string;
    storedName: string;
    storagePath: string;
    gridFsId?: string;
    sizeBytes: number;
    pageCount: number;
  };
  examConfig: {
    totalQuestions: number;
    totalMarks: number;
    marksPerCorrect: number;
    negativeMarksPerWrong: number;
    unattemptedMarks: number;
    qualifyingScore?: number | null;
    allowSectionNavigation: boolean;
    shuffleQuestions: boolean;
    shuffleOptions: boolean;
    revealAnswersAfterSubmit: boolean;
    resultReleaseMode: ResultReleaseMode;
    resultsReleased: boolean;
    rankingPolicy: RankingAttemptPolicy;
    leaderboardDisplayPolicy: DisplayNamePolicy;
    sections: ISectionConfig[];
  };
  extractionSummary: {
    totalPages: number;
    extractedQuestions: number;
    parsedOptionsCount: number;
    missingOptionsCount: number;
    missingAnswersCount: number;
    ocrRequiredCount: number;
    missingDiagramsCount: number;
    duplicateWarnings: string[];
    numberingWarnings: string[];
    missingQuestionNumbers?: number[];
    verifiedCount?: number;
    needsReviewCount?: number;
    flaggedCount?: number;
    excludedCount?: number;
    verifiedByAdmin: boolean;
    answerKeyVerified: boolean;
  };
  securityPolicy: {
    requireFullscreen: boolean;
    lockOnTabSwitch: boolean;
    lockOnFullscreenExit: boolean;
    lockOnBackNavigation: boolean;
    maxFocusWarnings: number;
  };
  createdBy: Types.ObjectId;
  updatedBy?: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const testSchema = new Schema<ITest>(
  {
    testCode: { type: String, required: true, unique: true, index: true },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    subject: { type: String, required: true, trim: true, maxlength: 100, index: true },
    categoryId: { type: Schema.Types.ObjectId, ref: 'TestCategory' },
    description: { type: String, default: '', trim: true, maxlength: 2000 },
    instructions: {
      type: String,
      default:
        'Select one option per question. Use Save & Next to record your answer, or Mark for Review to revisit later.',
      trim: true,
      maxlength: 4000
    },
    customInstructions: {
      type: String,
      default: '',
      trim: true,
      maxlength: 4000
    },
    durationMinutes: { type: Number, required: true, min: 1, max: 600 },
    maxAttempts: { type: Number, required: true, min: 1, max: 50, default: 1 },
    status: {
      type: String,
      enum: ['draft', 'scheduled', 'published', 'active', 'completed', 'archived'],
      default: 'draft',
      index: true
    },
    availableFrom: { type: Date },
    availableUntil: { type: Date },
    pdf: {
      originalName: { type: String, required: true },
      storedName: { type: String, required: true },
      storagePath: { type: String, required: true },
      gridFsId: { type: String },
      mimeType: { type: String, required: true },
      sizeBytes: { type: Number, required: true },
      sha256: { type: String, required: true },
      pageCount: { type: Number, required: true, min: 1 },
      metadata: {
        title: String,
        author: String,
        subject: String,
        creator: String,
        producer: String
      },
      ocrStatus: {
        type: String,
        enum: ['none', 'pending', 'completed', 'failed'],
        default: 'none'
      },
      extractedTextSnippet: String
    },
    answerKeyPdf: {
      originalName: String,
      storedName: String,
      storagePath: String,
      gridFsId: String,
      sizeBytes: Number,
      pageCount: Number
    },
    examConfig: {
      totalQuestions: { type: Number, default: 0 },
      totalMarks: { type: Number, default: 0 },
      marksPerCorrect: { type: Number, default: 2, min: 0 },
      negativeMarksPerWrong: { type: Number, default: 0.5, min: 0 },
      unattemptedMarks: { type: Number, default: 0 },
      qualifyingScore: { type: Number, default: null },
      allowSectionNavigation: { type: Boolean, default: true },
      shuffleQuestions: { type: Boolean, default: false },
      shuffleOptions: { type: Boolean, default: false },
      revealAnswersAfterSubmit: { type: Boolean, default: true },
      resultReleaseMode: {
        type: String,
        enum: ['immediate', 'after_window', 'manual'],
        default: 'immediate'
      },
      resultsReleased: { type: Boolean, default: true },
      rankingPolicy: {
        type: String,
        enum: ['best', 'first', 'latest'],
        default: 'best'
      },
      leaderboardDisplayPolicy: {
        type: String,
        enum: ['full_name', 'masked', 'student_code'],
        default: 'full_name'
      },
      sections: [
        {
          name: { type: String, required: true },
          durationMinutes: Number,
          questionCount: { type: Number, default: 0 },
          marksPerCorrect: Number,
          negativeMarksPerWrong: Number
        }
      ]
    },
    extractionSummary: {
      totalPages: { type: Number, default: 0 },
      extractedQuestions: { type: Number, default: 0 },
      parsedOptionsCount: { type: Number, default: 0 },
      missingOptionsCount: { type: Number, default: 0 },
      missingAnswersCount: { type: Number, default: 0 },
      ocrRequiredCount: { type: Number, default: 0 },
      missingDiagramsCount: { type: Number, default: 0 },
      duplicateWarnings: { type: [String], default: [] },
      numberingWarnings: { type: [String], default: [] },
      missingQuestionNumbers: { type: [Number], default: [] },
      verifiedCount: { type: Number, default: 0 },
      needsReviewCount: { type: Number, default: 0 },
      flaggedCount: { type: Number, default: 0 },
      excludedCount: { type: Number, default: 0 },
      verifiedByAdmin: { type: Boolean, default: false },
      answerKeyVerified: { type: Boolean, default: false }
    },
    securityPolicy: {
      requireFullscreen: { type: Boolean, default: true },
      lockOnTabSwitch: { type: Boolean, default: true },
      lockOnFullscreenExit: { type: Boolean, default: true },
      lockOnBackNavigation: { type: Boolean, default: true },
      maxFocusWarnings: { type: Number, default: 3, min: 1, max: 20 }
    },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User' }
  },
  { timestamps: true }
);

testSchema.index({ status: 1, availableFrom: 1, availableUntil: 1 });
testSchema.index({ title: 'text', subject: 'text', description: 'text' });

export const Test = mongoose.model<ITest>('Test', testSchema);
