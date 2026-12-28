import { z } from 'zod';
import type { components } from '#lib/api/schema.js';
import { currency, instant, minor, productKind, revision } from '#lib/staff/schemas.js';

type Schemas = components['schemas'];
const count = z.int().min(1).max(2_147_483_647);
const nights = z.int().min(0).max(2_147_483_647);
const conditions = z
	.strictObject({
		capacity: count,
		minimumDurationMinutes: count,
		maximumDurationMinutes: count,
		minimumNights: nights,
		maximumNights: nights
	})
	.refine(
		(value) =>
			value.minimumDurationMinutes <= value.maximumDurationMinutes &&
			value.minimumNights <= value.maximumNights
	) satisfies z.ZodType<Schemas['ProductLimits']>;
const sale = z.strictObject({
	unitPriceMinor: minor,
	priceRevision: revision,
	scheduleRevision: revision
}) satisfies z.ZodType<Schemas['ProductSale']>;
const values = z.strictObject({
	name: z.string().min(1),
	published: z.boolean(),
	conditions: conditions.optional()
}) satisfies z.ZodType<Schemas['ProductSettingsValues']>;

export const settingsSchema = z
	.strictObject({
		...values.shape,
		kind: productKind,
		revision,
		matchesHistory: z.boolean().optional(),
		currency,
		sale
	})
	.refine(
		(settings) => (settings.revision === 0) === (settings.matchesHistory === undefined)
	) satisfies z.ZodType<Schemas['ProductSettings']>;

export const settingsRequestSchema = z
	.strictObject({
		expectedRevision: revision.max(2_147_483_646),
		name: z
			.string()
			.refine((name) => name.length > 0 && Array.from(name).length <= 200)
			.optional(),
		conditions: conditions.optional(),
		published: z.boolean().optional(),
		expectedSale: sale.optional()
	})
	.refine(
		(request) =>
			(request.name !== undefined ||
				request.conditions !== undefined ||
				request.published !== undefined) &&
			(request.published === true) === (request.expectedSale !== undefined)
	) satisfies z.ZodType<Schemas['ProductSettingsRequest']>;

export const settingsChangePageSchema = z.strictObject({
	changes: z
		.array(
			z.strictObject({
				revision: revision.min(1),
				recordedAt: instant,
				previous: values,
				current: values,
				followsPrevious: z.boolean()
			})
		)
		.max(100),
	next: revision.min(1).optional()
}) satisfies z.ZodType<Schemas['ProductSettingsChangePage']>;

export type Conditions = z.infer<typeof conditions>;
export type SettingsValues = z.infer<typeof values>;
export type Settings = z.infer<typeof settingsSchema>;
export type SettingsRequest = z.infer<typeof settingsRequestSchema>;
export type SettingsChange = z.infer<typeof settingsChangePageSchema>['changes'][number];
