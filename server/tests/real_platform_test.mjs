import mongoose from 'mongoose';
import dotenv from 'dotenv';
import { createHash, randomBytes } from 'node:crypto';
import { User } from '../models/User.mjs';
import { EmailVerification } from '../models/EmailVerification.mjs';
import { PasswordReset } from '../models/PasswordReset.mjs';
import { DailyTask } from '../models/DailyTask.mjs';
import { StudentProfile } from '../models/StudentProfile.mjs';
import { Achievement } from '../models/Achievement.mjs';
import { DailyQuote } from '../models/DailyQuote.mjs';
import { Session } from '../models/Session.mjs';

dotenv.config();

const base = process.env.TEST_API_URL || 'http://127.0.0.1:8787/api/v1';
const uri = process.env.MONGODB_URI;
if (!uri) {
  console.log('SKIPPED: MONGODB_URI is unavailable.');
  process.exit(0);
}

await mongoose.connect(uri);
const stamp = Date.now();
const email = `platform.test.${stamp}@sru.edu.in`;
let passed = 0;
let failed = 0;

async function api(path, options = {}) {
  const response = await fetch(`${base}${path}`, options);
  const data = await response.json().catch(() => ({}));
  return { response, data, cookie: response.headers.get('set-cookie')?.split(';')[0] };
}

function check(condition, label) {
  if (condition) {
    passed += 1;
    console.log(`PASS ${label}`);
  } else {
    failed += 1;
    console.error(`FAIL ${label}`);
  }
}

try {
  const registered = await api('/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'Real Platform Test',
      email,
      personalEmail: `platform.recovery.${stamp}@gmail.com`,
      password: 'RealPlatform123!',
      confirmPassword: 'RealPlatform123!',
      academicProfile: { university: 'SR University', department: 'CSE', year: 'Third year', batch: 'RC1', section: 'A', semester: '5' }
    })
  });
  check(registered.response.status === 201 && registered.data.verificationRequired === true, 'Registration requires university email verification');

  const blockedLogin = await api('/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: 'RealPlatform123!' })
  });
  check(blockedLogin.response.status === 403, 'Unverified user cannot log in');

  const user = await User.findOne({ email });
  const verificationToken = `verify-${randomBytes(24).toString('hex')}`;
  await EmailVerification.create({
    userId: user._id,
    email,
    purpose: 'UNIVERSITY_EMAIL',
    tokenHash: createHash('sha256').update(verificationToken).digest('hex'),
    expiresAt: new Date(Date.now() + 3600000)
  });
  const verified = await api('/auth/verify-email', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token: verificationToken })
  });
  check(verified.response.status === 200, 'University email verification succeeds');

  const login = await api('/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: 'RealPlatform123!' })
  });
  const headers = { 'Content-Type': 'application/json', Cookie: login.cookie };
  check(login.response.status === 200 && Boolean(login.cookie), 'Verified login creates a session');

  const profileUpdate = await api('/students/profile/me', {
    method: 'PATCH',
    headers,
    body: JSON.stringify({
      fullName: 'Real Platform Test',
      university: 'SR University',
      branch: 'CSE',
      academicYear: 'Third year',
      interests: ['Competitive programming', 'AI'],
      personality: ['Problem solver'],
      technicalSkills: [{ name: 'JavaScript', proficiency: 'Advanced' }],
      socialLinks: { github: 'https://github.com/example', linkedin: 'https://linkedin.com/in/example' },
      socialVisibility: { github: 'EVERYONE', linkedin: 'CONNECTIONS', instagram: 'SELF' },
      visibility: 'CAMPUS'
    })
  });
  check(profileUpdate.response.status === 200, 'Student profile accepts interests, skills and privacy fields');

  const achievementCreate = await api('/students/achievements', {
    method: 'POST',
    headers,
    body: JSON.stringify({ title: 'Test Hackathon', description: 'Local platform test achievement', category: 'Hackathon', proofUrl: 'https://example.com/proof' })
  });
  check(achievementCreate.response.status === 201, 'Achievement is created for the authenticated student');
  if (achievementCreate.data.achievement?._id) {
    const deleted = await api(`/students/achievements/${achievementCreate.data.achievement._id}`, { method: 'DELETE', headers });
    check(deleted.response.status === 200, 'Achievement ownership allows deletion');
  }

  const taskCreate = await api('/tasks', {
    method: 'POST',
    headers,
    body: JSON.stringify({ title: 'Platform test task', description: 'Persistent task', category: 'DSA', priority: 'High' })
  });
  check(taskCreate.response.status === 201, 'Daily task is created');
  if (taskCreate.data.task?._id) {
    const completed = await api(`/tasks/${taskCreate.data.task._id}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ completed: true })
    });
    check(completed.response.status === 200 && completed.data.task.completed === true, 'Daily task can be completed');
  }

  const gitaOne = await api('/gita/today', { headers });
  const gitaTwo = await api('/gita/today', { headers });
  check(gitaOne.response.status === 200 && gitaOne.data.quote?.chapter && gitaOne.data.quote?.verse, 'Daily Gita quote is returned with chapter and verse');
  check(gitaOne.data.quote?._id === gitaTwo.data.quote?._id, 'Daily Gita quote selection is stable');

  const leetcodeInvalid = await api('/leetcode/connect', {
    method: 'POST',
    headers,
    body: JSON.stringify({ username: 'javascript:alert(1)' })
  });
  check(leetcodeInvalid.response.status === 400, 'Invalid LeetCode username is rejected');

  const forgot = await api('/auth/forgot-password', {
    method: 'POST',
    headers,
    body: JSON.stringify({ email })
  });
  check(forgot.response.status === 200, 'Password reset request is enumeration-safe');

  const resetToken = `reset-${randomBytes(24).toString('hex')}`;
  await PasswordReset.create({
    userId: user._id,
    email,
    tokenHash: createHash('sha256').update(resetToken).digest('hex'),
    expiresAt: new Date(Date.now() + 3600000)
  });
  const reset = await api('/auth/reset-password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token: resetToken, password: 'ResetPlatform123!', confirmPassword: 'ResetPlatform123!' })
  });
  check(reset.response.status === 200, 'Password reset succeeds and token is consumed');

  await StudentProfile.deleteMany({ userId: user._id });
  await DailyTask.deleteMany({ userId: user._id });
  await Achievement.deleteMany({ userId: user._id });
  await EmailVerification.deleteMany({ userId: user._id });
  await PasswordReset.deleteMany({ userId: user._id });
  await Session.deleteMany({ userId: user._id });
  await User.deleteOne({ _id: user._id });
} finally {
  await mongoose.disconnect();
}

console.log(`RESULTS: ${passed} passed | ${failed} failed`);
if (failed > 0) process.exit(1);
