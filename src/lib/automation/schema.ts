import { z } from 'zod';
import { CONDITION_CHECKS, TRIGGERS } from '@/models/Automation';

/** What the journey builder submits. Validated on the server before anything is saved. */
const id = z.string().trim().min(1).max(40);
const param = z.string().max(300);

export const stepSchema = z.discriminatedUnion('kind', [
  z.object({ id, kind: z.literal('wait'), minutes: z.number().int().min(1, 'A wait must be at least a minute').max(90 * 1440, 'Waits are capped at 90 days') }),
  z.object({
    id, kind: z.literal('message'), channel: z.literal('whatsapp'),
    template: z.string().trim().max(200), language: z.string().trim().max(20).optional(),
    params: z.array(param).max(20).default([]),
    buttonUrl: z.string().trim().max(300).optional(),
    discountCode: z.string().trim().max(40).regex(/^(auto:\d{1,2}|[A-Za-z0-9_-]*)$/, 'Discount codes are letters, numbers, - and _').optional(),
  }),
  z.object({
    id, kind: z.literal('condition'), check: z.enum(CONDITION_CHECKS),
    value: z.union([z.string().max(40), z.number()]).optional(),
    expect: z.boolean().optional(),
    ifFalse: z.enum(['exit', 'skip', 'continue']),
  }),
  z.object({ id, kind: z.literal('tag_order'), tag: z.string().trim().min(1, 'Enter a tag').max(40).regex(/^[^,]+$/, 'One tag, no commas') }),
  z.object({ id, kind: z.literal('exit') }),
]);

export const journeySchema = z.object({
  name: z.string().trim().min(1, 'Name the journey').max(80),
  trigger: z.object({
    type: z.enum(TRIGGERS),
    config: z.object({
      tier: z.string().max(40).optional(),
      days: z.number().int().min(1).max(365).optional(),
      minValue: z.number().min(0).max(10_000_000).optional(),
      requireFulfilled: z.boolean().optional(),
      onlyIfNoReorder: z.boolean().optional(),
      firstOrderOnly: z.boolean().optional(),
    }).default({}),
  }),
  steps: z.array(stepSchema).max(30, 'At most 30 steps'),
  exitOnOrder: z.boolean(),
  holdout: z.number().min(0).max(0.5),
});

export type JourneyInput = z.input<typeof journeySchema>;

export function firstIssue(err: z.ZodError): string {
  const i = err.issues[0];
  if (!i) return 'Invalid journey';
  const where = i.path.length ? i.path.map((p) => (typeof p === 'number' ? `#${p + 1}` : String(p))).join(' ') : '';
  return where ? `${i.message} (${where})` : i.message;
}
