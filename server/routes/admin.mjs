import express from 'express';
import { User } from '../models/User.mjs';
import { Club } from '../models/Club.mjs';
import { ClubMembership } from '../models/ClubMembership.mjs';
import { Event } from '../models/Event.mjs';
import { Announcement } from '../models/Announcement.mjs';
import { Report } from '../models/Report.mjs';
import { Order } from '../models/Order.mjs';
import { AuditLog } from '../models/AuditLog.mjs';
import { FeatureSetting } from '../models/FeatureSetting.mjs';
import { EmailVerification } from '../models/EmailVerification.mjs';
import crypto from 'node:crypto';
import { requireAuth } from '../middleware/auth.mjs';
import { requireRole } from '../middleware/rbac.mjs';
import { logAudit } from '../middleware/audit.mjs';
import { AccountRestriction } from '../models/AccountRestriction.mjs';
import { sendEmail, clubHeadInvitationTemplate } from '../email-service.mjs';

const router = express.Router();

// Require ADMIN for all routes in this file
router.use(requireAuth, requireRole('ADMIN'));

// GET /api/v1/admin/metrics - Real aggregated metrics
router.get('/metrics', async (req, res) => {
  try {
    const [
      totalUsers,
      totalStudents,
      totalClubHeads,
      totalClubs,
      pendingClubs,
      totalEvents,
      totalAnnouncements,
      pendingReports,
      totalOrders,
      recentAuditLogs
    ] = await Promise.all([
      User.countDocuments(),
      User.countDocuments({ role: 'STUDENT' }),
      User.countDocuments({ role: 'CLUB_HEAD' }),
      Club.countDocuments({ status: 'APPROVED' }),
      Club.countDocuments({ status: 'PENDING' }),
      Event.countDocuments({ status: 'PUBLISHED' }),
      Announcement.countDocuments({ status: 'PUBLISHED' }),
      Report.countDocuments({ status: 'PENDING' }),
      Order.countDocuments({ status: 'PAID' }),
      AuditLog.find().sort({ createdAt: -1 }).limit(10)
    ]);

    const revenueResult = await Order.aggregate([
      { $match: { status: 'PAID' } },
      { $group: { _id: null, total: { $sum: '$amount' } } }
    ]);
    const totalRevenue = revenueResult[0]?.total || 0;

    return res.json({
      metrics: {
        totalUsers,
        totalStudents,
        totalClubHeads,
        totalClubs,
        pendingClubs,
        totalEvents,
        totalAnnouncements,
        pendingReports,
        totalOrders,
        totalRevenue
      },
      recentActivity: recentAuditLogs
    });
  } catch {
    return res.status(500).json({ error: 'Unable to calculate platform metrics.' });
  }
});

// GET /api/v1/admin/users - User management
router.get('/users', async (req, res) => {
  try {
    const { role, isSuspended, q, limit = 50, page = 1 } = req.query;
    const filter = {};

    if (role && role !== 'All') filter.role = role;
    if (isSuspended !== undefined) filter.isSuspended = isSuspended === 'true';
    if (q) {
      filter.$or = [
        { name: new RegExp(q, 'i') },
        { email: new RegExp(q, 'i') },
        { 'academicProfile.department': new RegExp(q, 'i') }
      ];
    }

    const skip = (Number(page) - 1) * Number(limit);
    const users = await User.find(filter)
      .select('-passwordHash')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(Number(limit));

    const total = await User.countDocuments(filter);
    return res.json({ users, total, page: Number(page) });
  } catch {
    return res.status(500).json({ error: 'Unable to fetch users list.' });
  }
});

// PATCH /api/v1/admin/users/:id - Update user role or suspension
router.patch('/users/:id', async (req, res) => {
  try {
    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ error: 'User not found.' });

    // Super Admin protection
    const { role, isSuspended, suspensionReason } = req.body;

    if (role && ['STUDENT', 'CLUB_HEAD', 'ADMIN'].includes(role)) {
      user.role = role;
    }

    if (isSuspended !== undefined) {
      user.isSuspended = Boolean(isSuspended);
      user.suspensionReason = isSuspended ? (suspensionReason || 'Administrative suspension.') : undefined;
    }

    await user.save();

    await logAudit({
      actor: req.user,
      action: isSuspended ? 'USER_SUSPENDED' : 'USER_ROLE_UPDATED',
      targetType: 'USER',
      targetId: user._id,
      details: { role: user.role, isSuspended: user.isSuspended, suspensionReason: user.suspensionReason },
      req
    });

    return res.json({ user: user.toPublicProfile() });
  } catch (error) {
    return res.status(400).json({ error: error.message || 'Unable to update user.' });
  }
});

