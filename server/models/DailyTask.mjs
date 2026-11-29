import mongoose from 'mongoose';

const DailyTaskSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    title: { type: String, required: true, trim: true },
    description: { type: String, default: '', trim: true },
    category: {
      type: String,
      enum: ['DSA', 'LeetCode', 'GATE', 'College academics', 'Projects', 'Internships', 'Placements', 'Personal development', 'Other'],
      default: 'Other',
      index: true
    },
    priority: { type: String, enum: ['Low', 'Medium', 'High'], default: 'Medium', index: true },
    deadline: { type: Date, index: true },
    completed: { type: Boolean, default: false, index: true },
    completedAt: { type: Date }
  },
  { timestamps: true }
);

DailyTaskSchema.index({ userId: 1, deadline: 1, completed: 1 });

export const DailyTask =
  mongoose.models.DailyTask ||
  mongoose.model('DailyTask', DailyTaskSchema);
