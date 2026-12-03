import mongoose from 'mongoose';

const AchievementSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    title: { type: String, required: true, trim: true },
    description: { type: String, default: '', trim: true },
    date: { type: Date },
    category: { type: String, required: true, trim: true },
    proofUrl: { type: String, default: '', trim: true },
    attachmentUrl: { type: String, default: '', trim: true },
    visibility: { type: String, enum: ['EVERYONE', 'CONNECTIONS', 'SELF'], default: 'EVERYONE' }
  },
  { timestamps: true }
);

AchievementSchema.index({ userId: 1, date: -1 });

export const Achievement =
  mongoose.models.Achievement ||
  mongoose.model('Achievement', AchievementSchema);
