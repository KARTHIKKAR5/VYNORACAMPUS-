import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createStudentProfileService
} from '../services/student-profile.service.mjs';

const ownerId = 'aaaaaaaaaaaaaaaaaaaaaaaa';
const otherUserId = 'bbbbbbbbbbbbbbbbbbbbbbbb';
const profile = {
  fullName: 'Synthetic Student',
  visibility: 'PUBLIC',
  socialLinks: {
    github: 'https://github.com/example'
  },
  socialVisibility: {}
};

function createRepository(overrides = {}) {
  const calls = [];
  const repository = {
    async upsertOnboardingProfile(userId, data) {
      calls.push(['upsert-onboarding', userId, data]);
      return profile;
    },
    async updateUserFromOnboarding(userId, data) {
      calls.push(['update-user-onboarding', userId, data]);
      return true;
    },
    async findProfileByUserId(userId) {
      calls.push(['find-profile', userId]);
      return profile;
    },
    async findAchievementsByUserId(userId) {
      calls.push(['find-achievements', userId]);
      return [];
    },
    async findPublicUserById(userId) {
      calls.push(['find-public-user', userId]);
      return {
        isSuspended: false,
        publicProfile: { id: userId, name: 'Synthetic Student' }
      };
    },
    async hasAcceptedConnectionBetween(actorId, targetId) {
      calls.push(['connection', actorId, targetId]);
      return false;
    },
    async hasBlockBetween(actorId, targetId) {
      calls.push(['blocked', actorId, targetId]);
      return false;
    },
    async findVisibleAchievementsForUser(userId, options) {
      calls.push(['visible-achievements', userId, options]);
      return [];
    },
    async updateProfileByUserId(userId, updates) {
      calls.push(['update-profile', userId, updates]);
      return { ...profile, ...updates };
    },
    async updateUserName(userId, name) {
      calls.push(['update-name', userId, name]);
      return true;
    },
    ...overrides
  };
  return { repository, calls };
}

test('creates a profile through onboarding and scopes writes to the authenticated user', async () => {
  const { repository, calls } = createRepository();
  const service = createStudentProfileService(repository);

  const result = await service.completeOnboarding({
    userId: ownerId,
    data: {
      userId: otherUserId,
      fullName: '  Synthetic Student  ',
      university: '',
      branch: 'Computer Science',
      academicYear: 'Third year',
      batch: 'B1'
    }
  });

  assert.deepEqual(result, {
    ok: true,
    value: { onboardingCompleted: true }
  });
  assert.deepEqual(calls, [
    [
      'upsert-onboarding',
      ownerId,
      {
        fullName: 'Synthetic Student',
        university: 'SR University',
        branch: 'Computer Science',
        academicYear: 'Third year',
        batch: 'B1',
        section: '',
        semester: '',
        introduction: ''
      }
    ],
    [
      'update-user-onboarding',
      ownerId,
      {
        fullName: 'Synthetic Student',
        university: 'SR University',
        branch: 'Computer Science',
        academicYear: 'Third year',
        batch: 'B1',
        section: '',
        semester: '',
        introduction: ''
      }
    ]
  ]);
});

test('retrieves the authenticated user profile and achievements', async () => {
  const achievements = [{ title: 'Synthetic achievement' }];
  const { repository } = createRepository({
    async findAchievementsByUserId(userId) {
      assert.equal(userId, ownerId);
      return achievements;
    }
  });
  const service = createStudentProfileService(repository);

  const result = await service.getOwnProfile({ userId: ownerId });

  assert.deepEqual(result, {
    ok: true,
    value: { profile, achievements }
  });
});

test('updates only permitted profile fields for the authenticated owner', async () => {
  const { repository, calls } = createRepository();
  const service = createStudentProfileService(repository);

  const result = await service.updateOwnProfile({
    userId: ownerId,
    data: {
      userId: otherUserId,
      passwordHash: 'must-not-be-persisted',
      fullName: 'Updated Synthetic Student',
      aboutMe: 'Synthetic profile update'
    }
  });

  assert.equal(result.ok, true);
  assert.deepEqual(calls, [
    [
      'update-profile',
      ownerId,
      {
        fullName: 'Updated Synthetic Student',
        aboutMe: 'Synthetic profile update'
      }
    ],
    ['update-name', ownerId, 'Updated Synthetic Student']
  ]);
});

