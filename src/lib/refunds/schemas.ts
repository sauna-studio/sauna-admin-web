import { z } from 'zod';
import type { components } from '#lib/api/schema.js';
import { currency, guid, instant, minor } from '#lib/staff/schemas.js';

type Schemas = components['schemas'];

export const problem = z.enum([
	'conflict',
	'delayed',
	'dispute',
	'duplicate',
	'failed',
	'other_payment',
	'other_refund'
]);
const problems = z
	.array(problem)
	.max(7)
	.refine((found) => new Set(found).size === found.length);
const outcomes = ['refunded_in_stripe', 'refunded_otherwise', 'not_needed'] as const;

export const refundSchema = z
	.strictObject({
		reservationID: guid,
		acceptedAt: instant,
		acceptedBy: z.enum(['customer', 'facility']),
		firstUseAt: instant,
		paidAt: instant,
		currency,
		totalMinor: minor,
		refundMinor: minor,
		refundStatus: z.enum(['not_required', 'pending', 'succeeded', 'failed']),
		attention: z.enum(['failed', 'dispute', 'needs_review', 'delayed']).optional(),
		refundedAt: instant.optional(),
		problems,
		revision: z.int().min(0).max(1000),
		seats: z.enum(['held', 'releasing', 'released']),
		resolution: z
			.strictObject({
				outcome: z.enum(outcomes),
				covered: z.boolean(),
				recordedAt: instant,
				recordedBy: guid,
				recordedByName: z.string().min(1).optional()
			})
			.optional()
	})
	// Any other combination could show an unfinished refund as finished.
	.refine(
		(item) =>
			(item.refundStatus === 'not_required') === (item.refundMinor === '0') &&
			(item.refundStatus === 'succeeded') === (item.refundedAt !== undefined) &&
			(item.refundStatus !== 'failed' || item.attention === 'failed') &&
			(item.attention !== 'delayed' || item.refundStatus === 'pending') &&
			(item.attention === undefined) === !item.problems.length &&
			(item.attention === 'delayed') === item.problems.includes('delayed') &&
			(!item.resolution || item.revision > 0) &&
			BigInt(item.refundMinor) <= BigInt(item.totalMinor)
	) satisfies z.ZodType<Schemas['StaffCancellation']>;

export const refundPageSchema = z.strictObject({
	cancellations: z.array(refundSchema).max(50),
	next: z.strictObject({ after: guid, afterAcceptedAt: instant }).optional()
}) satisfies z.ZodType<Schemas['StaffCancellationPage']>;

export const resolutionSchema = z.strictObject({
	reservationID: guid,
	expectedRevision: z.int().min(0).max(999),
	problems,
	outcome: z.enum([...outcomes, 'reopened'])
}) satisfies z.ZodType<Schemas['StaffRefundResolutionRequest']>;
export const resolutionReceiptSchema = z.strictObject({
	revision: z.int().min(1).max(1000),
	recordedAt: instant
}) satisfies z.ZodType<Schemas['StaffRefundResolutionReceipt']>;

export const seatReleaseSchema = z.strictObject({
	reservationID: guid,
	expectedRevision: z.int().min(0).max(1000)
}) satisfies z.ZodType<Schemas['StaffSeatReleaseRequest']>;
export const seatReleaseReceiptSchema = z.strictObject({
	decidedAt: instant
}) satisfies z.ZodType<Schemas['StaffSeatReleaseReceipt']>;

export type SeatRelease = z.infer<typeof seatReleaseSchema>;
export type Resolution = z.infer<typeof resolutionSchema>;
export type Refund = z.infer<typeof refundSchema>;
export type Position = NonNullable<z.infer<typeof refundPageSchema>['next']>;
