import express from 'express';
import { Club } from '../models/Club.mjs';
import { ClubMembership } from '../models/ClubMembership.mjs';
import { Announcement } from '../models/Announcement.mjs';
import { Event } from '../models/Event.mjs';
import { EventRegistration } from '../models/EventRegistration.mjs';
import { Notification } from '../models/Notification.mjs';
import { requireAuth } from '../middleware/auth.mjs';
import { requireRole } from '../middleware/rbac.mjs';
import { logAudit } from '../middleware/audit.mjs';

const router = express.Router();
router.use(requireAuth, requireRole('CLUB_HEAD'));

async function assignedClub(req, res) {
  const club = await Club.findOne({ clubHeadId: req.user._id });
  if (!club) {
    res.status(404).json({ error: 'No club is assigned to this account.' });
    return null;
  }
  return club;
}

router.get('/dashboard', async (req, res) => {
  const club = await assignedClub(req, res);
  if (!club) return;
  const [members, announcements, events] = await Promise.all([
    ClubMembership.find({ clubId: club._id }).populate('userId', 'name email avatarColor academicProfile'),
    Announcement.find({ clubId: club._id }).sort({ createdAt: -1 }).limit(20),
    Event.find({ clubId: club._id }).sort({ startTime: -1 }).limit(20)
  ]);
  return res.json({ club, members, announcements, events });
});

router.patch('/club', async (req, res) => {
  const club = await assignedClub(req, res);
  if (!club) return;
  const { name, description, category, logo, banner, facultyCoordinator } = req.body;
  if (name !== undefined) club.name = String(name).trim();
  if (description !== undefined) club.description = String(description).trim();
  if (category !== undefined) club.category = String(category).trim();
  if (logo !== undefined) club.logo = String(logo).trim();
  if (banner !== undefined) club.banner = String(banner).trim();
  if (facultyCoordinator !== undefined) club.facultyCoordinator = String(facultyCoordinator).trim();
  await club.save();
  await logAudit({ actor: req.user, action: 'CLUB_PROFILE_UPDATED', targetType: 'CLUB', targetId: club._id, details: { name: club.name }, req });
  return res.json({ club });
});

router.patch('/members/:membershipId/status', async (req, res) => {
  const club = await assignedClub(req, res);
  if (!club) return;
  const membership = await ClubMembership.findOne({ _id: req.params.membershipId, clubId: club._id });
  if (!membership) return res.status(404).json({ error: 'Club member not found.' });
  if (!['ACTIVE', 'LEFT', 'PENDING'].includes(req.body.status)) {
    return res.status(400).json({ error: 'Invalid membership status.' });
  }
  membership.status = req.body.status;
  await membership.save();
  const activeCount = await ClubMembership.countDocuments({ clubId: club._id, status: 'ACTIVE' });
  club.membersCount = activeCount;
  await club.save();
  await logAudit({ actor: req.user, action: 'CLUB_MEMBER_STATUS_UPDATED', targetType: 'CLUB', targetId: club._id, details: { membershipId: membership._id, status: membership.status }, req });
  return res.json({ membership });
});

router.post('/announcements', async (req, res) => {
  const club = await assignedClub(req, res);
  if (!club) return;
  const { title, body, category = 'GENERAL', priority = 'NORMAL', expiresAt } = req.body;
  if (!title?.trim() || !body?.trim()) return res.status(400).json({ error: 'Title and body are required.' });
  const announcement = await Announcement.create({
    title: title.trim(),
    body: body.trim(),
    authorId: req.user._id,
    authorName: req.user.name,
    clubId: club._id,
    clubName: club.name,
    category,
    priority,
    isOfficial: false,
    status: 'PUBLISHED',
    expiresAt: expiresAt ? new Date(expiresAt) : undefined
  });
  const members = await ClubMembership.find({ clubId: club._id, status: 'ACTIVE' }).select('userId');
  await Notification.insertMany(members.map((member) => ({
    recipientId: member.userId,
    title: announcement.title,
    detail: `Club Update · ${club.name}`,
    kind: 'club',
    clubId: club._id,
    link: '#clubs'
  })));
  await logAudit({ actor: req.user, action: 'CLUB_ANNOUNCEMENT_PUBLISHED', targetType: 'ANNOUNCEMENT', targetId: announcement._id, details: { clubId: club._id }, req });
  return res.status(201).json({ announcement });
});

router.patch('/announcements/:id', async (req, res) => {
  const club = await assignedClub(req, res);
  if (!club) return;
  const announcement = await Announcement.findOne({ _id: req.params.id, clubId: club._id });
  if (!announcement) return res.status(404).json({ error: 'Announcement not found for this club.' });
  for (const key of ['title', 'body', 'category', 'priority']) {
    if (req.body[key] !== undefined) announcement[key] = String(req.body[key]).trim();
  }
  if (req.body.expiresAt !== undefined) announcement.expiresAt = req.body.expiresAt ? new Date(req.body.expiresAt) : undefined;
  await announcement.save();
  await logAudit({ actor: req.user, action: 'CLUB_ANNOUNCEMENT_UPDATED', targetType: 'ANNOUNCEMENT', targetId: announcement._id, details: { clubId: club._id }, req });
  return res.json({ announcement });
});

