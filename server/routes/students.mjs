import express from 'express';
import { StudentProfile } from '../models/StudentProfile.mjs';
import { User } from '../models/User.mjs';
import { requireAuth } from '../middleware/auth.mjs';
import { Achievement } from '../models/Achievement.mjs';
import { Connection } from '../models/Connection.mjs';
import { UserBlock } from '../models/UserBlock.mjs';

const router = express.Router();

router.post('/onboarding', requireAuth, async (req, res) => {
  try {
    const { fullName, university, branch, academicYear, batch, section, semester, introduction } = req.body;
    if (!fullName?.trim()) return res.status(400).json({ error: 'Full name is required.' });

    await StudentProfile.findOneAndUpdate(
      { userId: req.user._id },
      {
        userId: req.user._id,
        fullName: fullName.trim(),
        university: university || 'SR University',
        branch: branch || '',
        academicYear: academicYear || '',
        batch: batch || '',
        section: section || '',
        semester: semester || '',
        introduction: introduction || ''
      },
      { upsert: true, new: true, runValidators: true }
    );

    await User.findByIdAndUpdate(req.user._id, {
      name: fullName.trim(),
      profileCompleted: true,
      'academicProfile.university': university || 'SR University',
      'academicProfile.department': branch || '',
      'academicProfile.year': academicYear || '',
      'academicProfile.batch': batch || '',
      'academicProfile.section': section || '',
      'academicProfile.semester': semester || ''
    });

    return res.json({ onboardingCompleted: true });
  } catch (error) {
    return res.status(400).json({ error: error.message || 'Unable to complete onboarding.' });
  }
});

router.get('/profile/me', requireAuth, async (req, res) => {
  const profile = await StudentProfile.findOne({ userId: req.user._id });
  const achievements = await Achievement.find({ userId: req.user._id }).sort({ date: -1 });
  return res.json({ profile, achievements });
});

router.get('/profile/:id', requireAuth, async (req, res) => {
  const target = await User.findById(req.params.id);
  if (!target || target.isSuspended) return res.status(404).json({ error: 'Profile not found.' });
  const profile = await StudentProfile.findOne({ userId: target._id });
  if (!profile) return res.status(404).json({ error: 'Profile not found.' });
  if (profile.visibility === 'SELF' && req.user._id.toString() !== target._id.toString()) {
    return res.status(403).json({ error: 'This profile is private.' });
  }
  if (profile.visibility === 'CONNECTIONS' && req.user._id.toString() !== target._id.toString()) {
    const connected = await Connection.findOne({
      status: 'ACCEPTED',
      $or: [
        { requesterId: req.user._id, recipientId: target._id },
        { requesterId: target._id, recipientId: req.user._id }
      ]
    });
    if (!connected) return res.status(403).json({ error: 'This profile is available only to connections.' });
  }
  const blocked = await UserBlock.findOne({
    $or: [
      { blockerId: req.user._id, blockedId: target._id },
      { blockerId: target._id, blockedId: req.user._id }
    ]
  });
  if (blocked) return res.status(403).json({ error: 'This profile is unavailable.' });

  const isOwner = req.user._id.toString() === target._id.toString();
  const publicProfile = profile.toObject();
  for (const [platform, value] of Object.entries(profile.socialVisibility || {})) {
    if (!isOwner && value === 'CONNECTIONS') {
      const connected = await Connection.findOne({
        status: 'ACCEPTED',
        $or: [
          { requesterId: req.user._id, recipientId: target._id },
          { requesterId: target._id, recipientId: req.user._id }
        ]
      });
      if (!connected) publicProfile.socialLinks[platform] = '';
    }
    if (!isOwner && value === 'SELF') publicProfile.socialLinks[platform] = '';
  }
  delete publicProfile.userId;
  const achievements = await Achievement.find({ userId: target._id, visibility: { $ne: 'SELF' } }).sort({ date: -1 });
  return res.json({ profile: publicProfile, achievements, student: target.toPublicProfile(false) });
});

router.patch('/profile/me', requireAuth, async (req, res) => {
  try {
    const allowed = [
      'fullName', 'profilePhotoUrl', 'coverPhotoUrl', 'university', 'branch', 'academicYear',
      'batch', 'section', 'semester', 'introduction', 'aboutMe', 'interests', 'personality',
      'technicalSkills', 'careerGoals', 'socialLinks', 'socialVisibility', 'visibility'
    ];
    const update = { userId: req.user._id };
    for (const key of allowed) {
      if (req.body[key] !== undefined) update[key] = req.body[key];
    }
    if (Array.isArray(update.interests)) update.interests = update.interests.map((item) => String(item).trim()).filter(Boolean);
    if (Array.isArray(update.personality)) update.personality = update.personality.map((item) => String(item).trim()).filter(Boolean);
    if (Array.isArray(update.technicalSkills)) {
      update.technicalSkills = update.technicalSkills
        .map((skill) => ({ name: String(skill.name || '').trim(), proficiency: ['Beginner', 'Intermediate', 'Advanced'].includes(skill.proficiency) ? skill.proficiency : 'Beginner' }))
        .filter((skill) => skill.name);
    }
    if (update.socialLinks) {
      for (const [platform, url] of Object.entries(update.socialLinks)) {
        const value = String(url || '').trim();
        if (value && !/^https?:\/\/[^\s]+$/i.test(value)) {
          return res.status(400).json({ error: `Invalid ${platform} URL.` });
        }
        update.socialLinks[platform] = value;
      }
    }
    const profile = await StudentProfile.findOneAndUpdate(
      { userId: req.user._id },
      update,
      { upsert: true, new: true, runValidators: true }
    );
    if (update.fullName) {
      req.user.name = String(update.fullName).trim();
      await req.user.save();
    }
    return res.json({ profile });
  } catch (error) {
    return res.status(400).json({ error: error.message || 'Unable to update profile.' });
  }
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