import express from 'express';
import { LeetCodeProfile } from '../models/LeetCodeProfile.mjs';
import { requireAuth } from '../middleware/auth.mjs';

const router = express.Router();

function extractUsername(input) {
  const value = String(input || '').trim();
  if (!value) return '';
  try {
    const url = new URL(value);
    if (!url.hostname.includes('leetcode.com')) return '';
    return url.pathname.split('/').filter(Boolean).pop() || '';
  } catch {
    return value.replace(/^@/, '').replace(/[^a-zA-Z0-9_-]/g, '');
  }
}

async function fetchPublicLeetCode(username) {
  const response = await fetch('https://leetcode.com/graphql', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'user-agent': 'VYNORA-Campus/1.0' },
    body: JSON.stringify({
      query: 'query getUserProfile($username: String!) { matchedUser(username: $username) { username profile { ranking reputation } submitStats { acSubmissionNum { difficulty count } } } }',
      variables: { username }
    }),
    signal: AbortSignal.timeout(10000)
  });
  if (!response.ok) throw new Error(`LeetCode returned HTTP ${response.status}`);
  const payload = await response.json();
  const matched = payload?.data?.matchedUser;
  if (!matched) return null;
  const counts = Object.fromEntries((matched.submitStats?.acSubmissionNum || []).map((item) => [item.difficulty, item.count]));
  return {
    username: matched.username,
    totalSolved: counts.All ?? null,
    easySolved: counts.Easy ?? null,
    mediumSolved: counts.Medium ?? null,
    hardSolved: counts.Hard ?? null,
    ranking: matched.profile?.ranking ?? null,
    reputation: matched.profile?.reputation ?? null,
    currentStreak: null,
    longestStreak: null,
    recentActivity: [],
    syncStatus: 'SYNCED'
  };
}

router.get('/me', requireAuth, async (req, res) => {
  const profile = await LeetCodeProfile.findOne({ userId: req.user._id });
  return res.json({ profile: profile || null });
});

router.post('/connect', requireAuth, async (req, res) => {
  const username = extractUsername(req.body.username || req.body.profileUrl);
  if (!username) return res.status(400).json({ error: 'Enter a valid public LeetCode username or profile URL.' });
  let profile = await LeetCodeProfile.findOne({ userId: req.user._id });
  if (profile?.lastSyncedAt && Date.now() - profile.lastSyncedAt.getTime() < 5 * 60 * 1000) {
    return res.status(429).json({ error: 'Please wait before refreshing LeetCode data again.' });
  }
  try {
    const data = await fetchPublicLeetCode(username);
    if (!data) {
      await LeetCodeProfile.findOneAndUpdate(
        { userId: req.user._id },
        { username, syncStatus: 'INVALID', syncError: 'Profile not found or unavailable.', lastSyncedAt: new Date() },
        { upsert: true, new: true }
      );
      return res.status(404).json({ error: 'LeetCode profile was not found or is unavailable.' });
    }
    profile = await LeetCodeProfile.findOneAndUpdate(
      { userId: req.user._id },
      {
        userId: req.user._id,
        username,
        profileUrl: `https://leetcode.com/u/${encodeURIComponent(username)}/`,
        ...data,
        lastSyncedAt: new Date(),
        syncStatus: 'SYNCED',
        syncError: ''
      },
      { upsert: true, new: true, runValidators: true }
    );
    return res.json({ profile });
  } catch (error) {
    await LeetCodeProfile.findOneAndUpdate(
      { userId: req.user._id },
      { username, syncStatus: 'ERROR', syncError: error.message, lastSyncedAt: new Date() },
      { upsert: true, new: true }
    );
    return res.status(502).json({ error: 'LeetCode data could not be retrieved. Please try again later.' });
  }
});

router.delete('/me', requireAuth, async (req, res) => {
  await LeetCodeProfile.deleteOne({ userId: req.user._id });
  return res.json({ success: true });
});

export default router;
