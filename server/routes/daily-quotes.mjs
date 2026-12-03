import express from 'express';
import { DailyQuote } from '../models/DailyQuote.mjs';
import { requireAuth } from '../middleware/auth.mjs';

const router = express.Router();

router.get('/today', requireAuth, async (req, res) => {
  const quotes = await DailyQuote.find({ active: true }).sort({ chapter: 1, verse: 1 });
  if (!quotes.length) return res.json({ quote: null });
  const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  let hash = 2166136261;
  for (const char of date) {
    hash ^= char.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }
  const index = Math.abs(hash) % quotes.length;
  return res.json({ quote: quotes[index], platformDate: date });
});

export default router;