// GET /api/v1/admin/clubs - Club requests and review
router.get('/clubs', async (req, res) => {
  try {
    const { status } = req.query;
    const filter = status ? { status } : {};
    const clubs = await Club.find(filter)
      .populate('clubHeadId', 'name email avatarColor')
      .sort({ createdAt: -1 });

    return res.json({ clubs });
  } catch {
    return res.status(500).json({ error: 'Unable to fetch clubs.' });
  }
});

// PATCH /api/v1/admin/clubs/:id/approve - Approve club
router.patch('/clubs/:id/approve', async (req, res) => {
  try {
    const club = await Club.findById(req.params.id);
    if (!club) return res.status(404).json({ error: 'Club not found.' });

    club.status = 'APPROVED';
    await club.save();

    // Promote club head to CLUB_HEAD role if student
    if (club.clubHeadId) {
      await User.findByIdAndUpdate(club.clubHeadId, { role: 'CLUB_HEAD' });
    }

    await logAudit({
      actor: req.user,
      action: 'CLUB_APPROVED',
      targetType: 'CLUB',
      targetId: club._id,
      details: { name: club.name },
      req
    });

    return res.json({ club, message: `${club.name} has been approved.` });
  } catch {
    return res.status(400).json({ error: 'Unable to approve club.' });
  }
});

// PATCH /api/v1/admin/clubs/:id/reject - Reject club
router.patch('/clubs/:id/reject', async (req, res) => {
  try {
    const club = await Club.findById(req.params.id);
    if (!club) return res.status(404).json({ error: 'Club not found.' });

    club.status = 'REJECTED';
    await club.save();

    await logAudit({
      actor: req.user,
      action: 'CLUB_REJECTED',
      targetType: 'CLUB',
      targetId: club._id,
      details: { name: club.name, reason: req.body.reason },
      req
    });

    return res.json({ club, message: `${club.name} application has been rejected.` });
  } catch {
    return res.status(400).json({ error: 'Unable to reject club.' });
  }
});

router.patch('/clubs/:id/status', async (req, res) => {
  const club = await Club.findById(req.params.id);
  if (!club) return res.status(404).json({ error: 'Club not found.' });
  if (!['APPROVED', 'PENDING', 'REJECTED', 'SUSPENDED', 'ARCHIVED'].includes(req.body.status)) {
    return res.status(400).json({ error: 'Invalid club status.' });
  }
  club.status = req.body.status;
  await club.save();
  await logAudit({
    actor: req.user,
    action: 'CLUB_STATUS_UPDATED',
    targetType: 'CLUB',
    targetId: club._id,
    details: { status: club.status },
    req
  });
  return res.json({ club });
});

router.patch('/clubs/:id/club-head', async (req, res) => {
  const club = await Club.findById(req.params.id);
  if (!club) return res.status(404).json({ error: 'Club not found.' });
  const userId = req.body.userId || null;
  if (userId) {
    const head = await User.findOne({ _id: userId, role: 'CLUB_HEAD' });
    if (!head) return res.status(404).json({ error: 'Club Head account not found.' });
  }
  club.clubHeadId = userId;
  await club.save();
  await logAudit({
    actor: req.user,
    action: userId ? 'CLUB_HEAD_ASSIGNED' : 'CLUB_HEAD_REMOVED',
    targetType: 'CLUB',
    targetId: club._id,
    details: { userId },
    req
  });
  return res.json({ club });
});

// GET /api/v1/admin/reports - Moderation report queue
router.get('/reports', async (req, res) => {
  try {
    const { status } = req.query;
    const filter = status ? { status } : {};
    const reports = await Report.find(filter)
      .populate('reporterId', 'name email avatarColor')
      .sort({ createdAt: -1 });

    return res.json({ reports });
  } catch {
    return res.status(500).json({ error: 'Unable to fetch reports queue.' });
  }
});

// PATCH /api/v1/admin/reports/:id - Resolve or dismiss report
router.patch('/reports/:id', async (req, res) => {
  try {
    const report = await Report.findById(req.params.id);
    if (!report) return res.status(404).json({ error: 'Report not found.' });

    const { status, actionTaken } = req.body;
    if (status) report.status = status;
    if (actionTaken) report.actionTaken = actionTaken;
    report.reviewedBy = req.user._id;

    await report.save();

    await logAudit({
      actor: req.user,
      action: 'REPORT_REVIEWED',
      targetType: 'REPORT',
      targetId: report._id,
      details: { status: report.status, actionTaken: report.actionTaken },
      req
    });

    return res.json({ report, message: 'Report updated.' });
  } catch {
    return res.status(400).json({ error: 'Unable to update report.' });
  }
});

