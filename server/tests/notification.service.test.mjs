import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createNotificationService
} from '../services/notification.service.mjs';

const recipientId = 'aaaaaaaaaaaaaaaaaaaaaaaa';
const otherRecipientId = 'bbbbbbbbbbbbbbbbbbbbbbbb';
const notificationId = 'cccccccccccccccccccccccc';
const joinedClubId = 'dddddddddddddddddddddddd';
const unjoinedClubId = 'eeeeeeeeeeeeeeeeeeeeeeee';

function createRepository(overrides = {}) {
  const calls = [];
  const repository = {
    async findActiveClubIdsForRecipient(id) {
      calls.push(['active-clubs', id]);
      return [];
    },
    async findPageForRecipient(id, options) {
      calls.push(['list', id, options]);
      return [];
    },
    async markReadForRecipient(id, targetId, readAt) {
      calls.push(['mark-read', id, targetId, readAt]);
      return null;
    },
    async markAllReadForRecipient(id, readAt) {
      calls.push(['mark-all-read', id, readAt]);
      return { modifiedCount: 0 };
    },
    ...overrides
  };
  return { repository, calls };
}

test('fetches recipient notifications and preserves club membership filtering', async () => {
  const visible = { kind: 'message', isRead: false };
  const joinedClubNotification = {
    kind: 'club',
    clubId: joinedClubId,
    isRead: true
  };
  const hiddenClubNotification = {
    kind: 'club',
    clubId: unjoinedClubId,
    isRead: false
  };
  const { repository, calls } = createRepository({
    async findActiveClubIdsForRecipient(id) {
      calls.push(['active-clubs', id]);
      return [joinedClubId];
    },
    async findPageForRecipient(id, options) {
      calls.push(['list', id, options]);
      return [visible, joinedClubNotification, hiddenClubNotification];
    }
  });
  const service = createNotificationService(repository);

  const result = await service.listForRecipient({ recipientId });

  assert.equal(result.ok, true);
  assert.deepEqual(result.value, {
    notifications: [visible, joinedClubNotification],
    unreadCount: 1
  });
  assert.deepEqual(calls, [
    ['active-clubs', recipientId],
    ['list', recipientId, { skip: 0, limit: 40 }]
  ]);
});

test('applies validated pagination', async () => {
  const { repository, calls } = createRepository();
  const service = createNotificationService(repository);

  const result = await service.listForRecipient({
    recipientId,
    page: 3,
    limit: 10
  });

  assert.equal(result.ok, true);
  assert.deepEqual(calls[1], ['list', recipientId, { skip: 20, limit: 10 }]);
});

test('rejects invalid pagination', async () => {
  const { repository, calls } = createRepository();
  const service = createNotificationService(repository);

  const result = await service.listForRecipient({
    recipientId,
    page: 0,
    limit: 500
  });

  assert.deepEqual(result, { ok: false, code: 'invalid_pagination' });
  assert.deepEqual(calls, []);
});

test('marks a notification read only for the authenticated recipient', async () => {
  const readAt = new Date('2026-01-02T03:04:05.000Z');
  const notification = { _id: notificationId, isRead: true, readAt };
  const { repository, calls } = createRepository({
    async markReadForRecipient(id, targetId, timestamp) {
      calls.push(['mark-read', id, targetId, timestamp]);
      return notification;
    }
  });
  const service = createNotificationService(repository, { clock: () => readAt });

  const result = await service.markRead({ recipientId, notificationId });

  assert.deepEqual(result, { ok: true, value: notification });
  assert.deepEqual(calls, [['mark-read', recipientId, notificationId, readAt]]);
});

test('rejects unauthenticated operations before repository access', async () => {
  const { repository, calls } = createRepository();
  const service = createNotificationService(repository);

  const listResult = await service.listForRecipient({});
  const readResult = await service.markRead({ notificationId });
  const markAllResult = await service.markAllRead({});

  assert.deepEqual(listResult, { ok: false, code: 'unauthorized' });
  assert.deepEqual(readResult, { ok: false, code: 'unauthorized' });
  assert.deepEqual(markAllResult, { ok: false, code: 'unauthorized' });
  assert.deepEqual(calls, []);
});

test('rejects invalid notification IDs before repository access', async () => {
  const { repository, calls } = createRepository();
  const service = createNotificationService(repository);

  const result = await service.markRead({
    recipientId,
    notificationId: 'not-an-object-id'
  });

  assert.deepEqual(result, { ok: false, code: 'invalid_notification_id' });
  assert.deepEqual(calls, []);
});

test('returns not found when the recipient-scoped record does not exist', async () => {
  const { repository } = createRepository();
  const service = createNotificationService(repository);

  const result = await service.markRead({ recipientId, notificationId });

  assert.deepEqual(result, { ok: false, code: 'not_found' });
});

test('does not use a client-supplied recipient ID', async () => {
  const { repository, calls } = createRepository();
  const service = createNotificationService(repository);

  const result = await service.listForRecipient({
    recipientId,
    clientRecipientId: otherRecipientId
  });

  assert.equal(result.ok, true);
  assert.equal(calls[0][1], recipientId);
  assert.equal(calls[1][1], recipientId);
  assert.notEqual(calls[1][1], otherRecipientId);
});

test('marks all unread notifications for only the authenticated recipient', async () => {
  const readAt = new Date('2026-01-02T03:04:05.000Z');
  const { repository, calls } = createRepository({
    async markAllReadForRecipient(id, timestamp) {
      calls.push(['mark-all-read', id, timestamp]);
      return { modifiedCount: 2 };
    }
  });
  const service = createNotificationService(repository, { clock: () => readAt });

  const result = await service.markAllRead({ recipientId });

  assert.deepEqual(result, { ok: true });
  assert.deepEqual(calls, [['mark-all-read', recipientId, readAt]]);
});

test('maps repository failures to a safe storage error', async () => {
  const { repository } = createRepository({
    async findActiveClubIdsForRecipient() {
      throw new Error('internal database details');
    }
  });
  const service = createNotificationService(repository);

  const result = await service.listForRecipient({ recipientId });

  assert.deepEqual(result, { ok: false, code: 'storage_error' });
});
