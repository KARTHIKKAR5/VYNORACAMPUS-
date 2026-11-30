import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createStudentProfileRepository
} from '../repositories/student-profile.repository.mjs';

function createQuery(result) {
  return {
    exec() {
      return Promise.resolve(result);
    }
  };
}

function createSession() {
  const calls = [];
  const session = {
    async withTransaction(operation) {
      calls.push('withTransaction');
      return operation();
    },
    async endSession() {
      calls.push('endSession');
    }
  };
  return { calls, session };
}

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

test('scopes profile reads and paired writes to the authenticated user', async () => {
  const profileDoc = { toObject: () => ({ ...profileData, userId: ownerId }) };
  const profileFilters = [];
  const profileUpdates = [];
  const userUpdates = [];
  const { calls: transactionCalls, session } = createSession();
  const studentProfileModel = {
    db: {
      async startSession() {
        return session;
      }
    },
    findOne(filter) {
      profileFilters.push(filter);
      return createQuery(profileDoc);
    },
    findOneAndUpdate(filter, update, options) {
      profileFilters.push(filter);
      profileUpdates.push({ update, options });
      return createQuery(profileDoc);
    }
  };
  const userModel = {
    findByIdAndUpdate(userId, update, options) {
      userUpdates.push({ userId, update, options });
      return createQuery({ _id: userId });
    }
  };
  const repository = createStudentProfileRepository({
    studentProfileModel,
    userModel
  });

  await repository.findProfileByUserId(ownerId);
  await repository.completeOnboarding(ownerId, profileData);
  await repository.updateProfileByUserId(ownerId, {
    fullName: 'Updated Synthetic Student',
    aboutMe: 'Synthetic biography',
    userId: otherUserId
  });

  assert.deepEqual(profileFilters, [
    { userId: ownerId },
    { userId: ownerId },
    { userId: ownerId }
  ]);
  assert.deepEqual(profileUpdates[0].update.$set, {
    userId: ownerId,
    ...profileData
  });
  assert.deepEqual(profileUpdates[1].update.$set, {
    userId: ownerId,
    fullName: 'Updated Synthetic Student',
    aboutMe: 'Synthetic biography'
  });
  for (const { options } of profileUpdates) {
    assert.equal(options.session, session);
    assert.equal(options.upsert, true);
    assert.equal(options.runValidators, true);
  }
  assert.deepEqual(userUpdates[0].update.$set, {
    name: 'Synthetic Student',
    profileCompleted: true,
    'academicProfile.university': 'Synthetic University',
    'academicProfile.department': 'Synthetic Program',
    'academicProfile.year': 'Year II',
    'academicProfile.batch': 'B1',
    'academicProfile.section': 'A',
    'academicProfile.semester': '2'
  });
  assert.deepEqual(userUpdates[1].update, {
    $set: { name: 'Updated Synthetic Student' }
  });
  assert.equal(userUpdates[0].options.session, session);
  assert.equal(userUpdates[1].options.session, session);
  assert.equal(userUpdates[0].userId, ownerId);
  assert.equal(userUpdates[1].userId, ownerId);
  assert.deepEqual(transactionCalls, [
    'withTransaction',
    'endSession',
    'withTransaction',
    'endSession'
  ]);
});

test('does not upsert a profile when the authenticated user is missing', async () => {
  const { session } = createSession();
  let profileWriteCalled = false;
  const repository = createStudentProfileRepository({
    studentProfileModel: {
      db: { async startSession() { return session; } },
      findOneAndUpdate() {
        profileWriteCalled = true;
        return createQuery({});
      }
    },
    userModel: {
      findByIdAndUpdate() {
        return createQuery(null);
      }
    }
  });

  assert.equal(await repository.completeOnboarding(ownerId, profileData), null);
  assert.equal(profileWriteCalled, false);
});

test('ends the session and propagates a failed profile write', async () => {
  const { calls: transactionCalls, session } = createSession();
  const repository = createStudentProfileRepository({
    studentProfileModel: {
      db: { async startSession() { return session; } },
      findOneAndUpdate() {
        return {
          exec() {
            return Promise.reject(new Error('synthetic write failure'));
          }
        };
      }
    },
    userModel: {
      findByIdAndUpdate() {
        return createQuery({ _id: ownerId });
      }
    }
  });

  await assert.rejects(
    repository.completeOnboarding(ownerId, profileData),
    /synthetic write failure/
  );
  assert.deepEqual(transactionCalls, ['withTransaction', 'endSession']);
});
