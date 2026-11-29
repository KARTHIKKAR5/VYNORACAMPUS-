import express from 'express';
import { createHash, randomBytes } from 'node:crypto';
import { OAuth2Client } from 'google-auth-library';
import { User } from '../models/User.mjs';
import { logAudit } from '../middleware/audit.mjs';
import { Session } from '../models/Session.mjs';
import { EmailVerification } from '../models/EmailVerification.mjs';
import { authenticate, requireAuth } from '../middleware/auth.mjs';
import { PasswordReset } from '../models/PasswordReset.mjs';
import { sendEmail } from '../email-service.mjs';

const router = express.Router();

async function issueSession(res, user, maxAgeMs) {
  const token = randomBytes(32).toString('hex');
  const tokenHash = createHash('sha256').update(token).digest('hex');
  await Session.deleteMany({ userId: user._id });
  await Session.create({
    userId: user._id,
    tokenHash,
    expiresAt: new Date(Date.now() + maxAgeMs)
  });
  res.cookie('vynora_session', token, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: maxAgeMs,
    secure: process.env.NODE_ENV === 'production'
  });
  return token;
}

async function createEmailVerification(user, email, purpose) {
  await EmailVerification.updateMany(
    { userId: user._id, email, purpose, usedAt: { $exists: false } },
    { revokedAt: new Date() }
  );
  const token = randomBytes(32).toString('hex');
  await EmailVerification.create({
    userId: user._id,
    email,
    purpose,
    tokenHash: createHash('sha256').update(token).digest('hex'),
    expiresAt: new Date(Date.now() + 24 * 3600 * 1000)
  });
  return token;
}

// In-memory rate limiter for authentication endpoints
const authAttempts = new Map();
function rateLimitAuth(req, res, next) {
  const ip = req.ip || req.connection?.remoteAddress || '127.0.0.1';
  const now = Date.now();
  const windowMs = 15 * 60 * 1000;
  const maxAttempts = 25;

  const userAttempts = authAttempts.get(ip) || [];
  const recent = userAttempts.filter((t) => now - t < windowMs);
  if (recent.length >= maxAttempts) {
    return res.status(429).json({
      error: 'Too many authentication attempts. Please wait 15 minutes before trying again.'
    });
  }
  recent.push(now);
  authAttempts.set(ip, recent);
  next();
}

// GET /api/v1/auth/me or /api/auth/me
router.get('/me', authenticate, async (req, res) => {
  if (!req.user) {
    return res.json({ student: null, user: null, authenticated: false });
  }
  const profile = req.user.toPublicProfile(true);
  return res.json({
    student: profile,
    user: profile,
    authenticated: true,
    role: req.user.role,
    profileCompleted: Boolean(req.user.profileCompleted)
  });
});

