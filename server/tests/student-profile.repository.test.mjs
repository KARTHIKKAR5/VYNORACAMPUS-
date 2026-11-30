import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createStudentProfileRepository
} from '../repositories/student-profile.repository.mjs';

function createQuery(result) {
  const calls = {};
  const query = {
    select(value) {
      calls.select = value;
      return this;
    },
    sort(value) {
      calls.sort = value;
      return this;
    },
    exec() {
      return Promise.resolve(result);
    }
  };
  return { calls, query };
}

test('scopes profile reads and writes to authenticated user ids', async () => {
  const ownerId = 'aaaaaaaaaaaaaaaaaaaaaaaa';
  const otherUserId = 'bbbbbbbbbbbbbbbbbbbbbbbb';
  const profileData = {
    fullName: 'Synthetic Student',
    university: 'Synthetic University',
    branch: 'Synthetic Program',
    academicYear: 'Year II',
    batch: 'B1',
    section: 'A',
    semester: '2',
    introduction: 'Synthetic introduction'
  };
  const profileDoc = { toObject: () => ({ ...profileData, userId: ownerId }) };
  const profileQuery = createQuery(profileDoc);
  const onboardingQuery = createQuery(profileDoc);
  const updateQuery = createQuery(profileDoc);
  const userQuery = createQuery({});
  const userNameQuery = createQuery({});
  const calls = { profileFilters: [], profileUpdates: [], userUpdates: [] };
  const studentProfileModel = {
    findOne(filter) {
      calls.profileFilters.push(filter);
      return profileQuery.query;
    },
    findOneAndUpdate(filter, update, options) {
      calls.profileFilters.push(filter);
      calls.profileUpdates.push({ update, options });
      return calls.profileFilters.length === 2 ? onboardingQuery.query : updateQuery.query;
    }
  };
  const userModel = {
    findByIdAndUpdate(userId, update, options) {
      calls.userUpdates.push({ userId, update, options });
      return calls.userUpdates.length === 1 ? userQuery.query : userNameQuery.query;
    }
  };
  const repository = createStudentProfileRepository({
    studentProfileModel,
    userModel
  });

  await repository.findProfileByUserId(ownerId);
  await repository.upsertOnboardingProfile(ownerId, profileData);
  await repository.updateProfileByUserId(ownerId, {
    fullName: 'Updated Synthetic Student',
    aboutMe: 'Synthetic biography',
    userId: otherUserId
  });
  await repository.updateUserFromOnboarding(ownerId, profileData);
  await repository.updateUserName(ownerId, 'Updated Synthetic Student');

  assert.deepEqual(calls.profileFilters, [
    { userId: ownerId },
    { userId: ownerId },
    { userId: ownerId }
  ]);
  assert.deepEqual(calls.profileUpdates[0].update.$set, {
    userId: ownerId,
    ...profileData
  });
  assert.deepEqual(calls.profileUpdates[0].options, {
    upsert: true,
    new: true,
    runValidators: true,
    setDefaultsOnInsert: true
  });
  assert.deepEqual(calls.profileUpdates[1].update.$set, {
    userId: ownerId,
    fullName: 'Updated Synthetic Student',
    aboutMe: 'Synthetic biography'
  });
  assert.deepEqual(calls.userUpdates[0], {
    userId: ownerId,
    update: {
      $set: {
        name: 'Synthetic Student',
        profileCompleted: true,
        'academicProfile.university': 'Synthetic University',
        'academicProfile.department': 'Synthetic Program',
        'academicProfile.year': 'Year II',
        'academicProfile.batch': 'B1',
        'academicProfile.section': 'A',
        'academicProfile.semester': '2'
      }
    },
    options: { runValidators: true }
  });
  assert.deepEqual(calls.userUpdates[1], {
    userId: ownerId,
    update: { $set: { name: 'Updated Synthetic Student' } },
    options: { runValidators: true }
  });
  assert.notEqual(calls.profileFilters[2].userId, otherUserId);
});