router.patch('/events/:id/status', async (req, res) => {
  const event = await Event.findById(req.params.id);
  if (!event) return res.status(404).json({ error: 'Event not found.' });
  if (!['PUBLISHED', 'CANCELLED', 'REMOVED'].includes(req.body.status)) {
    return res.status(400).json({ error: 'Invalid event status.' });
  }
  event.status = req.body.status;
  await event.save();
  await logAudit({
    actor: req.user,
    action: 'EVENT_STATUS_UPDATED',
    targetType: 'EVENT',
    targetId: event._id,
    details: { status: event.status, reason: req.body.reason },
    req
  });
  return res.json({ event });
});

// GET /api/v1/admin/audit-logs - Immutable audit history
router.get('/audit-logs', async (req, res) => {
  try {
    const { limit = 100, page = 1 } = req.query;
    const skip = (Number(page) - 1) * Number(limit);

    const logs = await AuditLog.find()
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(Number(limit));

    const total = await AuditLog.countDocuments();
    return res.json({ logs, total, page: Number(page) });
  } catch {
    return res.status(500).json({ error: 'Unable to fetch audit logs.' });
  }
});

// GET /api/v1/admin/settings
router.get('/settings', async (req, res) => {
  try {
    const settings = await FeatureSetting.find();
    return res.json({ settings });
  } catch {
    return res.status(500).json({ error: 'Unable to fetch settings.' });
  }
});

// PATCH /api/v1/admin/settings
router.post('/club-heads', async (req, res) => {
  try {
    const { fullName, email, clubId, status = 'PENDING_ACTIVATION' } = req.body;
    if (!fullName?.trim() || !email?.trim()) {
      return res.status(400).json({ error: 'Full name and official university email are required.' });
    }
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail.endsWith('@sru.edu.in')) {
      return res.status(400).json({ error: 'A verified SR University email is required.' });
    }
    if (!clubId) return res.status(400).json({ error: 'An assigned club is required.' });

    const club = await Club.findById(clubId);
    if (!club) return res.status(404).json({ error: 'Club not found.' });
    if (await User.findOne({ email: cleanEmail })) {
      return res.status(409).json({ error: 'A user account with this email already exists.' });
    }

    const user = await User.create({
      name: fullName.trim(),
      email: cleanEmail,
      role: 'CLUB_HEAD',
      isVerified: false,
      isSuspended: status === 'SUSPENDED',
      authProvider: 'local',
      passwordHash: undefined,
      profileCompleted: false
    });
    club.clubHeadId = user._id;
    await club.save();
    await ClubMembership.findOneAndUpdate(
      { clubId: club._id, userId: user._id },
      { clubId: club._id, userId: user._id, role: 'LEAD', status: 'ACTIVE' },
      { upsert: true, new: true }
    );

    const token = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    await EmailVerification.deleteMany({ userId: user._id, usedAt: { $exists: false } });
    await EmailVerification.create({
      userId: user._id,
      email: cleanEmail,
      tokenHash,
      expiresAt: new Date(Date.now() + 24 * 3600 * 1000)
    });
    const activationUrl = `${(process.env.CLIENT_URL || 'http://localhost:5173').replace(/\/$/, '')}/club-head/activate?token=${token}`;
    let deliveryStatus;
    try {
      deliveryStatus = await sendEmail({
        to: cleanEmail,
        ...clubHeadInvitationTemplate({ name: fullName.trim(), activationUrl })
      });
    } catch (error) {
      deliveryStatus = { provider: process.env.EMAIL_PROVIDER || 'console', status: 'FAILED', error: error.message };
    }

    await logAudit({
      actor: req.user,
      action: 'CLUB_HEAD_PROVISIONED',
      targetType: 'USER',
      targetId: user._id,
      details: { clubId: club._id, clubName: club.name, status },
      req
    });

    return res.status(201).json({
      clubHead: user.toPublicProfile(true),
      club,
      invitation: {
        expiresInMinutes: 1440,
        delivery: deliveryStatus
      },
      activationToken: process.env.NODE_ENV === 'development' ? token : undefined
    });
  } catch (error) {
    return res.status(400).json({ error: error.message || 'Unable to provision Club Head account.' });
  }
});

