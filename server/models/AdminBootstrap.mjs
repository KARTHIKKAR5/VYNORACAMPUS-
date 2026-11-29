import mongoose from 'mongoose';

const AdminBootstrapSchema = new mongoose.Schema(
  {
    email: { type: String, required: true, lowercase: true, trim: true, unique: true, index: true },
    completedAt: { type: Date },
    completedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }
  },
  { timestamps: true }
);

export const AdminBootstrap =
  mongoose.models.AdminBootstrap ||
  mongoose.model('AdminBootstrap', AdminBootstrapSchema);