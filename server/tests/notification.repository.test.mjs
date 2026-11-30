import assert from 'node:assert/strict';
import test from 'node:test';
import { createNotificationRepository } from '../repositories/notification.repository.mjs';

function createQuery(result) {
  const calls = {};
  const query = {
    select(value) {
      calls.select = value;
      return this;
    },
    lean() {
      calls.lean = true;
      return this;
    },
    sort(value) {
      calls.sort = value;
      return this;
    },
    skip(value) {
      calls.skip = value;
      return this;
    },
    limit(value) {
      calls.limit = value;
      return this;
    },
    exec() {
      return Promise.resolve(result);
    }
  };
  return { calls, query };
}

test('scopes every notification query and club membership lookup to the recipient', async () => {
  const recipientId = 'aaaaaaaaaaaaaaaaaaaaaaaa';
  const notificationId = 'bbbbbbbbbbbbbbbbbbbbbbbb';
  const clubId = 'cccccccccccccccccccccccc';
  const readAt = new Date('2026-01-02T03:04:05.000Z');
  const membershipQuery = createQuery([{ clubId }]);
  const listQuery = createQuery([]);
  const readQuery = createQuery({ _id: notificationId });
  const readAllQuery = createQuery({ modifiedCount: 1 });
  const calls = {};
  const notificationModel = {
    find(filter) {
      calls.findFilter = filter;
      return listQuery.query;
    },
    findOneAndUpdate(filter, update, options) {
      calls.read = { filter, update, options };
      return readQuery.query;
    },
    updateMany(filter, update, options) {
      calls.readAll = { filter, update, options };
      return readAllQuery.query;
    }
  };
  const clubMembershipModel = {
    find(filter) {
      calls.membershipFilter = filter;
      return membershipQuery.query;
    }
  };
  const repository = createNotificationRepository({
    notificationModel,
    clubMembershipModel
  });

  assert.deepEqual(await repository.findActiveClubIdsForRecipient(recipientId), [clubId]);
  await repository.findPageForRecipient(recipientId, { skip: 20, limit: 10 });
  await repository.markReadForRecipient(recipientId, notificationId, readAt);
  await repository.markAllReadForRecipient(recipientId, readAt);

  assert.deepEqual(calls.membershipFilter, {
    userId: recipientId,
    status: 'ACTIVE'
  });
  assert.equal(membershipQuery.calls.select, 'clubId');
  assert.equal(membershipQuery.calls.lean, true);
  assert.deepEqual(calls.findFilter, { recipientId });
  assert.deepEqual(listQuery.calls, {
    sort: { createdAt: -1 },
    skip: 20,
    limit: 10
  });
  assert.deepEqual(calls.read, {
    filter: { _id: notificationId, recipientId },
    update: { $set: { isRead: true, readAt } },
    options: { new: true, runValidators: true }
  });
  assert.deepEqual(calls.readAll, {
    filter: { recipientId, isRead: false },
    update: { $set: { isRead: true, readAt } },
    options: { runValidators: true }
  });
});
