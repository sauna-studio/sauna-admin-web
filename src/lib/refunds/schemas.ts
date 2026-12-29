import { z } from 'zod';
import type { components } from '#lib/api/schema.js';
import { currency, guid, instant, minor } from '#lib/staff/schemas.js';

type Schemas = components['schemas'];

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
		refundedAt: instant.optional()
	})
	// Any other combination could show an unfinished refund as finished.
	.refine(
		(item) =>
			(item.refundStatus === 'not_required') === (item.refundMinor === '0') &&
			(item.refundStatus === 'succeeded') === (item.refundedAt !== undefined) &&
			(item.refundStatus !== 'failed' || item.attention === 'failed') &&
			(item.attention !== 'delayed' || item.refundStatus === 'pending') &&
			BigInt(item.refundMinor) <= BigInt(item.totalMinor)
	) satisfies z.ZodType<Schemas['StaffCancellation']>;

export const refundPageSchema = z.strictObject({
	cancellations: z.array(refundSchema).max(50),
	next: z.strictObject({ after: guid, afterAcceptedAt: instant }).optional()
}) satisfies z.ZodType<Schemas['StaffCancellationPage']>;

export type Refund = z.infer<typeof refundSchema>;
export type Position = NonNullable<z.infer<typeof refundPageSchema>['next']>;
