import { z } from 'zod';

const objectIdSchema = z.string().regex(/^[0-9a-fA-F]{24}$/);

function paginationValue(defaultValue, maximum) {
  const integer = z
    .union([
      z.number().int(),
      z.string().regex(/^[0-9]+$/).transform(Number)
    ])
    .pipe(z.number().int().min(1).max(maximum));

  return z.preprocess(
    (value) => (value === undefined ? defaultValue : value),
    integer
  );
}

export const notificationListQuerySchema = z.object({
  page: paginationValue(1, 1_000_000),
  limit: paginationValue(40, 40)
});

export const notificationIdParamsSchema = z.object({
  id: objectIdSchema
});

export const notificationRecipientIdSchema = objectIdSchema;
