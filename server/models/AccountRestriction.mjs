import mongoose from 'mongoose';

const AccountRestrictionSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    administratorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    level: {
      type: String,
      enum: ['WARNING_1', 'WARNING_2', 'FINAL_WARNING', 'POSTING_RESTRICTED', 'MESSAGING_RESTRICTED', 'TEMPORARY_SUSPENSION', 'PERMANENT_DEACTIVATION'],
      required: true,
      index: true
    },
    reason: { type: String, required: true, trim: true },
    evidence: [{ type: String, trim: true }],
    expiresAt: { type: Date },
    status: { type: String, enum: ['ACTIVE', 'RESTORED', 'EXPIRED'], default: 'ACTIVE', index: true },
    restoredAt: { type: Date },
    restoredBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }
  },
  { timestamps: true }
);

export const AccountRestriction =
  mongoose.models.AccountRestriction ||
  mongoose.model('AccountRestriction', AccountRestrictionSchema);