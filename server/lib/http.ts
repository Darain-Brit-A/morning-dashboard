import type { Request } from 'express';
import { z } from 'zod';

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function parse<T extends z.ZodType>(schema: T, value: unknown): z.infer<T> {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  const issue = result.error.issues[0]!;
  const field = issue.path.join('.');
  throw new HttpError(422, field ? `${field}: ${issue.message}` : issue.message);
}

export function idParam(req: Request): number {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) throw new HttpError(404, 'Not found');
  return id;
}

export const instant = z.iso.datetime({ offset: true }).transform((v) => new Date(v).toISOString());
export const day = z.iso.date();
export const text = (max: number) => z.string().trim().min(1, 'Required').max(max);
