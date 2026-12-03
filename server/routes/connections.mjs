import express from 'express';
import { Connection } from '../models/Connection.mjs';
import { UserBlock } from '../models/UserBlock.mjs';
import { User } from '../models/User.mjs';
import { Notification } from '../models/Notification.mjs';
import { requireAuth } from '../middleware/auth.mjs';

const router = express.Router();

async function isBlocked(a, b) {
  return Boolean(await UserBlock.findOne({
    $or: [
      { blockerId: a, blockedId: b },
      { blockerId: b, blockedId: a }
    ]
  }));
}

router.get('/', requireAuth, async (req, res) => {
  const sent = await Connection.find({ requesterId: req.user._id })
    .populate('recipientId', 'name avatarColor avatarInitials academicProfile skills interests');
  const received = await Connection.find({ recipientId: req.user._id })
    .populate('requesterId', 'name avatarColor avatarInitials academicProfile skills interests');
  return res.json({ sent, received });
});

router.get('/suggestions', requireAuth, async (req, res) => {
  const accepted = await Connection.find({
    status: 'ACCEPTED',
    $or: [{ requesterId: req.user._id }, { recipientId: req.user._id }]
  });
  const connectedIds = accepted.flatMap((c) => [c.requesterId, c.recipientId].map(String));
  connectedIds.push(req.user._id.toString());

  const blocks = await UserBlock.find({
    $or: [{ blockerId: req.user._id }, { blockedId: req.user._id }]
  });
  const blockedIds = blocks.map((b) =>
    b.blockerId.toString() === req.user._id.toString() ? b.blockedId.toString() : b.blockerId.toString()
  );

  const candidates = await User.find({
    _id: { $nin: [...connectedIds, ...blockedIds] },
    isSuspended: false
  }).limit(100);

  const ownInterests = new Set([...(req.user.interests || []), ...(req.user.skills || [])].map((v) => v.toLowerCase()));
  const weighted = candidates.map((candidate) => {
    const values = [...(candidate.interests || []), ...(candidate.skills || [])].map((v) => v.toLowerCase());
    const matches = values.filter((value) => ownInterests.has(value)).length;
    const sameBranch = candidate.academicProfile?.department === req.user.academicProfile?.department ? 2 : 0;
    const sameYear = candidate.academicProfile?.year === req.user.academicProfile?.year ? 1 : 0;
    return { user: candidate.toPublicProfile(), score: matches * 3 + sameBranch + sameYear };
  }).sort((a, b) => b.score - a.score);

  return res.json({ suggestions: weighted });
});

router.post('/request', requireAuth, async (req, res) => {
  const { recipientId } = req.body;
  if (!recipientId) return res.status(400).json({ error: 'Recipient is required.' });
  if (recipientId.toString() === req.user._id.toString()) {
    return res.status(400).json({ error: 'You cannot connect with yourself.' });
  }

  const recipient = await User.findById(recipientId);
  if (!recipient || recipient.isSuspended) return res.status(404).json({ error: 'Student not found.' });
  if (await isBlocked(req.user._id, recipientId)) {
    return res.status(403).json({ error: 'Connection requests are blocked.' });
  }

  const reverse = await Connection.findOne({
    requesterId: recipientId,
    recipientId: req.user._id
  });
  if (reverse?.status === 'PENDING') {
    reverse.status = 'ACCEPTED';
    reverse.respondedAt = new Date();
    await reverse.save();
    return res.json({ connection: reverse, autoAccepted: true });
  }

  const existing = await Connection.findOne({
    requesterId: req.user._id,
    recipientId
  });
  if (existing) {
    if (existing.status === 'PENDING' || existing.status === 'ACCEPTED') {
      return res.status(409).json({ error: 'Connection already exists or is pending.' });
    }
  }

  const connection = await Connection.findOneAndUpdate(
    { requesterId: req.user._id, recipientId },
    { status: 'PENDING', requestedAt: new Date(), respondedAt: undefined },
    { upsert: true, new: true }
  );
  await Notification.create({
    recipientId,
    title: 'New connection request',
    detail: `${req.user.name} wants to connect`,
    kind: 'connection',
    isRead: false
  });
  return res.status(201).json({ connection });
});

router.post('/:id/respond', requireAuth, async (req, res) => {
  const connection = await Connection.findById(req.params.id);
  if (!connection) return res.status(404).json({ error: 'Connection request not found.' });
  if (connection.recipientId.toString() !== req.user._id.toString()) {
    return res.status(403).json({ error: 'Only the recipient can respond.' });
  }
  if (connection.status !== 'PENDING') {
    return res.status(409).json({ error: 'Connection request is no longer pending.' });
  }
  if (!['ACCEPT', 'REJECT'].includes(req.body.action)) {
    return res.status(400).json({ error: 'Action must be ACCEPT or REJECT.' });
  }
  connection.status = req.body.action === 'ACCEPT' ? 'ACCEPTED' : 'REJECTED';
  connection.respondedAt = new Date();
  await connection.save();
  if (connection.status === 'ACCEPTED') {
    await Notification.create({
      recipientId: connection.requesterId,
      title: 'Connection accepted',
      detail: `${req.user.name} accepted your connection request`,
      kind: 'connection',
      isRead: false
    });
  }
  return res.json({ connection });
});

router.post('/:id/remove', requireAuth, async (req, res) => {
  const connection = await Connection.findById(req.params.id);
  if (!connection) return res.status(404).json({ error: 'Connection not found.' });
  if (![connection.requesterId.toString(), connection.recipientId.toString()].includes(req.user._id.toString())) {
    return res.status(403).json({ error: 'Not authorized to remove this connection.' });
  }
  connection.status = 'REMOVED';
  connection.respondedAt = new Date();
  await connection.save();
  return res.json({ success: true });
});

router.post('/:id/block', requireAuth, async (req, res) => {
  const blockedId = req.params.id;
  if (blockedId === req.user._id.toString()) return res.status(400).json({ error: 'You cannot block yourself.' });
  await UserBlock.findOneAndUpdate(
    { blockerId: req.user._id, blockedId },
    { blockerId: req.user._id, blockedId, reason: req.body.reason || '' },
    { upsert: true, new: true }
  );
  await Connection.updateMany(
    {
      $or: [
        { requesterId: req.user._id, recipientId: blockedId },
        { requesterId: blockedId, recipientId: req.user._id }
      ],
      status: { $in: ['PENDING', 'ACCEPTED'] }
    },
    { status: 'REMOVED', respondedAt: new Date() }
  );
  return res.json({ success: true });
});

router.post('/:id/unblock', requireAuth, async (req, res) => {
  await UserBlock.deleteOne({ blockerId: req.user._id, blockedId: req.params.id });
  return res.json({ success: true });
});

export default router;
