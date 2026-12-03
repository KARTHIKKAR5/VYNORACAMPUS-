import mongoose from 'mongoose';

const PersonalTimetableEntrySchema = new mongoose.Schema(
  {
    day: { type: String, required: true },
    subject: { type: String, required: true },
    subjectCode: { type: String, default: '' },
    startTime: { type: String, required: true },
    endTime: { type: String, required: true },
    classroom: { type: String, default: '' },
    faculty: { type: String, default: '' }
  },
  { timestamps: true }
);

const PersonalTimetableSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    classes: [PersonalTimetableEntrySchema]
  },
  { timestamps: true }
);

export const PersonalTimetable =
  mongoose.models.PersonalTimetable ||
  mongoose.model('PersonalTimetable', PersonalTimetableSchema);