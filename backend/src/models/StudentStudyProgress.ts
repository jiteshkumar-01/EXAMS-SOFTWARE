import mongoose, { Schema, Document, Types } from 'mongoose';

export interface ICompletedTaskEntry {
  taskId: Types.ObjectId;
  dayNumber: number;
  completedAt: Date;
}

export interface IStudentStudyProgress extends Document {
  studentId: Types.ObjectId;
  timetableId: Types.ObjectId;
  completedTasks: ICompletedTaskEntry[];
  completedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const studentStudyProgressSchema = new Schema<IStudentStudyProgress>(
  {
    studentId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    timetableId: { type: Schema.Types.ObjectId, ref: 'StudyTimetable', required: true, index: true },
    completedTasks: [
      {
        taskId: { type: Schema.Types.ObjectId, required: true },
        dayNumber: { type: Number, required: true, min: 1 },
        completedAt: { type: Date, default: Date.now }
      }
    ],
    completedAt: { type: Date }
  },
  { timestamps: true }
);

studentStudyProgressSchema.index({ studentId: 1, timetableId: 1 }, { unique: true });

export const StudentStudyProgress = mongoose.model<IStudentStudyProgress>(
  'StudentStudyProgress',
  studentStudyProgressSchema
);
