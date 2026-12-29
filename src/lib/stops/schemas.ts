import { z } from 'zod';
import type { components } from '#lib/api/schema.js';
import { currency, guid, instant, minor } from '#lib/staff/schemas.js';

type Schemas = components['schemas'];
const minute = z
	.string()
	.regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00Z$/)
	.pipe(z.iso.datetime());
const reason = z.enum(['maintenance', 'flood', 'weather', 'other']);

export const resourcePageSchema = z.strictObject({
	resources: z
		.array(
			z.strictObject({
				id: guid,
				kind: z.enum(['sauna', 'tent']),
				name: z.string().min(1),
				capacity: z.int().positive(),
				enabled: z.boolean()
			})
		)
		.max(100),
	next: guid.optional()
}) satisfies z.ZodType<Schemas['FacilityResourcePage']>;

export const stopRequestSchema = z
	.strictObject({
		scope: z.enum(['resource', 'facility']),
		resourceID: guid.optional(),
		startsAt: minute,
		endsAt: minute,
		reason
	})
	.refine((stop) => (stop.scope === 'resource') === (stop.resourceID !== undefined))
	.refine((stop) => stop.startsAt < stop.endsAt) satisfies z.ZodType<
	Schemas['InventoryBlockRequest']
>;

export const stopSchema = z
	.strictObject({
		id: guid,
		facilityID: guid,
		scope: z.enum(['resource', 'facility']),
		resourceID: guid.optional(),
		startsAt: instant,
		endsAt: instant,
		registration: z.strictObject({ reason, recordedAt: instant }).optional(),
		release: z.strictObject({ releasedAt: instant, recordedAt: instant.optional() }).optional()
	})
	.refine(
		(stop) => (stop.scope === 'resource') === (stop.resourceID !== undefined)
	) satisfies z.ZodType<Schemas['InventoryBlock']>;

export const stopPageSchema = z.strictObject({
	blocks: z.array(stopSchema).max(100),
	next: guid.optional()
}) satisfies z.ZodType<Schemas['InventoryBlockPage']>;

export const affectedPageSchema = z.strictObject({
	bookings: z
		.array(
			z.strictObject({
				id: guid,
				hold: z
					.strictObject({
						id: guid,
						state: z.enum(['held', 'pending_payment', 'confirmed', 'expired', 'cancelled'])
					})
					.optional(),
				reservation: z
					.strictObject({
						id: guid,
						status: z.enum(['draft', 'pending_payment', 'confirmed', 'cancelled', 'expired'])
					})
					.optional(),
				expiresAt: instant.optional(),
				expired: z.boolean(),
				allocations: z
					.array(
						z.strictObject({
							productID: guid,
							productKind: z.enum(['private_sauna', 'shared_sauna', 'day_tent', 'overnight_tent']),
							resourceID: guid,
							startsAt: instant,
							endsAt: instant,
							count: z.int().positive()
						})
					)
					.min(1)
			})
		)
		.max(100),
	next: guid.optional()
}) satisfies z.ZodType<Schemas['AffectedBookingPage']>;

export const bookingSchema = z.strictObject({ reservationID: guid }) satisfies z.ZodType<
	Schemas['CancellationPreviewRequest']
>;

export const bookingStateSchema = z
	.strictObject({
		state: z.enum([
			'available',
			'accepted',
			'unpaid',
			'inactive',
			'started',
			'own_booking',
			'needs_review'
		]),
		currency,
		totalMinor: minor,
		refundMinor: minor.optional(),
		firstUseAt: instant.optional(),
		uncoveredAllocations: z.int().min(0).optional(),
		acceptedAt: instant.optional(),
		acceptedBy: z.enum(['customer', 'facility']).optional()
	})
	.refine((booking) => {
		const available = booking.state === 'available';
		const accepted = booking.state === 'accepted';
		return (
			(booking.uncoveredAllocations !== undefined) === available &&
			(booking.acceptedAt !== undefined) === accepted &&
			(booking.acceptedBy !== undefined) === accepted &&
			(booking.refundMinor !== undefined) === (available || accepted) &&
			// The facility returns the whole payment. A partial amount would mislead the person.
			(!(available || booking.acceptedBy === 'facility') ||
				(booking.refundMinor === booking.totalMinor && booking.totalMinor !== '0'))
		);
	}) satisfies z.ZodType<Schemas['FacilityCancellationPreview']>;

export const cancelRequestSchema = z.strictObject({
	reservationID: guid,
	reason,
	currency,
	refundMinor: minor.refine((value) => value !== '0')
}) satisfies z.ZodType<Schemas['FacilityCancellationRequest']>;

export const cancelReceiptSchema = z.strictObject({
	currency,
	refundMinor: minor,
	reason,
	acceptedAt: instant
}) satisfies z.ZodType<Schemas['FacilityCancellationReceipt']>;

export type BookingState = z.infer<typeof bookingStateSchema>;
export type CancelRequest = z.infer<typeof cancelRequestSchema>;
export type CancelReceipt = z.infer<typeof cancelReceiptSchema>;
export type Resource = z.infer<typeof resourcePageSchema>['resources'][number];
export type Stop = z.infer<typeof stopSchema>;
export type StopRequest = z.infer<typeof stopRequestSchema>;
export type AffectedBooking = z.infer<typeof affectedPageSchema>['bookings'][number];
