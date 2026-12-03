import { studentProfileRepository } from '../repositories/student-profile.repository.mjs';
import {
  studentProfileIdParamsSchema,
  studentProfileOnboardingSchema,
  studentProfileUpdateSchema,
  studentProfileUserIdSchema
} from '../schemas/student-profile.schemas.mjs';

function userIdFrom(value) {
  const candidate = typeof value === 'string' ? value : value?.toString?.();
  const result = studentProfileUserIdSchema.safeParse(candidate);
  return result.success ? result.data : null;
}

function failure(code) {
  return { ok: false, code };
}

function storageFailure(operation, error) {
  console.error(
    `[StudentProfileService] ${operation} failed`,
    error?.name || 'Unknown error'
  );
  return failure('storage_error');
}

export function createStudentProfileService(repository = studentProfileRepository) {
  return {
    async completeOnboarding({ userId, data } = {}) {
      const ownerId = userIdFrom(userId);
      if (!ownerId) return failure('unauthorized');

      const parsed = studentProfileOnboardingSchema.safeParse(data);
      if (!parsed.success) return failure('invalid_input');

      try {
        const profile = await repository.upsertOnboardingProfile(ownerId, parsed.data);
        if (!profile) return failure('storage_error');
        const userUpdated = await repository.updateUserFromOnboarding(
          ownerId,
          parsed.data
        );
        if (!userUpdated) return failure('storage_error');
        return { ok: true, value: { onboardingCompleted: true } };
      } catch (error) {
        return storageFailure('completeOnboarding', error);
      }
    },

    async getOwnProfile({ userId } = {}) {
      const ownerId = userIdFrom(userId);
      if (!ownerId) return failure('unauthorized');

      try {
        const [profile, achievements] = await Promise.all([
          repository.findProfileByUserId(ownerId),
          repository.findAchievementsByUserId(ownerId)
        ]);
        return { ok: true, value: { profile, achievements } };
      } catch (error) {
        return storageFailure('getOwnProfile', error);
      }
    },

    async getProfileById({ actorId, targetId } = {}) {
      const viewerId = userIdFrom(actorId);
      if (!viewerId) return failure('unauthorized');

      const parsedTarget = studentProfileIdParamsSchema.safeParse({ id: targetId });
      if (!parsedTarget.success) return failure('invalid_target_id');
      const profileOwnerId = parsedTarget.data.id;

      try {
        const target = await repository.findPublicUserById(profileOwnerId);
        if (!target || target.isSuspended) return failure('not_found');

        const profile = await repository.findProfileByUserId(profileOwnerId);
        if (!profile) return failure('not_found');

        const isOwner = viewerId === profileOwnerId;
        if (!isOwner && profile.visibility === 'SELF') {
          return failure('private_profile');
        }

        let connected = false;
        let connectionChecked = false;
        if (!isOwner && profile.visibility === 'CONNECTIONS') {
          connectionChecked = true;
          connected = await repository.hasAcceptedConnectionBetween(
            viewerId,
            profileOwnerId
          );
          if (!connected) return failure('connections_only');
        }

        if (await repository.hasBlockBetween(viewerId, profileOwnerId)) {
          return failure('unavailable');
        }

        if (!isOwner && !connectionChecked) {
          connected = await repository.hasAcceptedConnectionBetween(
            viewerId,
            profileOwnerId
          );
        }

        const publicProfile = {
          ...profile,
          socialLinks: { ...(profile.socialLinks || {}) }
        };
        if (!isOwner) {
          for (const [platform, visibility] of Object.entries(
            profile.socialVisibility || {}
          )) {
            if (visibility === 'SELF' || (visibility === 'CONNECTIONS' && !connected)) {
              publicProfile.socialLinks[platform] = '';
            }
          }
        }
        delete publicProfile.userId;

        const achievements = await repository.findVisibleAchievementsForUser(
          profileOwnerId,
          { includeConnections: isOwner || connected }
        );

        return {
          ok: true,
          value: {
            profile: publicProfile,
            achievements,
            student: target.publicProfile
          }
        };
      } catch (error) {
        return storageFailure('getProfileById', error);
      }
    },

    async updateOwnProfile({ userId, data } = {}) {
      const ownerId = userIdFrom(userId);
      if (!ownerId) return failure('unauthorized');

      const parsed = studentProfileUpdateSchema.safeParse(data);
      if (!parsed.success || Object.keys(parsed.data || {}).length === 0) {
        return failure('invalid_input');
      }

      try {
        const profile = await repository.updateProfileByUserId(ownerId, parsed.data);
        if (!profile) return failure('not_found');
        if (
          parsed.data.fullName &&
          !(await repository.updateUserName(ownerId, parsed.data.fullName))
        ) {
          return failure('storage_error');
        }
        return { ok: true, value: profile };
      } catch (error) {
        return storageFailure('updateOwnProfile', error);
      }
    }
  };
}

export const studentProfileService = createStudentProfileService();
