import mongoose from 'mongoose';
import dotenv from 'dotenv';
dotenv.config();
import { User } from '../models/User.mjs';
import { StudentProfile } from '../models/StudentProfile.mjs';
import { PersonalTimetable } from '../models/PersonalTimetable.mjs';
import { Session } from '../models/Session.mjs';

const base = process.env.TEST_API_URL || 'http://127.0.0.1:8787/api/v1';
const uri = process.env.MONGODB_URI;

if (!uri) {
  console.log('SKIPPED: MONGODB_URI is unavailable. MongoDB/Atlas integration tests could not execute.');
  process.exit(0);
}

let passed = 0;
let failed = 0;
function check(condition, label) {
  if (condition) {
    passed++;
    console.log(`PASS ${label}`);
  } else {
    failed++;
    console.error(`FAIL ${label}`);
  }
}

async function api(path, options = {}) {
  const response = await fetch(`${base}${path}`, options);
  const data = await response.json().catch(() => ({}));
  return { response, data, cookie: response.headers.get('set-cookie')?.split(';')[0] };
}

await mongoose.connect(uri);
const emails = ['phase1.student1@sru.edu.in', 'phase1.student2@sru.edu.in'];
await User.deleteMany({ email: { $in: emails } });

const student = await User.create({
  name: 'Phase One Student',
  email: emails[0],
  passwordHash: User.hashPassword('PhaseOnePass123!'),
  role: 'STUDENT',
  authProvider: 'local',
  isVerified: true,
  profileCompleted: false
});
const second = await User.create({
  name: 'Phase One Second Student',
  email: emails[1],
  passwordHash: User.hashPassword('PhaseTwoPass123!'),
  role: 'STUDENT',
  authProvider: 'local',
  isVerified: true,
  profileCompleted: false
});

await StudentProfile.deleteMany({ userId: { $in: [student._id, second._id] } });
await PersonalTimetable.deleteMany({ userId: { $in: [student._id, second._id] } });
await Session.deleteMany({ userId: { $in: [student._id, second._id] } });

const unauth = await api('/timetable/me');
check(unauth.response.status === 401, 'Unauthenticated timetable access is rejected');

const login = await api('/auth/login', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: student.email, password: 'PhaseOnePass123!' })
});
check(login.response.status === 200 && Boolean(login.cookie), 'Student login creates an opaque session');

const onboarding = await api('/students/onboarding', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', Cookie: login.cookie },
  body: JSON.stringify({
    fullName: 'Phase One Student',
    university: 'SR University',
    branch: 'CSE',
    academicYear: 'Second Year',
    batch: 'PHASE1B10',
    section: 'A',
    semester: '4',
    introduction: 'Phase 1 integration test'
  })
});
check(onboarding.response.status === 200 && onboarding.data.onboardingCompleted === true, 'Student onboarding persists');

const headers = { 'Content-Type': 'application/json', Cookie: login.cookie };
const first = await api('/timetable/me', {
  method: 'POST',
  headers,
  body: JSON.stringify({ day: 'Monday', subject: 'Data Structures', subjectCode: 'CS201', startTime: '09:00', endTime: '10:00', classroom: 'AB1-101', faculty: 'Dr. Test' })
});
check(first.response.status === 201, 'Student creates a timetable class');

const multiple = await api('/timetable/me', {
  method: 'POST',
  headers,
  body: JSON.stringify({ day: 'Monday', subject: 'Algorithms', startTime: '10:00', endTime: '11:00', classroom: 'AB1-102' })
});
check(multiple.response.status === 201, 'Multiple classes can exist on the same day');

const overlap = await api('/timetable/me', {
  method: 'POST',
  headers,
  body: JSON.stringify({ day: 'Monday', subject: 'Overlap', startTime: '09:30', endTime: '10:30' })
});
check(overlap.response.status === 409, 'Overlapping classes are rejected');