// POST /api/v1/auth/register - Student registration only
router.post('/register', rateLimitAuth, async (req, res) => {
  try {
    const { name, email, personalEmail, password, confirmPassword, academicProfile, skills, interest, interests } = req.body;
    if (!name?.trim() || !email?.trim() || !password || password.length < 12) {
      return res.status(400).json({ error: 'Name, university email, and a password of at least 12 characters are required.' });
    }
    if (confirmPassword !== undefined && confirmPassword !== password) {
      return res.status(400).json({ error: 'Passwords do not match.' });
    }

    const cleanEmail = email.trim().toLowerCase();
    const cleanPersonalEmail = personalEmail?.trim() ? personalEmail.trim().toLowerCase() : undefined;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({ error: 'Enter a valid university email address.' });
    }
    if (cleanPersonalEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanPersonalEmail)) {
      return res.status(400).json({ error: 'Enter a valid personal email address.' });
    }
    if (cleanPersonalEmail === cleanEmail) {
      return res.status(400).json({ error: 'Personal email must be different from the university email.' });
    }
    const existing = await User.findOne({ email: cleanEmail });
    if (existing) {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }

    const structuredInterests = Array.isArray(interests) && interests.length
      ? interests.map((s) => String(s).trim()).filter(Boolean)
      : (interest ? [String(interest).trim()] : ['technology', 'campus']);

    const user = await User.create({
      name: name.trim(),
      email: cleanEmail,
      personalEmail: cleanPersonalEmail,
      passwordHash: User.hashPassword(password),
      role: 'STUDENT', // Public registration is strictly restricted to STUDENT
      authProvider: 'local',
      isVerified: false,
      universityEmailVerified: false,
      requiresUniversityEmailVerification: true,
      personalEmailVerified: false,
      academicProfile: {
        university: academicProfile?.university?.trim() || 'SR University',
        degree: academicProfile?.degree?.trim() || 'B.Tech',
        program: academicProfile?.program?.trim() || 'Computer Science & Engineering',
        year: academicProfile?.year?.trim() || 'First year',
        batch: academicProfile?.batch?.trim() || '01',
        academicYear: academicProfile?.academicYear?.trim() || '2026-27',
        department: academicProfile?.department?.trim() || 'Computer Science'
      },
      skills: Array.isArray(skills) ? skills.map((s) => String(s).trim()).filter(Boolean) : [],
      interest: interest || structuredInterests.join(' · '),
      interests: structuredInterests,
      profileCompleted: Boolean(academicProfile?.department && academicProfile?.year)
    });
    const verificationToken = await createEmailVerification(user, cleanEmail, 'UNIVERSITY_EMAIL');
    const activationUrl = `${(process.env.CLIENT_URL || 'http://localhost:5173').replace(/\/$/, '')}/verify-email?token=${verificationToken}`;
    await sendEmail({
      to: cleanEmail,
      subject: 'Verify your VYNORA university email',
      text: `Verify your VYNORA account: ${activationUrl}`,
      html: `<p>Verify your VYNORA account:</p><p><a href="${activationUrl}">Verify university email</a></p><p>This link expires in 24 hours.</p>`
    }).catch(() => {});

    if (cleanPersonalEmail) {
      const personalToken = await createEmailVerification(user, cleanPersonalEmail, 'PERSONAL_EMAIL');
      const personalUrl = `${(process.env.CLIENT_URL || 'http://localhost:5173').replace(/\/$/, '')}/verify-email?token=${personalToken}`;
      await sendEmail({
        to: cleanPersonalEmail,
        subject: 'Verify your VYNORA personal email',
        text: `Verify your VYNORA personal email: ${personalUrl}`,
        html: `<p>Verify your optional personal email:</p><p><a href="${personalUrl}">Verify personal email</a></p>`
      }).catch(() => {});
    }

    await logAudit({ actor: user, action: 'USER_REGISTERED', targetType: 'USER', targetId: user._id, req });

    return res.status(201).json({
      message: 'Account created. Check your email for a verification link.',
      verificationRequired: true
    });
  } catch (error) {
    return res.status(400).json({ error: error.message || 'Registration failed.' });
  }
});

// POST /api/v1/auth/login - Student & Ordinary user login
router.post('/login', rateLimitAuth, async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }

    const cleanEmail = email.trim().toLowerCase();
    const user = await User.findOne({ email: cleanEmail });
    if (!user || !user.verifyPassword(password)) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    if (user.isSuspended) {
      return res.status(403).json({ error: `Account suspended: ${user.suspensionReason || 'Contact campus administration.'}` });
    }
    if (!user.isVerified || (user.requiresUniversityEmailVerification && !user.universityEmailVerified)) {
      return res.status(403).json({ error: 'Verify your university email before signing in.' });
    }

    await issueSession(res, user, 7 * 24 * 3600 * 1000);

    await logAudit({ actor: user, action: 'USER_LOGIN', targetType: 'USER', targetId: user._id, req });

    return res.json({
      student: user.toPublicProfile(true),
      profileCompleted: Boolean(user.profileCompleted)
    });
  } catch {
    return res.status(500).json({ error: 'Login service encountered an error.' });
  }
});

