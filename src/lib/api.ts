// Shared answers for the API routes: a failure inside RADAR is logged where it happened, and the client gets a plain
// message, because a database or provider error names tables, columns and constraints.

import { NextResponse } from 'next/server';
import { z } from 'zod';
import { log } from '@/lib/log';

export const SERVER_ERROR = 'Something went wrong on our side. Try again in a minute.';

/** Log a failure inside RADAR with where it happened; answer 500 without its internals. */
export function serverError(where: string, err: unknown): NextResponse {
  const detail = err instanceof Error ? err.message : ((err as { message?: unknown } | null)?.message ?? err);
  log('error', where, String(detail));
  return NextResponse.json({ error: SERVER_ERROR }, { status: 500 });
}

/**
 * The request body, checked against a schema. A body that is not JSON or does not fit answers 400 with the first
 * thing wrong, so a route never works on a shape it did not expect.
 */
/**
 * The JSON body when it is an object whose listed fields have these types (each optional, extra fields kept), else
 * null. For routes that check each field's meaning themselves.
 */
export async function bodyOf<T extends z.ZodRawShape>(req: Request, shape: T) {
  const r = z
    .object(shape)
    .partial()
    .passthrough()
    .safeParse(await req.json().catch(() => null));
  return r.success ? r.data : null;
}

export async function readBody<S extends z.ZodType>(
  req: Request,
  schema: S,
): Promise<{ data: z.infer<S>; bad?: undefined } | { data?: undefined; bad: NextResponse }> {
  const parsed = schema.safeParse(await req.json().catch(() => undefined));
  if (parsed.success) return { data: parsed.data };
  const issue = parsed.error.issues[0];
  const where = issue?.path.join('.');
  return {
    bad: NextResponse.json(
      { error: (where ? where + ': ' : '') + (issue?.message || 'Invalid request') },
      { status: 400 },
    ),
  };
}