test('rejects unauthorized operations without repository access', async () => {
  const { repository, calls } = createRepository();
  const service = createStudentProfileService(repository);

  const createResult = await service.completeOnboarding({
    data: { fullName: 'Synthetic Student' }
  });
  const readResult = await service.getOwnProfile({});
  const updateResult = await service.updateOwnProfile({
    data: { aboutMe: 'not authorized' }
  });

  assert.deepEqual(createResult, { ok: false, code: 'unauthorized' });
  assert.deepEqual(readResult, { ok: false, code: 'unauthorized' });
  assert.deepEqual(updateResult, { ok: false, code: 'unauthorized' });
  assert.deepEqual(calls, []);
});

test('rejects invalid academic and profile input', async () => {
  const { repository, calls } = createRepository();
  const service = createStudentProfileService(repository);

  const createResult = await service.completeOnboarding({
    userId: ownerId,
    data: { fullName: '   ', academicYear: 42 }
  });
  const updateResult = await service.updateOwnProfile({
    userId: ownerId,
    data: {
      socialLinks: { github: 'javascript:alert(1)' },
      interests: 'not-an-array'
    }
  });
  const targetResult = await service.getProfileById({
    actorId: ownerId,
    targetId: 'invalid-id'
  });

  assert.deepEqual(createResult, { ok: false, code: 'invalid_input' });
  assert.deepEqual(updateResult, { ok: false, code: 'invalid_input' });
  assert.deepEqual(targetResult, { ok: false, code: 'invalid_target_id' });
  assert.deepEqual(calls, []);
});

test('returns the established empty-profile response when the owner profile is missing', async () => {
  const { repository } = createRepository({
    async findProfileByUserId() {
      return null;
    }
  });
  const service = createStudentProfileService(repository);

  const result = await service.getOwnProfile({ userId: ownerId });

  assert.deepEqual(result, {
    ok: true,
    value: { profile: null, achievements: [] }
  });
});

test('blocks another user from a private profile', async () => {
  const { repository, calls } = createRepository({
    async findProfileByUserId() {
      calls.push(['find-profile']);
      return { ...profile, visibility: 'SELF' };
    }
  });
  const service = createStudentProfileService(repository);

  const result = await service.getProfileById({
    actorId: ownerId,
    targetId: otherUserId
  });

  assert.deepEqual(result, { ok: false, code: 'private_profile' });
  assert.deepEqual(calls.map(([name]) => name), ['find-public-user', 'find-profile']);
});

test('masks private social links and returns only visible achievements', async () => {
  const privateProfile = {
    ...profile,
    userId: otherUserId,
    socialLinks: {
      github: 'https://github.com/example',
      linkedin: 'https://linkedin.com/in/example'
    },
    socialVisibility: {
      github: 'CONNECTIONS',
      linkedin: 'SELF'
    }
  };
  const { repository, calls } = createRepository({
    async findProfileByUserId() {
      return privateProfile;
    },
    async findVisibleAchievementsForUser(userId, options) {
      calls.push(['visible-achievements', userId, options]);
      return [];
    }
  });
  const service = createStudentProfileService(repository);

  const result = await service.getProfileById({
    actorId: ownerId,
    targetId: otherUserId
  });

  assert.equal(result.ok, true);
  assert.equal('userId' in result.value.profile, false);
  assert.equal(result.value.profile.socialLinks.github, '');
  assert.equal(result.value.profile.socialLinks.linkedin, '');
  assert.deepEqual(calls.at(-1), [
    'visible-achievements',
    otherUserId,
    { includeConnections: false }
  ]);
});

test('handles missing public profiles safely', async () => {
  const { repository } = createRepository({
    async findPublicUserById() {
      return null;
    }
  });
  const service = createStudentProfileService(repository);

  const result = await service.getProfileById({
    actorId: ownerId,
    targetId: otherUserId
  });

  assert.deepEqual(result, { ok: false, code: 'not_found' });
});

test('maps repository failures to a safe storage error', async () => {
  const { repository } = createRepository({
    async updateProfileByUserId() {
      throw new Error('internal database details');
    }
  });
  const service = createStudentProfileService(repository);

  const result = await service.updateOwnProfile({
    userId: ownerId,
    data: { aboutMe: 'Synthetic update' }
  });

  assert.deepEqual(result, { ok: false, code: 'storage_error' });
});
