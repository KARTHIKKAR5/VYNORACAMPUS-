import mongoose from 'mongoose';

const DailyQuoteSchema = new mongoose.Schema(
  {
    chapter: { type: Number, required: true, min: 1, max: 18 },
    verse: { type: String, required: true, trim: true },
    translation: { type: String, required: true, trim: true },
    reflection: { type: String, required: true, trim: true },
    themes: [{ type: String, trim: true }],
    sourceName: { type: String, default: 'Bhagavad Gita', trim: true },
    active: { type: Boolean, default: true, index: true }
  },
  { timestamps: true }
);

DailyQuoteSchema.index({ chapter: 1, verse: 1 }, { unique: true });

export const DailyQuote =
  mongoose.models.DailyQuote ||
  mongoose.model('DailyQuote', DailyQuoteSchema);
