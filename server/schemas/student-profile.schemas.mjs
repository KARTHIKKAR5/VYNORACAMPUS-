import { z } from 'zod';

const objectIdSchema = z.string().regex(/^[0-9a-fA-F]{24}$/);

function boundedText(maximum, fallback = '') {
  return z
    .string()
    .trim()
    .max(maximum)
    .transform((value) => value || fallback)
    .default(fallback);
}

function httpUrlOrEmpty() {
  return z
    .string()
    .trim()
    .max(2048)
    .refine((value) => {
      if (!value) return true;
      try {
        const url = new URL(value);
        return ['http:', 'https:'].includes(url.protocol) && Boolean(url.hostname);
      } catch {
        return false;
      }
    }, 'Expected an HTTP or HTTPS URL.');
}

const socialPlatforms = [
  'github',
  'linkedin',
  'leetcode',
  'portfolio',
  'instagram'
];

const socialLinksSchema = z.object(
  Object.fromEntries(socialPlatforms.map((platform) => [platform, httpUrlOrEmpty()]))
).partial();

const socialVisibilitySchema = z.object(
  Object.fromEntries(
    socialPlatforms.map((platform) => [
      platform,
      z.enum(['EVERYONE', 'CONNECTIONS', 'SELF'])
    ])
  )
).partial();

const textList = (maximumItems, maximumLength) =>
  z
    .array(z.string().trim().max(maximumLength))
    .max(maximumItems)
    .transform((items) => items.filter(Boolean));

const technicalSkillSchema = z.object({
  name: z.string().trim().min(1).max(100),
  proficiency: z.enum(['Beginner', 'Intermediate', 'Advanced']).default('Beginner')
});

export const studentProfileIdParamsSchema = z.object({
  id: objectIdSchema
});

export const studentProfileUserIdSchema = objectIdSchema;

export const studentProfileOnboardingSchema = z.object({
  fullName: z.string().trim().min(1).max(120),
  university: boundedText(160, 'SR University'),
  branch: boundedText(160),
  academicYear: boundedText(80),
  batch: boundedText(80),
  section: boundedText(80),
  semester: boundedText(80),
  introduction: boundedText(1200)
});

export const studentProfileUpdateSchema = z.object({
  fullName: z.string().trim().min(1).max(120).optional(),
  profilePhotoUrl: z.string().trim().max(2_000_000).optional(),
  coverPhotoUrl: z.string().trim().max(2_000_000).optional(),
  university: z.string().trim().min(1).max(160).optional(),
  branch: z.string().trim().max(160).optional(),
  academicYear: z.string().trim().max(80).optional(),
  batch: z.string().trim().max(80).optional(),
  section: z.string().trim().max(80).optional(),
  semester: z.string().trim().max(80).optional(),
  introduction: z.string().trim().max(1200).optional(),
  aboutMe: z.string().trim().max(4000).optional(),
  interests: textList(40, 100).optional(),
  personality: textList(40, 100).optional(),
  technicalSkills: z.array(technicalSkillSchema).max(50).optional(),
  careerGoals: z.string().trim().max(2000).optional(),
  socialLinks: socialLinksSchema.optional(),
  socialVisibility: socialVisibilitySchema.optional(),
  visibility: z.enum(['PUBLIC', 'CAMPUS', 'CONNECTIONS']).optional()
});
