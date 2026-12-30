import mongoose, { Schema, Document, Types } from 'mongoose';

export type TaskPriority = 'low' | 'medium' | 'high';

export interface IStudyTask {
  _id: Types.ObjectId;
  subject: string;
  topic: string;
  description: string;
  estimatedMinutes: number;
  priority: TaskPriority;
  resourcePath?: string;
}

export interface IDailySchedule {
  dayNumber: number;
  date?: Date;
  title?: string;
  tasks: IStudyTask[];
}

export interface IStudyTimetable extends Document {
  title: string;
  examCategory: string;
  description: string;
  startDate: Date;
  endDate: Date;
  totalDays: number;
  pdfPath?: string;
  pdf?: {
    originalName: string;
    storedName: string;
    storagePath: string;
    gridFsId?: string;
    mimeType: string;
    sizeBytes: number;
    pageCount: number;
  };
  dailySchedules: IDailySchedule[];
  isPublished: boolean;
  createdBy: Types.ObjectId;
  updatedBy?: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const studyTaskSchema = new Schema<IStudyTask>(
  {
    subject: { type: String, required: true, trim: true, maxlength: 100 },
    topic: { type: String, required: true, trim: true, maxlength: 200 },
    description: { type: String, default: '', trim: true, maxlength: 1000 },
    estimatedMinutes: { type: Number, default: 30, min: 1, max: 720 },
    priority: { type: String, enum: ['low', 'medium', 'high'], default: 'medium' },
    resourcePath: { type: String, trim: true, maxlength: 500 }
  },
  { _id: true }
);

const dailyScheduleSchema = new Schema<IDailySchedule>(
  {
    dayNumber: { type: Number, required: true, min: 1 },
    date: { type: Date },
    title: { type: String, trim: true, maxlength: 150 },
    tasks: { type: [studyTaskSchema], default: [] }
  },
  { _id: false }
);

const studyTimetableSchema = new Schema<IStudyTimetable>(
  {
    title: { type: String, required: true, trim: true, maxlength: 200 },
    examCategory: { type: String, required: true, trim: true, maxlength: 120, index: true },
    description: { type: String, default: '', trim: true, maxlength: 2000 },
    startDate: { type: Date, required: true },
    endDate: { type: Date, required: true },
    totalDays: { type: Number, required: true, min: 1, max: 365 },
    pdfPath: { type: String },
    pdf: {
      originalName: String,
      storedName: String,
      storagePath: String,
      gridFsId: String,
      mimeType: String,
      sizeBytes: Number,
      pageCount: Number
    },
    dailySchedules: { type: [dailyScheduleSchema], default: [] },
    isPublished: { type: Boolean, default: false, index: true },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User' }
  },
  { timestamps: true }
);

studyTimetableSchema.index({ isPublished: 1, examCategory: 1, startDate: 1 });
studyTimetableSchema.index({ createdAt: -1 });

export const StudyTimetable = mongoose.model<IStudyTimetable>('StudyTimetable', studyTimetableSchema);
