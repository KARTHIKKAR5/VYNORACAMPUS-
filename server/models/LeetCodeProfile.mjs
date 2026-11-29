import mongoose from 'mongoose';

const LeetCodeProfileSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true, index: true },
    username: { type: String, required: true, trim: true },
    profileUrl: { type: String, trim: true },
    totalSolved: { type: mongoose.Schema.Types.Mixed, default: null },
    easySolved: { type: mongoose.Schema.Types.Mixed, default: null },
    mediumSolved: { type: mongoose.Schema.Types.Mixed, default: null },
    hardSolved: { type: mongoose.Schema.Types.Mixed, default: null },
    ranking: { type: mongoose.Schema.Types.Mixed, default: null },
    reputation: { type: mongoose.Schema.Types.Mixed, default: null },
    currentStreak: { type: mongoose.Schema.Types.Mixed, default: null },
    longestStreak: { type: mongoose.Schema.Types.Mixed, default: null },
    recentActivity: [{ type: mongoose.Schema.Types.Mixed }],
    lastSyncedAt: { type: Date },
    syncStatus: { type: String, enum: ['SYNCED', 'UNAVAILABLE', 'INVALID', 'ERROR'], default: 'UNAVAILABLE' },
    syncError: { type: String, default: '' }
  },
  { timestamps: true }
);

export const LeetCodeProfile =
  mongoose.models.LeetCodeProfile ||
  mongoose.model('LeetCodeProfile', LeetCodeProfileSchema);