const invalidTime = await api('/timetable/me', {
  method: 'POST',
  headers,
  body: JSON.stringify({ day: 'Tuesday', subject: 'Invalid', startTime: '11:00', endTime: '10:00' })
});
check(invalidTime.response.status === 400, 'Invalid time ranges are rejected');

const invalidDay = await api('/timetable/me', {
  method: 'POST',
  headers,
  body: JSON.stringify({ day: 'Funday', subject: 'Invalid', startTime: '09:00', endTime: '10:00' })
});
check(invalidDay.response.status === 400, 'Invalid weekdays are rejected');

const missingSubject = await api('/timetable/me', {
  method: 'POST',
  headers,
  body: JSON.stringify({ day: 'Tuesday', subject: '', startTime: '09:00', endTime: '10:00' })
});
check(missingSubject.response.status === 400, 'Missing subjects are rejected');

const classId = first.data.class?._id;
const update = await api(`/timetable/me/${encodeURIComponent(classId)}`, {
  method: 'PUT',
  headers,
  body: JSON.stringify({ day: 'Tuesday', subject: 'Data Structures Updated', startTime: '12:00', endTime: '13:00', classroom: 'AB2-201' })
});
check(update.response.status === 200, 'Student updates a class');

const weekly = await api('/timetable/me/weekly', { headers: { Cookie: login.cookie } });
check(weekly.response.status === 200 && Array.isArray(weekly.data.classes), 'Weekly timetable retrieves saved classes');
const today = await api('/timetable/me/today', { headers: { Cookie: login.cookie } });
check(today.response.status === 200 && Array.isArray(today.data.classes), 'Today timetable is retrieved');

const logout = await api('/auth/logout', {
  method: 'POST',
  headers: { Cookie: login.cookie }
});
check(logout.response.status === 200, 'Logout succeeds');

const revoked = await api('/timetable/me', { headers: { Cookie: login.cookie } });
check(revoked.response.status === 401, 'Revoked session cannot access timetable');

const relogin = await api('/auth/login', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: student.email, password: 'PhaseOnePass123!' })
});
const reloginHeaders = { Cookie: relogin.cookie };
const persisted = await api('/timetable/me/weekly', { headers: reloginHeaders });
check(relogin.response.status === 200 && persisted.data.classes?.length >= 1, 'Timetable persists after logout and login');

const secondLogin = await api('/auth/login', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: second.email, password: 'PhaseTwoPass123!' })
});
const crossOwner = await api(`/timetable/me/${encodeURIComponent(classId)}`, {
  method: 'DELETE',
  headers: { Cookie: secondLogin.cookie }
});
check(crossOwner.response.status === 404, 'Another student cannot delete another student timetable class');

const roleEscalation = await api('/users/me', {
  method: 'PATCH',
  headers: { 'Content-Type': 'application/json', Cookie: relogin.cookie },
  body: JSON.stringify({ role: 'ADMIN', isSuspended: true })
});
const refresh = await User.findById(student._id);
check(roleEscalation.response.status === 200 && refresh.role === 'STUDENT' && refresh.isSuspended === false, 'Student role escalation is rejected');

const studentAdmin = await api('/admin/metrics', { headers: reloginHeaders });
check(studentAdmin.response.status === 403, 'Student cannot access admin metrics');

const deletion = await api(`/timetable/me/${encodeURIComponent(classId)}`, {
  method: 'DELETE',
  headers: reloginHeaders
});
check(deletion.response.status === 200, 'Student deletes a class');

await StudentProfile.deleteMany({ userId: { $in: [student._id, second._id] } });
await PersonalTimetable.deleteMany({ userId: { $in: [student._id, second._id] } });
await Session.deleteMany({ userId: { $in: [student._id, second._id] } });
await User.deleteMany({ _id: { $in: [student._id, second._id] } });
await mongoose.disconnect();

console.log(`RESULTS: ${passed} passed | ${failed} failed`);
if (failed > 0) process.exit(1);
