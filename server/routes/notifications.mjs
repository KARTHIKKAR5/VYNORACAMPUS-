import express from 'express';
import { requireAuth } from '../middleware/auth.mjs';
import { notificationService } from '../services/notification.service.mjs';
import {
  notificationIdParamsSchema,
  notificationListQuerySchema
} from '../validation/notification.schemas.mjs';

const router = express.Router();

// GET /api/v1/notifications
router.get('/', requireAuth, async (req, res) => {
  const query = notificationListQuerySchema.safeParse(req.query);
  if (!query.success) {
    return res.status(400).json({ error: 'Invalid pagination parameters.' });
  }

  try {
    const result = await notificationService.listForRecipient({
      recipientId: req.user._id,
      ...query.data
    });
    if (result.ok) return res.json(result.value);
    if (result.code === 'unauthorized') {
      return res.status(401).json({ error: 'Authentication required. Please sign in.' });
    }
    if (result.code === 'invalid_pagination') {
      return res.status(400).json({ error: 'Invalid pagination parameters.' });
    }
    return res.status(500).json({ error: 'Unable to fetch notifications.' });
  } catch {
    return res.status(500).json({ error: 'Unable to fetch notifications.' });
  }
});

// PATCH /api/v1/notifications/:id/read
router.patch('/:id/read', requireAuth, async (req, res) => {
  const params = notificationIdParamsSchema.safeParse(req.params);
  if (!params.success) {
    return res.status(400).json({ error: 'Unable to update notification.' });
  }

  try {
    const result = await notificationService.markRead({
      recipientId: req.user._id,
      notificationId: params.data.id
    });
    if (result.ok) return res.json({ notification: result.value });
    if (result.code === 'unauthorized') {
      return res.status(401).json({ error: 'Authentication required. Please sign in.' });
    }
    if (result.code === 'not_found') {
      return res.status(404).json({ error: 'Notification not found.' });
    }
    if (result.code === 'invalid_notification_id') {
      return res.status(400).json({ error: 'Unable to update notification.' });
    }
    return res.status(500).json({ error: 'Unable to update notification.' });
  } catch {
    return res.status(500).json({ error: 'Unable to update notification.' });
  }
});

// POST /api/v1/notifications/read-all
router.post('/read-all', requireAuth, async (req, res) => {
  try {
    const result = await notificationService.markAllRead({
      recipientId: req.user._id
    });
    if (!result.ok && result.code === 'unauthorized') {
      return res.status(401).json({ error: 'Authentication required. Please sign in.' });
    }
    if (!result.ok) {
      return res.status(500).json({ error: 'Unable to clear notifications.' });
    }
    return res.json({ success: true, message: 'All notifications marked as read.' });
  } catch {
    return res.status(500).json({ error: 'Unable to clear notifications.' });
  }
});

export default router;
