import mongoose from 'mongoose';

const EmailVerificationSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    email: { type: String, required: true, lowercase: true, trim: true, index: true },
    purpose: { type: String, enum: ['UNIVERSITY_EMAIL', 'PERSONAL_EMAIL'], default: 'UNIVERSITY_EMAIL', index: true },
    tokenHash: { type: String, required: true, unique: true, index: true },
    expiresAt: { type: Date, required: true },
    usedAt: { type: Date },
    revokedAt: { type: Date }
  },
  { timestamps: true }
);

EmailVerificationSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const EmailVerification =
  mongoose.models.EmailVerification ||
  mongoose.model('EmailVerification', EmailVerificationSchema);