router.delete('/announcements/:id', async (req, res) => {
  const club = await assignedClub(req, res);
  if (!club) return;
  const announcement = await Announcement.findOne({ _id: req.params.id, clubId: club._id });
  if (!announcement) return res.status(404).json({ error: 'Announcement not found for this club.' });
  await Announcement.deleteOne({ _id: announcement._id });
  await logAudit({ actor: req.user, action: 'CLUB_ANNOUNCEMENT_DELETED', targetType: 'ANNOUNCEMENT', targetId: announcement._id, details: { clubId: club._id }, req });
  return res.json({ success: true });
});

router.post('/events', async (req, res) => {
  const club = await assignedClub(req, res);
  if (!club) return;
  const { title, description, venue, startTime, endTime, deadline, maxCapacity, category } = req.body;
  if (!title?.trim() || !description?.trim() || !venue?.trim() || !startTime) {
    return res.status(400).json({ error: 'Title, description, venue, and start time are required.' });
  }
  const event = await Event.create({
    title: title.trim(),
    description: description.trim(),
    venue: venue.trim(),
    startTime: new Date(startTime),
    endTime: endTime ? new Date(endTime) : undefined,
    deadline: deadline ? new Date(deadline) : undefined,
    maxCapacity: Number(maxCapacity) || 100,
    registeredCount: 0,
    category: category || 'Workshop',
    clubId: club._id,
    clubName: club.name,
    organizerId: req.user._id,
    status: 'PUBLISHED'
  });
  await logAudit({ actor: req.user, action: 'CLUB_EVENT_CREATED', targetType: 'EVENT', targetId: event._id, details: { clubId: club._id }, req });
  return res.status(201).json({ event });
});

router.patch('/events/:id', async (req, res) => {
  const club = await assignedClub(req, res);
  if (!club) return;
  const event = await Event.findOne({ _id: req.params.id, clubId: club._id });
  if (!event) return res.status(404).json({ error: 'Event not found for this club.' });
  for (const key of ['title', 'description', 'venue', 'category']) {
    if (req.body[key] !== undefined) event[key] = String(req.body[key]).trim();
  }
  if (req.body.startTime !== undefined) event.startTime = new Date(req.body.startTime);
  if (req.body.endTime !== undefined) event.endTime = req.body.endTime ? new Date(req.body.endTime) : undefined;
  if (req.body.deadline !== undefined) event.deadline = req.body.deadline ? new Date(req.body.deadline) : undefined;
  if (req.body.maxCapacity !== undefined) event.maxCapacity = Number(req.body.maxCapacity);
  await event.save();
  await logAudit({ actor: req.user, action: 'CLUB_EVENT_UPDATED', targetType: 'EVENT', targetId: event._id, details: { clubId: club._id }, req });
  return res.json({ event });
});

router.post('/events/:id/cancel', async (req, res) => {
  const club = await assignedClub(req, res);
  if (!club) return;
  const event = await Event.findOne({ _id: req.params.id, clubId: club._id });
  if (!event) return res.status(404).json({ error: 'Event not found for this club.' });
  event.status = 'CANCELLED';
  await event.save();
  const registrations = await EventRegistration.find({ eventId: event._id, status: 'CONFIRMED' }).select('userId');
  await Notification.insertMany(registrations.map((registration) => ({
    recipientId: registration.userId,
    title: `Event cancelled: ${event.title}`,
    detail: `${club.name} cancelled this event.`,
    kind: 'event',
    link: '#events'
  })));
  await logAudit({ actor: req.user, action: 'CLUB_EVENT_CANCELLED', targetType: 'EVENT', targetId: event._id, details: { clubId: club._id }, req });
  return res.json({ event });
});

router.get('/events/:id/registrations', async (req, res) => {
  const club = await assignedClub(req, res);
  if (!club) return;
  const event = await Event.findOne({ _id: req.params.id, clubId: club._id });
  if (!event) return res.status(404).json({ error: 'Event not found for this club.' });
  const registrations = await EventRegistration.find({ eventId: event._id }).populate('userId', 'name email academicProfile');
  return res.json({ registrations });
});

router.delete('/events/:id/registrations/:registrationId', async (req, res) => {
  const club = await assignedClub(req, res);
  if (!club) return;
  const event = await Event.findOne({ _id: req.params.id, clubId: club._id });
  if (!event) return res.status(404).json({ error: 'Event not found for this club.' });
  const registration = await EventRegistration.findOne({ _id: req.params.registrationId, eventId: event._id });
  if (!registration) return res.status(404).json({ error: 'Registration not found.' });
  registration.status = 'CANCELLED';
  await registration.save();
  event.registeredCount = Math.max(0, event.registeredCount - 1);
  await event.save();
  await Notification.create({
    recipientId: registration.userId,
    title: `Registration cancelled: ${event.title}`,
    detail: `${club.name} cancelled your event registration.`,
    kind: 'event',
    link: '#events'
  });
  await logAudit({ actor: req.user, action: 'EVENT_REGISTRATION_CANCELLED_BY_CLUB', targetType: 'EVENT', targetId: event._id, details: { registrationId: registration._id }, req });
  return res.json({ success: true, registeredCount: event.registeredCount });
});

export default router;
