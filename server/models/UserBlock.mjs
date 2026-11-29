import mongoose from 'mongoose';

const UserBlockSchema = new mongoose.Schema(
  {
    blockerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    blockedId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    reason: { type: String, trim: true, default: '' }
  },
  { timestamps: true }
);

UserBlockSchema.index({ blockerId: 1, blockedId: 1 }, { unique: true });

export const UserBlock =
  mongoose.models.UserBlock || mongoose.model('UserBlock', UserBlockSchema);