// POST /api/v1/auth/google - Secure Google / Gmail Identity Token Verification
router.post('/google', rateLimitAuth, async (req, res) => {
  try {
    const { credential } = req.body;
    if (!credential) {
      return res.status(400).json({ error: 'Google ID token credential is required.' });
    }

    const clientId = process.env.GOOGLE_CLIENT_ID;
    let payload = null;

    if (clientId && clientId !== 'your_google_client_id_here.apps.googleusercontent.com') {
      try {
        const client = new OAuth2Client(clientId);
        const ticket = await client.verifyIdToken({
          idToken: credential,
          audience: clientId
        });
        payload = ticket.getPayload();
      } catch {
        // Fallback to official Google tokeninfo verification
        const response = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`);
        if (response.ok) {
          payload = await response.json();
        } else {
          throw new Error('Google token signature verification failed.');
        }
      }
    } else {
      // Validate token via Google's tokeninfo API endpoint
      const response = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`);
      if (response.ok) {
        payload = await response.json();
      } else {
        return res.status(400).json({
          error: 'Google Sign-In requires a valid GOOGLE_CLIENT_ID configured in .env. Please see the Google Cloud Console setup guide.'
        });
      }
    }

    if (!payload || !payload.email || (payload.email_verified !== true && payload.email_verified !== 'true')) {
      return res.status(401).json({ error: 'Google account is unverified or token is invalid.' });
    }

    const cleanEmail = payload.email.trim().toLowerCase();
    const name = payload.name || payload.given_name || cleanEmail.split('@')[0];
    const picture = payload.picture || '';
    const googleId = payload.sub;

    let user = await User.findOne({ email: cleanEmail });
    let isNewUser = false;

    if (!user) {
      isNewUser = true;
      user = await User.create({
        name,
        email: cleanEmail,
        authProvider: 'google',
        googleId,
        avatarUrl: picture,
        role: 'STUDENT', // GOOGLE SIGN-IN ALONE CAN NEVER GRANT ADMIN PRIVILEGES
        isVerified: true,
        academicProfile: {
          university: 'SR University',
          year: 'First year',
          department: 'Computer Science'
        },
        interests: ['technology', 'coding'],
        profileCompleted: false // New Google users must complete required profile fields
      });

      await logAudit({
        actor: user,
        action: 'GOOGLE_SIGNUP',
        targetType: 'USER',
        targetId: user._id,
        req
      });
    } else {
      if (user.isSuspended) {
        return res.status(403).json({ error: `Account suspended: ${user.suspensionReason || 'Contact campus administration.'}` });
      }

      if (!user.googleId) user.googleId = googleId;
      if (!user.avatarUrl && picture) user.avatarUrl = picture;
      user.isVerified = true;
      await user.save();

      await logAudit({
        actor: user,
        action: 'GOOGLE_LOGIN',
        targetType: 'USER',
        targetId: user._id,
        req
      });
    }

    await issueSession(res, user, 7 * 24 * 3600 * 1000);

    return res.json({
      student: user.toPublicProfile(true),
      isNewUser,
      profileCompleted: Boolean(user.profileCompleted)
    });
  } catch (error) {
    return res.status(401).json({ error: error.message || 'Google token validation failed.' });
  }
});

// POST /api/v1/auth/admin/login - Completely separate administrator login gateway
router.post('/admin/login', rateLimitAuth, async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ error: 'Administrator email and password are required.' });
    }

    const cleanEmail = email.trim().toLowerCase();
    const user = await User.findOne({ email: cleanEmail });

    if (!user || !user.verifyPassword(password)) {
      await logAudit({
        actor: null,
        action: 'ADMIN_LOGIN_FAILED',
        targetType: 'ADMIN',
        targetId: cleanEmail,
        details: { reason: 'Invalid administrator credentials' },
        req
      });
      return res.status(401).json({ error: 'Invalid administrator credentials.' });
    }

    // STRICT ROLE AUTHORIZATION
    if (user.role !== 'ADMIN') {
      await logAudit({
        actor: user,
        action: 'ADMIN_LOGIN_REJECTED',
        targetType: 'ADMIN',
        targetId: user._id,
        details: { reason: 'Unauthorized role attempted admin login', role: user.role },
        req
      });
      return res.status(403).json({
        error: 'Access denied: This portal is strictly restricted to authorized platform administrators.'
      });
    }

    if (user.isSuspended) {
      return res.status(403).json({ error: 'Administrator account is suspended.' });
    }

    await issueSession(res, user, 24 * 3600 * 1000);

    await logAudit({
      actor: user,
      action: 'ADMIN_LOGIN_SUCCESS',
      targetType: 'ADMIN',
      targetId: user._id,
      req
    });

    return res.json({
      admin: user.toPublicProfile(true),
      message: 'Administrator authentication verified.'
    });
  } catch {
    return res.status(500).json({ error: 'Administrator login encountered an error.' });
  }
});

