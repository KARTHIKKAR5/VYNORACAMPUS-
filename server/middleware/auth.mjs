import { Session } from '../models/Session.mjs';
import { AccountRestriction } from '../models/AccountRestriction.mjs';

export async function authenticate(req, res, next) {
  try {
    const cookieHeader = req.headers.cookie || '';
    const cookieToken = cookieHeader.match(/(?:^|;\s*)vynora_session=([^;]+)/)?.[1];

    if (cookieToken) {
      const crypto = await import('node:crypto');
      const tokenHash = crypto.createHash('sha256').update(cookieToken).digest('hex');
      const session = await Session.findOne({
        tokenHash,
        expiresAt: { $gt: new Date() }
      }).populate('userId');
      if (session?.userId) {
        if (session.userId.isSuspended) {
          return res.status(403).json({ error: `Account suspended: ${session.userId.suspensionReason || 'Violation of campus community guidelines.'}` });
        }
        req.user = session.userId;
        return next();
      }
      req.user = null;
      return next();
    }

    req.user = null;
    return next();
  } catch {
    req.user = null;
    return next();
  }
}

export function requireAuth(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ error: 'Authentication required. Please sign in.' });
  }
  if (req.user.isSuspended) {
    return res.status(403).json({ error: 'Your account is suspended.' });
  }
  next();
}

export async function requirePostingAccess(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Authentication required.' });
  const restriction = await AccountRestriction.findOne({
    userId: req.user._id,
    level: 'POSTING_RESTRICTED',
    status: 'ACTIVE',
    $or: [{ expiresAt: { $exists: false } }, { expiresAt: { $gt: new Date() } }]
  });
  if (restriction) return res.status(403).json({ error: 'Posting is restricted on this account.', restriction: restriction.reason });
  next();
}

export async function requireMessagingAccess(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Authentication required.' });
  const restriction = await AccountRestriction.findOne({
    userId: req.user._id,
    level: 'MESSAGING_RESTRICTED',
    status: 'ACTIVE',
    $or: [{ expiresAt: { $exists: false } }, { expiresAt: { $gt: new Date() } }]
  });
  if (restriction) return res.status(403).json({ error: 'Messaging is restricted on this account.', restriction: restriction.reason });
  next();
}
