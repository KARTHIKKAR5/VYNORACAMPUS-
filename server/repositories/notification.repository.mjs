import { ClubMembership } from '../models/ClubMembership.mjs';
import { Notification } from '../models/Notification.mjs';

export function createNotificationRepository({
  notificationModel = Notification,
  clubMembershipModel = ClubMembership
} = {}) {
  return {
    async findActiveClubIdsForRecipient(recipientId) {
      const memberships = await clubMembershipModel
        .find({ userId: recipientId, status: 'ACTIVE' })
        .select('clubId')
        .lean()
        .exec();

      return memberships.map(({ clubId }) => clubId.toString());
    },

    async findPageForRecipient(recipientId, { skip, limit }) {
      return notificationModel
        .find({ recipientId })
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .exec();
    },

    async markReadForRecipient(recipientId, notificationId, readAt) {
      return notificationModel
        .findOneAndUpdate(
          { _id: notificationId, recipientId },
          { $set: { isRead: true, readAt } },
          { new: true, runValidators: true }
        )
        .exec();
    },

    async markAllReadForRecipient(recipientId, readAt) {
      return notificationModel
        .updateMany(
          { recipientId, isRead: false },
          { $set: { isRead: true, readAt } },
          { runValidators: true }
        )
        .exec();
    }
  };
}

export const notificationRepository = createNotificationRepository();