// POST /api/v1/auth/verify-email
router.post('/verify-email', async (req, res) => {
  const { token } = req.body;
  if (!token) return res.status(400).json({ error: 'Verification token is required.' });
  const tokenHash = createHash('sha256').update(String(token)).digest('hex');
  const verification = await EmailVerification.findOne({
    tokenHash,
    expiresAt: { $gt: new Date() },
    usedAt: { $exists: false },
    revokedAt: { $exists: false }
  });
  if (!verification) return res.status(400).json({ error: 'Verification link is invalid or expired.' });
  const user = await User.findById(verification.userId);
  if (!user) return res.status(400).json({ error: 'Verification link is invalid.' });
  if (verification.purpose === 'UNIVERSITY_EMAIL') {
    user.universityEmailVerified = true;
    user.requiresUniversityEmailVerification = false;
    user.isVerified = true;
  } else if (verification.purpose === 'PERSONAL_EMAIL' && verification.email === user.personalEmail) {
    user.personalEmailVerified = true;
  }
  await user.save();
  verification.usedAt = new Date();
  await verification.save();
  await logAudit({ actor: user, action: 'EMAIL_VERIFIED', targetType: 'USER', targetId: user._id, details: { purpose: verification.purpose }, req });
  return res.json({ success: true, message: 'Email verified successfully.' });
});

// POST /api/v1/auth/resend-verification
router.post('/resend-verification', rateLimitAuth, async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  if (!email) return res.status(400).json({ success: true });
  const user = await User.findOne({ email });
  if (user && !user.universityEmailVerified) {
    const token = await createEmailVerification(user, email, 'UNIVERSITY_EMAIL');
    const url = `${(process.env.CLIENT_URL || 'http://localhost:5173').replace(/\/$/, '')}/verify-email?token=${token}`;
    await sendEmail({
      to: email,
      subject: 'Verify your VYNORA university email',
      text: `Verify your account: ${url}`,
      html: `<p><a href="${url}">Verify your university email</a></p>`
    }).catch(() => {});
  }
  return res.json({ success: true, message: 'If the account exists, a verification email has been sent.' });
});

router.post('/personal-email-verification', rateLimitAuth, requireAuth, async (req, res) => {
  const email = String(req.user.personalEmail || '').trim().toLowerCase();
  if (!email) return res.status(400).json({ error: 'Add a personal email to your profile first.' });
  const token = await createEmailVerification(req.user, email, 'PERSONAL_EMAIL');
  const url = `${(process.env.CLIENT_URL || 'http://localhost:5173').replace(/\/$/, '')}/verify-email?token=${token}`;
  await sendEmail({
    to: email,
    subject: 'Verify your VYNORA personal email',
    text: `Verify your personal email: ${url}`,
    html: `<p><a href="${url}">Verify personal email</a></p>`
  }).catch(() => {});
  return res.json({ success: true, message: 'Verification email sent.' });
});

// POST /api/v1/auth/forgot-password
router.post('/forgot-password', rateLimitAuth, async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  if (email) {
    const user = await User.findOne({ email });
    if (user) {
      await PasswordReset.updateMany({ userId: user._id, usedAt: { $exists: false } }, { usedAt: new Date() });
      const token = randomBytes(32).toString('hex');
      await PasswordReset.create({
        userId: user._id,
        email,
        tokenHash: createHash('sha256').update(token).digest('hex'),
        expiresAt: new Date(Date.now() + 60 * 60 * 1000)
      });
      const url = `${(process.env.CLIENT_URL || 'http://localhost:5173').replace(/\/$/, '')}/reset-password?token=${token}`;
      await sendEmail({
        to: email,
        subject: 'Reset your VYNORA password',
        text: `Reset your VYNORA password: ${url}`,
        html: `<p><a href="${url}">Reset password</a></p><p>This link expires in 1 hour.</p>`
      }).catch(() => {});
    }
  }
  return res.json({ success: true, message: 'If an account exists, a password reset email has been sent.' });
});

// POST /api/v1/auth/reset-password
router.post('/reset-password', async (req, res) => {
  const { token, password, confirmPassword } = req.body;
  if (!token || !password || password.length < 12) {
    return res.status(400).json({ error: 'A valid reset token and password of at least 12 characters are required.' });
  }
  if (confirmPassword !== undefined && confirmPassword !== password) {
    return res.status(400).json({ error: 'Passwords do not match.' });
  }
  const tokenHash = createHash('sha256').update(String(token)).digest('hex');
  const reset = await PasswordReset.findOne({
    tokenHash,
    expiresAt: { $gt: new Date() },
    usedAt: { $exists: false }
  });
  if (!reset) return res.status(400).json({ error: 'Reset link is invalid or expired.' });
  const user = await User.findById(reset.userId);
  if (!user) return res.status(400).json({ error: 'Reset link is invalid.' });
  user.passwordHash = User.hashPassword(password);
  await user.save();
  reset.usedAt = new Date();
  await reset.save();
  await Session.deleteMany({ userId: user._id });
  await logAudit({ actor: user, action: 'PASSWORD_RESET', targetType: 'USER', targetId: user._id, req });
  return res.json({ success: true, message: 'Password reset successfully. Please sign in again.' });
});

