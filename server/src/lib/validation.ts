import { z } from 'zod';
import { AppError } from './errors';

/** Validate request input against a schema; throws a 400 with per-field details. */
export function parse<T>(schema: z.ZodType<T>, data: unknown): T {
  const result = schema.safeParse(data ?? {});
  if (!result.success) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      'Invalid request',
      result.error.issues.map(i => ({ path: i.path.join('.'), message: i.message })),
    );
  }
  return result.data;
}
