import { notificationRepository } from '../repositories/notification.repository.mjs';
import {
  notificationIdParamsSchema,
  notificationListQuerySchema,
  notificationRecipientIdSchema
} from '../validation/notification.schemas.mjs';

function recipientIdFrom(value) {
  const candidate =
    typeof value === 'string' ? value : value?.toString?.();
  const result = notificationRecipientIdSchema.safeParse(candidate);
  return result.success ? result.data : null;
}

function failure(code) {
  return { ok: false, code };
}

export function createNotificationService(
  repository = notificationRepository,
  { clock = () => new Date() } = {}
) {
  return {
    async listForRecipient({ recipientId, page, limit } = {}) {
      const authenticatedRecipientId = recipientIdFrom(recipientId);
      if (!authenticatedRecipientId) return failure('unauthorized');

      const pagination = notificationListQuerySchema.safeParse({ page, limit });
      if (!pagination.success) return failure('invalid_pagination');

      const { page: currentPage, limit: pageSize } = pagination.data;
      const skip = (currentPage - 1) * pageSize;

      try {
        const [activeClubIds, rawNotifications] = await Promise.all([
          repository.findActiveClubIdsForRecipient(authenticatedRecipientId),
          repository.findPageForRecipient(authenticatedRecipientId, {
            skip,
            limit: pageSize
          })
        ]);
        const activeClubIdSet = new Set(activeClubIds);
        const notifications = rawNotifications.filter((notification) => {
          if (notification.kind === 'club' && notification.clubId) {
            return activeClubIdSet.has(notification.clubId.toString());
          }
          return true;
        });

        return {
          ok: true,
          value: {
            notifications,
            unreadCount: notifications.filter((notification) => !notification.isRead)
              .length
          }
        };
      } catch {
        return failure('storage_error');
      }
    },

    async markRead({ recipientId, notificationId } = {}) {
      const authenticatedRecipientId = recipientIdFrom(recipientId);
      if (!authenticatedRecipientId) return failure('unauthorized');

      const parsedId = notificationIdParamsSchema.safeParse({ id: notificationId });
      if (!parsedId.success) return failure('invalid_notification_id');

      try {
        const notification = await repository.markReadForRecipient(
          authenticatedRecipientId,
          parsedId.data.id,
          clock()
        );
        if (!notification) return failure('not_found');
        return { ok: true, value: notification };
      } catch {
        return failure('storage_error');
      }
    },

    async markAllRead({ recipientId } = {}) {
      const authenticatedRecipientId = recipientIdFrom(recipientId);
      if (!authenticatedRecipientId) return failure('unauthorized');

      try {
        await repository.markAllReadForRecipient(authenticatedRecipientId, clock());
        return { ok: true };
      } catch {
        return failure('storage_error');
      }
    }
  };
}

export const notificationService = createNotificationService();