// POST /api/v1/auth/logout
router.post('/logout', async (req, res) => {
  const cookieHeader = req.headers.cookie || '';
  const token = cookieHeader.match(/(?:^|;\s*)vynora_session=([^;]+)/)?.[1];
  if (token) {
    const tokenHash = createHash('sha256').update(token).digest('hex');
    await Session.deleteOne({ tokenHash });
  }
  res.cookie('vynora_session', '', { httpOnly: true, path: '/', maxAge: 0 });
  return res.json({ ok: true, message: 'Signed out successfully.' });
});

// POST /api/v1/auth/logout-all
router.post('/logout-all', async (req, res) => {
  const cookieHeader = req.headers.cookie || '';
  const token = cookieHeader.match(/(?:^|;\s*)vynora_session=([^;]+)/)?.[1];
  if (!token) return res.status(401).json({ error: 'Authentication required.' });
  const tokenHash = createHash('sha256').update(token).digest('hex');
  const session = await Session.findOne({ tokenHash }).populate('userId');
  if (!session?.userId) return res.status(401).json({ error: 'Authentication required.' });
  await Session.deleteMany({ userId: session.userId._id });
  res.cookie('vynora_session', '', { httpOnly: true, path: '/', maxAge: 0 });
  return res.json({ ok: true, message: 'Signed out from all sessions.' });
});

// POST /api/v1/auth/club-head/activate
router.post('/club-head/activate', async (req, res) => {
  try {
    const { token, password } = req.body;
    if (!token || !password || password.length < 10) {
      return res.status(400).json({ error: 'A valid invitation token and password of at least 10 characters are required.' });
    }
    const tokenHash = createHash('sha256').update(String(token)).digest('hex');
    const invitation = await EmailVerification.findOne({
      tokenHash,
      expiresAt: { $gt: new Date() },
      usedAt: { $exists: false },
      revokedAt: { $exists: false }
    });
    if (!invitation) return res.status(400).json({ error: 'Invitation is invalid, expired, or already used.' });

    const user = await User.findById(invitation.userId);
    if (!user || user.role !== 'CLUB_HEAD') {
      return res.status(400).json({ error: 'Invited account is no longer available.' });
    }
    user.passwordHash = User.hashPassword(password);
    user.isVerified = true;
    user.isSuspended = false;
    await user.save();
    invitation.usedAt = new Date();
    await invitation.save();
    await issueSession(res, user, 7 * 24 * 3600 * 1000);

    await logAudit({
      actor: user,
      action: 'CLUB_HEAD_ACTIVATED',
      targetType: 'USER',
      targetId: user._id,
      req
    });
    return res.json({ student: user.toPublicProfile(true), profileCompleted: true });
  } catch (error) {
    return res.status(400).json({ error: error.message || 'Unable to activate Club Head account.' });
  }
});

// GET /api/v1/auth/academic-options
router.get('/academic-options', async (req, res) => {
  return res.json({
    years: ['First year', 'Second year', 'Third year', 'Fourth year', 'Other'],
    departments: [
      'Computer Science & Engineering',
      'Artificial Intelligence & Machine Learning',
      'Data Science & Analytics',
      'Information Technology',
      'Electronics & Communication Engineering',
      'Electrical & Electronics Engineering',
      'Mechanical Engineering',
      'Civil Engineering',
      'Product & Industrial Design',
      'Business Administration & Management',
      'Biotechnology & Life Sciences',
      'Other'
    ],
    interests: [
      'Coding & Software Development',
      'Artificial Intelligence & ML',
      'UI/UX & Product Design',
      'Robotics & IoT Hardware',
      'Hackathons & Competitions',
      'Entrepreneurship & Startups',
      'Academic Research & Papers',
      'Creative Arts & Photography',
      'Sports & Athletics',
      'Community & Volunteering'
    ],
    options: [
      { degree: 'B.Tech', program: 'CSE-AIML', year: 'Third year', batch: '10', academicYear: '2026-27' },
      { degree: 'B.Tech', program: 'CSE-AIML', year: 'Third year', batch: '09', academicYear: '2026-27' },
      { degree: 'B.Tech', program: 'CSE', year: 'Third year', batch: '01', academicYear: '2026-27' },
      { degree: 'B.Tech', program: 'ECE', year: 'Second year', batch: '01', academicYear: '2026-27' }
    ]
  });
});

export default router;
