import mongoose, { Schema, Document, Types } from 'mongoose';

export type AnswerOption = 'A' | 'B' | 'C' | 'D';
export type QuestionType = 'mcq' | 'image_mcq';
export type ExtractionStatus = 'verified' | 'needs_review' | 'flagged' | 'ocr_required';

export interface IQuestion extends Document {
  testId: Types.ObjectId;
  questionCode: string;
  questionNumber: number;
  section: string;
  questionText: string;
  questionImage?: {
    originalName: string;
    storedName: string;
    storagePath: string;
    gridFsId?: string;
    mimeType: string;
  };
  options: {
    A: string;
    B: string;
    C: string;
    D: string;
  };
  correctAnswer?: AnswerOption | null;
  acceptedAnswers: AnswerOption[];
  isBonus: boolean;
  isExcluded: boolean;
  explanation?: string;
  marks: number;
  negativeMarks: number;
  unattemptedMarks: number;
  language: 'en' | 'hi' | 'bilingual';
  questionType: QuestionType;
  displayOrder: number;
  extraction: {
    confidence: number;
    answerConfidence: number;
    status: ExtractionStatus;
    flags: string[];
    sourcePage: number;
    sourceCrop?: {
      page: number;
      x: number;
      y: number;
      width: number;
      height: number;
      confidence: number;
    };
  };
  createdAt: Date;
  updatedAt: Date;
}

const questionSchema = new Schema<IQuestion>(
  {
    testId: { type: Schema.Types.ObjectId, ref: 'Test', required: true, index: true },
    questionCode: { type: String, required: true, unique: true },
    questionNumber: { type: Number, required: true, min: 1 },
    section: { type: String, required: true, trim: true, default: 'General', index: true },
    questionText: { type: String, required: true, trim: true },
    questionImage: {
      originalName: String,
      storedName: String,
      storagePath: String,
      gridFsId: String,
      mimeType: String
    },
    options: {
      A: { type: String, default: '', trim: true },
      B: { type: String, default: '', trim: true },
      C: { type: String, default: '', trim: true },
      D: { type: String, default: '', trim: true }
    },
    correctAnswer: {
      type: String,
      enum: ['A', 'B', 'C', 'D', null],
      default: null
    },
    acceptedAnswers: {
      type: [String],
      enum: ['A', 'B', 'C', 'D'],
      default: []
    },
    isBonus: { type: Boolean, default: false },
    isExcluded: { type: Boolean, default: false },
    explanation: { type: String, default: '', trim: true },
    marks: { type: Number, default: 2, min: 0 },
    negativeMarks: { type: Number, default: 0.5, min: 0 },
    unattemptedMarks: { type: Number, default: 0 },
    language: { type: String, enum: ['en', 'hi', 'bilingual'], default: 'en' },
    questionType: { type: String, enum: ['mcq', 'image_mcq'], default: 'mcq' },
    displayOrder: { type: Number, required: true, default: 1 },
    extraction: {
      confidence: { type: Number, default: 1, min: 0, max: 1 },
      answerConfidence: { type: Number, default: 0, min: 0, max: 1 },
      status: {
        type: String,
        enum: ['verified', 'needs_review', 'flagged', 'ocr_required'],
        default: 'verified'
      },
      flags: { type: [String], default: [] },
      sourcePage: { type: Number, default: 1 },
      sourceCrop: {
        page: { type: Number },
        x: { type: Number },
        y: { type: Number },
        width: { type: Number },
        height: { type: Number },
        confidence: { type: Number }
      }
    }
  },
  { timestamps: true }
);

questionSchema.index({ testId: 1, displayOrder: 1 });
questionSchema.index({ testId: 1, section: 1, questionNumber: 1 });

export const Question = mongoose.model<IQuestion>('Question', questionSchema);