router.post('/club-heads/:id/resend-invitation', async (req, res) => {
  const user = await User.findById(req.params.id);
  if (!user || user.role !== 'CLUB_HEAD') return res.status(404).json({ error: 'Club Head not found.' });
  await EmailVerification.updateMany({ userId: user._id, usedAt: { $exists: false } }, { revokedAt: new Date() });
  const token = crypto.randomBytes(32).toString('hex');
  await EmailVerification.create({
    userId: user._id,
    email: user.email,
    tokenHash: crypto.createHash('sha256').update(token).digest('hex'),
    expiresAt: new Date(Date.now() + 24 * 3600 * 1000)
  });
  const activationUrl = `${(process.env.CLIENT_URL || 'http://localhost:5173').replace(/\/$/, '')}/club-head/activate?token=${token}`;
  let deliveryStatus;
  try {
    deliveryStatus = await sendEmail({
      to: user.email,
      ...clubHeadInvitationTemplate({ name: user.name, activationUrl })
    });
  } catch (error) {
    deliveryStatus = { provider: process.env.EMAIL_PROVIDER || 'console', status: 'FAILED', error: error.message };
  }
  await logAudit({
    actor: req.user,
    action: 'CLUB_HEAD_INVITATION_RESENT',
    targetType: 'USER',
    targetId: user._id,
    req
  });
  return res.json({
    success: true,
    delivery: deliveryStatus,
    activationToken: process.env.NODE_ENV === 'development' ? token : undefined
  });
});

router.post('/club-heads/:id/revoke-invitation', async (req, res) => {
  const user = await User.findById(req.params.id);
  if (!user || user.role !== 'CLUB_HEAD') return res.status(404).json({ error: 'Club Head not found.' });
  await EmailVerification.updateMany({ userId: user._id, usedAt: { $exists: false } }, { revokedAt: new Date() });
  await logAudit({
    actor: req.user,
    action: 'CLUB_HEAD_INVITATION_REVOKED',
    targetType: 'USER',
    targetId: user._id,
    req
  });
  return res.json({ success: true });
});

router.patch('/users/:id/restrict', async (req, res) => {
  const user = await User.findById(req.params.id);
  if (!user) return res.status(404).json({ error: 'User not found.' });
  const { level, reason, expiresAt, evidence = [] } = req.body;
  const allowedLevels = ['WARNING_1', 'WARNING_2', 'FINAL_WARNING', 'POSTING_RESTRICTED', 'MESSAGING_RESTRICTED', 'TEMPORARY_SUSPENSION', 'PERMANENT_DEACTIVATION'];
  if (!allowedLevels.includes(level) || !reason?.trim()) {
    return res.status(400).json({ error: 'Valid restriction level and reason are required.' });
  }
  const expiration = expiresAt ? new Date(expiresAt) : undefined;
  const restriction = await AccountRestriction.create({
    userId: user._id,
    administratorId: req.user._id,
    level,
    reason: reason.trim(),
    evidence: Array.isArray(evidence) ? evidence : [],
    expiresAt: expiration,
    status: 'ACTIVE'
  });
  if (level === 'TEMPORARY_SUSPENSION' || level === 'PERMANENT_DEACTIVATION') {
    user.isSuspended = true;
  }
  await user.save();
  await logAudit({
    actor: req.user,
    action: 'ACCOUNT_RESTRICTED',
    targetType: 'USER',
    targetId: user._id,
    details: { level, reason, expiresAt: expiration },
    req
  });
  return res.json({ restriction, user: user.toPublicProfile(true) });
});

router.patch('/users/:id/restore', async (req, res) => {
  const user = await User.findById(req.params.id);
  if (!user) return res.status(404).json({ error: 'User not found.' });
  user.isSuspended = false;
  await user.save();
  await AccountRestriction.updateMany(
    { userId: user._id, status: 'ACTIVE' },
    { status: 'RESTORED', restoredAt: new Date(), restoredBy: req.user._id }
  );
  await logAudit({
    actor: req.user,
    action: 'ACCOUNT_RESTORED',
    targetType: 'USER',
    targetId: user._id,
    req
  });
  return res.json({ user: user.toPublicProfile(true) });
});

router.patch('/settings', async (req, res) => {
  try {
    const { key, value, description } = req.body;
    if (!key) return res.status(400).json({ error: 'Setting key is required.' });

    const setting = await FeatureSetting.findOneAndUpdate(
      { key },
      { key, value, description },
      { upsert: true, new: true }
    );

    await logAudit({
      actor: req.user,
      action: 'PLATFORM_SETTING_UPDATED',
      targetType: 'SETTING',
      targetId: key,
      details: { value },
      req
    });

    return res.json({ setting });
  } catch {
    return res.status(400).json({ error: 'Unable to update setting.' });
  }
});

export default router;
