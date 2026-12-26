import { z } from 'zod';
import type { components } from '#lib/api/schema.js';
import { instant, revision } from '#lib/staff/schemas.js';

type Schemas = components['schemas'];
export const maximumMinor = 1_000_000_000n;
const maximumStored = 9_223_372_036_854_775_807n;
const minor = z
	.string()
	.regex(/^(0|[1-9][0-9]{0,18})$/)
	.refine((value) => BigInt(value) <= maximumStored);
const currency = z.string().regex(/^[A-Z]{3}$/);

export const priceSchema = z
	.strictObject({
		currency,
		unitPriceMinor: minor,
		revision,
		matchesHistory: z.boolean().optional()
	})
	.refine(
		(price) => (price.revision === 0) === (price.matchesHistory === undefined)
	) satisfies z.ZodType<Schemas['ProductPrice']>;

export const priceRequestSchema = z.strictObject({
	unitPriceMinor: minor.refine((value) => BigInt(value) <= maximumMinor),
	expectedUnitPriceMinor: minor,
	expectedRevision: revision.max(2_147_483_646)
}) satisfies z.ZodType<Schemas['ProductPriceRequest']>;

export const priceChangePageSchema = z.strictObject({
	changes: z
		.array(
			z.strictObject({
				revision: revision.min(1),
				currency,
				previousMinor: minor,
				priceMinor: minor,
				recordedAt: instant,
				followsPrevious: z.boolean()
			})
		)
		.max(100),
	next: revision.min(1).optional()
}) satisfies z.ZodType<Schemas['ProductPriceChangePage']>;

export type Price = z.infer<typeof priceSchema>;
export type PriceChange = z.infer<typeof priceChangePageSchema>['changes'][number];
