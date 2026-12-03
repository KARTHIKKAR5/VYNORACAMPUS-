import mongoose from 'mongoose';

const StudentProfileSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true, index: true },
    fullName: { type: String, required: true },
    university: { type: String, default: 'SR University' },
    branch: { type: String, default: '' },
    academicYear: { type: String, default: '' },
    batch: { type: String, default: '' },
    section: { type: String, default: '' },
    semester: { type: String, default: '' },
    introduction: { type: String, default: '' },
    coverPhotoUrl: { type: String, default: '' },
    profilePhotoUrl: { type: String, default: '' },
    aboutMe: { type: String, default: '', trim: true },
    interests: [{ type: String, trim: true }],
    personality: [{ type: String, trim: true }],
    technicalSkills: [{
      name: { type: String, trim: true },
      proficiency: { type: String, enum: ['Beginner', 'Intermediate', 'Advanced'], default: 'Beginner' }
    }],
    careerGoals: { type: String, default: '', trim: true },
    socialLinks: {
      github: { type: String, default: '', trim: true },
      linkedin: { type: String, default: '', trim: true },
      leetcode: { type: String, default: '', trim: true },
      portfolio: { type: String, default: '', trim: true },
      instagram: { type: String, default: '', trim: true }
    },
    socialVisibility: {
      github: { type: String, enum: ['EVERYONE', 'CONNECTIONS', 'SELF'], default: 'EVERYONE' },
      linkedin: { type: String, enum: ['EVERYONE', 'CONNECTIONS', 'SELF'], default: 'EVERYONE' },
      leetcode: { type: String, enum: ['EVERYONE', 'CONNECTIONS', 'SELF'], default: 'EVERYONE' },
      portfolio: { type: String, enum: ['EVERYONE', 'CONNECTIONS', 'SELF'], default: 'EVERYONE' },
      instagram: { type: String, enum: ['EVERYONE', 'CONNECTIONS', 'SELF'], default: 'SELF' }
    },
    visibility: { type: String, enum: ['PUBLIC', 'CAMPUS', 'CONNECTIONS'], default: 'CAMPUS' }
  },
  { timestamps: true }
);

export const StudentProfile =
  mongoose.models.StudentProfile ||
  mongoose.model('StudentProfile', StudentProfileSchema);