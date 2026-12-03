import express from 'express';
import { requireAuth } from '../middleware/auth.mjs';
import { Achievement } from '../models/Achievement.mjs';
import { studentProfileService } from '../services/student-profile.service.mjs';
import {
  studentProfileIdParamsSchema,
  studentProfileOnboardingSchema,
  studentProfileUpdateSchema
} from '../schemas/student-profile.schemas.mjs';

const router = express.Router();

router.post('/onboarding', requireAuth, async (req, res) => {
  const parsed = studentProfileOnboardingSchema.safeParse(req.body);
  if (!parsed.success) {
    const hasNameIssue = parsed.error.issues.some((issue) => issue.path[0] === 'fullName');
    return res.status(400).json({
      error: hasNameIssue ? 'Full name is required.' : 'Invalid onboarding profile data.'
    });
  }

  const result = await studentProfileService.completeOnboarding({
    userId: req.user._id,
    data: parsed.data
  });
  if (result.ok) return res.json(result.value);
  if (result.code === 'unauthorized') {
    return res.status(401).json({ error: 'Authentication required. Please sign in.' });
  }
  if (result.code === 'invalid_input') {
    return res.status(400).json({ error: 'Invalid onboarding profile data.' });
  }
  return res.status(500).json({ error: 'Unable to complete onboarding.' });
});

router.get('/profile/me', requireAuth, async (req, res) => {
  const result = await studentProfileService.getOwnProfile({
    userId: req.user._id
  });
  if (result.ok) return res.json(result.value);
  if (result.code === 'unauthorized') {
    return res.status(401).json({ error: 'Authentication required. Please sign in.' });
  }
  return res.status(500).json({ error: 'Unable to fetch profile.' });
});

router.get('/profile/:id', requireAuth, async (req, res) => {
  const params = studentProfileIdParamsSchema.safeParse(req.params);
  if (!params.success) {
    return res.status(400).json({ error: 'Invalid profile id.' });
  }

  const result = await studentProfileService.getProfileById({
    actorId: req.user._id,
    targetId: params.data.id
  });
  if (result.ok) return res.json(result.value);
  if (result.code === 'unauthorized') {
    return res.status(401).json({ error: 'Authentication required. Please sign in.' });
  }
  if (result.code === 'not_found') {
    return res.status(404).json({ error: 'Profile not found.' });
  }
  if (result.code === 'private_profile') {
    return res.status(403).json({ error: 'This profile is private.' });
  }
  if (result.code === 'connections_only') {
    return res.status(403).json({ error: 'This profile is available only to connections.' });
  }
  if (result.code === 'unavailable') {
    return res.status(403).json({ error: 'This profile is unavailable.' });
  }
  return res.status(500).json({ error: 'Unable to fetch profile.' });
});

router.patch('/profile/me', requireAuth, async (req, res) => {
  const parsed = studentProfileUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    if (issue?.path[0] === 'socialLinks' && typeof issue.path[1] === 'string') {
      return res.status(400).json({ error: `Invalid ${issue.path[1]} URL.` });
    }
    return res.status(400).json({ error: 'Invalid profile data.' });
  }

  const result = await studentProfileService.updateOwnProfile({
    userId: req.user._id,
    data: parsed.data
  });
  if (result.ok) return res.json({ profile: result.value });
  if (result.code === 'unauthorized') {
    return res.status(401).json({ error: 'Authentication required. Please sign in.' });
  }
  if (result.code === 'not_found') {
    return res.status(404).json({ error: 'Profile not found.' });
  }
  if (result.code === 'invalid_input') {
    return res.status(400).json({ error: 'Invalid profile data.' });
  }
  return res.status(500).json({ error: 'Unable to update profile.' });
});

router.post('/achievements', requireAuth, async (req, res) => {
  const { title, description = '', date, category, proofUrl = '', attachmentUrl = '', visibility = 'EVERYONE' } = req.body;
  if (!title?.trim() || !category?.trim()) return res.status(400).json({ error: 'Achievement title and category are required.' });
  if (proofUrl && !/^https?:\/\/[^\s]+$/i.test(proofUrl)) return res.status(400).json({ error: 'Invalid proof URL.' });
  const achievement = await Achievement.create({
    userId: req.user._id,
    title: title.trim(),
    description: String(description).trim(),
    date: date ? new Date(date) : undefined,
    category: category.trim(),
    proofUrl,
    attachmentUrl,
    visibility: ['EVERYONE', 'CONNECTIONS', 'SELF'].includes(visibility) ? visibility : 'EVERYONE'
  });
  return res.status(201).json({ achievement });
});

router.patch('/achievements/:id', requireAuth, async (req, res) => {
  const achievement = await Achievement.findOne({ _id: req.params.id, userId: req.user._id });
  if (!achievement) return res.status(404).json({ error: 'Achievement not found.' });
  for (const key of ['title', 'description', 'category', 'proofUrl', 'attachmentUrl', 'visibility']) {
    if (req.body[key] !== undefined) achievement[key] = req.body[key];
  }
  if (req.body.date !== undefined) achievement.date = req.body.date ? new Date(req.body.date) : undefined;
  await achievement.save();
  return res.json({ achievement });
});

router.delete('/achievements/:id', requireAuth, async (req, res) => {
  const deleted = await Achievement.findOneAndDelete({ _id: req.params.id, userId: req.user._id });
  if (!deleted) return res.status(404).json({ error: 'Achievement not found.' });
  return res.json({ success: true });
});

export default router;