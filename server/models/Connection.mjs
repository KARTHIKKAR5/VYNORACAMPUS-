import mongoose from 'mongoose';

const ConnectionSchema = new mongoose.Schema(
  {
    requesterId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    recipientId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    status: {
      type: String,
      enum: ['PENDING', 'ACCEPTED', 'REJECTED', 'REMOVED'],
      default: 'PENDING',
      index: true
    },
    requestedAt: { type: Date, default: Date.now },
    respondedAt: { type: Date }
  },
  { timestamps: true }
);

ConnectionSchema.index({ requesterId: 1, recipientId: 1 }, { unique: true });

export const Connection =
  mongoose.models.Connection || mongoose.model('Connection', ConnectionSchema);