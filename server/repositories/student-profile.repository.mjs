import { Achievement } from '../models/Achievement.mjs';
import { Connection } from '../models/Connection.mjs';
import { StudentProfile } from '../models/StudentProfile.mjs';
import { User } from '../models/User.mjs';
import { UserBlock } from '../models/UserBlock.mjs';

const publicUserFields =
  'name email role isVerified avatarColor avatarInitials avatarUrl academicProfile skills interest interests bio socialLinks profileCompleted privacy authProvider isSuspended';

const profileFields = new Set([
  'fullName',
  'profilePhotoUrl',
  'coverPhotoUrl',
  'university',
  'branch',
  'academicYear',
  'batch',
  'section',
  'semester',
  'introduction',
  'aboutMe',
  'interests',
  'personality',
  'technicalSkills',
  'careerGoals',
  'visibility'
]);

const socialPlatforms = new Set([
  'github',
  'linkedin',
  'leetcode',
  'portfolio',
  'instagram'
]);

function plainDocument(document) {
  if (!document) return null;
  return typeof document.toObject === 'function' ? document.toObject() : document;
}

function plainDocuments(documents) {
  return documents.map(plainDocument);
}

function buildProfileUpdate(userId, updates) {
  const set = { userId };

  for (const [key, value] of Object.entries(updates)) {
    if (key === 'socialLinks' || key === 'socialVisibility') {
      if (!value || typeof value !== 'object' || Array.isArray(value)) continue;
      for (const [platform, setting] of Object.entries(value)) {
        if (socialPlatforms.has(platform)) {
          set[`${key}.${platform}`] = setting;
        }
      }
      continue;
    }

    if (profileFields.has(key)) set[key] = value;
  }

  return { $set: set };
}

async function withTransaction(model, operation) {
  const session = await model.db.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      result = await operation(session);
    });
    return result;
  } finally {
    await session.endSession();
  }
}

export function createStudentProfileRepository({
  achievementModel = Achievement,
  connectionModel = Connection,
  studentProfileModel = StudentProfile,
  userModel = User,
  userBlockModel = UserBlock
} = {}) {
  return {
    async findProfileByUserId(userId) {
      const profile = await studentProfileModel.findOne({ userId }).exec();
      return plainDocument(profile);
    },

    async findAchievementsByUserId(userId) {
      const achievements = await achievementModel
        .find({ userId })
        .sort({ date: -1 })
        .exec();
      return plainDocuments(achievements);
    },

    async findPublicUserById(userId) {
      const user = await userModel
        .findById(userId)
        .select(publicUserFields)
        .exec();
      if (!user) return null;

      return {
        isSuspended: user.isSuspended,
        publicProfile: user.toPublicProfile(false)
      };
    },

    async hasAcceptedConnectionBetween(actorId, targetId) {
      const connection = await connectionModel
        .findOne({
          status: 'ACCEPTED',
          $or: [
            { requesterId: actorId, recipientId: targetId },
            { requesterId: targetId, recipientId: actorId }
          ]
        })
        .select('_id')
        .lean()
        .exec();
      return Boolean(connection);
    },

    async hasBlockBetween(actorId, targetId) {
      const block = await userBlockModel
        .findOne({
          $or: [
            { blockerId: actorId, blockedId: targetId },
            { blockerId: targetId, blockedId: actorId }
          ]
        })
        .select('_id')
        .lean()
        .exec();
      return Boolean(block);
    },

    async findVisibleAchievementsForUser(userId, { includeConnections }) {
      const visibleTo = includeConnections
        ? ['EVERYONE', 'CONNECTIONS']
        : ['EVERYONE'];
      const achievements = await achievementModel
        .find({
          userId,
          $or: [
            { visibility: { $in: visibleTo } },
            { visibility: { $exists: false } }
          ]
        })
        .sort({ date: -1 })
        .exec();
      return plainDocuments(achievements);
    },

    async completeOnboarding(userId, data) {
      return withTransaction(studentProfileModel, async (session) => {
        const user = await userModel
          .findByIdAndUpdate(
            userId,
            {
              $set: {
                name: data.fullName,
                profileCompleted: true,
                'academicProfile.university': data.university,
                'academicProfile.department': data.branch,
                'academicProfile.year': data.academicYear,
                'academicProfile.batch': data.batch,
                'academicProfile.section': data.section,
                'academicProfile.semester': data.semester
              }
            },
            { runValidators: true, session }
          )
          .exec();
        if (!user) return null;

        const profile = await studentProfileModel
          .findOneAndUpdate(
            { userId },
            {
              $set: {
                userId,
                fullName: data.fullName,
                university: data.university,
                branch: data.branch,
                academicYear: data.academicYear,
                batch: data.batch,
                section: data.section,
                semester: data.semester,
                introduction: data.introduction
              }
            },
            {
              upsert: true,
              new: true,
              runValidators: true,
              setDefaultsOnInsert: true,
              session
            }
          )
          .exec();
        if (!profile) throw new Error('Student profile upsert returned no document.');
        return plainDocument(profile);
      });
    },

    async updateProfileByUserId(userId, updates) {
      const updateProfile = (session) =>
        studentProfileModel
          .findOneAndUpdate(
            { userId },
            buildProfileUpdate(userId, updates),
            {
              upsert: true,
              new: true,
              runValidators: true,
              setDefaultsOnInsert: true,
              ...(session ? { session } : {})
            }
          )
          .exec();

      if (!updates.fullName) return plainDocument(await updateProfile());

      return withTransaction(studentProfileModel, async (session) => {
        const user = await userModel
          .findByIdAndUpdate(
            userId,
            { $set: { name: updates.fullName } },
            { runValidators: true, session }
          )
          .exec();
        if (!user) return null;

        const profile = await updateProfile(session);
        if (!profile) throw new Error('Student profile update returned no document.');
        return plainDocument(profile);
      });
    }
  };
}

export const studentProfileRepository = createStudentProfileRepository();
