import { z } from 'zod';
import {
  attemptsVerificationBypass,
  sanitise,
  unsafeOutput,
} from '../ai/guardrails.js';

export const actionId = z.string().regex(/^[A-Za-z0-9_-]{1,80}$/);
const safeText = z
  .string()
  .trim()
  .min(1)
  .max(300)
  .refine(
    (value) =>
      !/\p{Cc}/u.test(value) &&
      !unsafeOutput(value) &&
      !attemptsVerificationBypass(value),
  );

export const replacementName = 'create_replacement_order';
export const replacementPayload = z.strictObject({
  order_id: actionId,
  sku: z.string().regex(/^[A-Za-z0-9_.-]{1,100}$/),
  reason: safeText,
  idempotency_key: z
    .string()
    .regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{7,99}$/)
    .refine((value) => sanitise(value) === value),
});

export const actionRequest = z.strictObject({
  ticket_id: actionId,
  tool_name: actionId,
  payload: replacementPayload,
  draft_id: actionId.optional(),
});

const reviewReason = z
  .string()
  .trim()
  .min(1)
  .max(300)
  .transform((value) => value.replace(/\r\n/g, '\n'))
  .refine(
    (value) =>
      !/\p{Cc}/u.test(value.replaceAll('\n', '')) &&
      !unsafeOutput(value) &&
      !attemptsVerificationBypass(value),
  );
export const reviewRequest = z.strictObject({
  reason: reviewReason.optional(),
});
export const emptyRequest = z.strictObject({});

export type ActionRequest = z.infer<typeof actionRequest>;
export type ReplacementPayload = z.infer<typeof replacementPayload>;
