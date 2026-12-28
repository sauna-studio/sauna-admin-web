import { z } from 'zod';
import type { components } from '#lib/api/schema.js';

type Schemas = components['schemas'];
export const guid = z.guid();
export const instant = z.iso.datetime({ precision: 6 });
const maximumStored = 9_223_372_036_854_775_807n;
/** An amount in the smallest unit of its currency. */
export const minor = z
	.string()
	.regex(/^(0|[1-9][0-9]{0,18})$/)
	.refine((value) => BigInt(value) <= maximumStored);
export const currency = z.string().regex(/^[A-Z]{3}$/);
/** Number of the newest recorded change of a product, or 0. */
export const revision = z.int().min(0).max(2_147_483_647);

export const facilityPageSchema = z.strictObject({
	facilities: z
		.array(
			z.strictObject({
				id: guid,
				name: z.string().min(1),
				role: z.enum(['owner', 'manager', 'staff'])
			})
		)
		.max(100),
	next: guid.optional()
}) satisfies z.ZodType<Schemas['StaffFacilityPage']>;

export type Facility = z.infer<typeof facilityPageSchema>['facilities'][number];

export const productListSchema = z.strictObject({
	products: z.array(z.strictObject({ id: guid, name: z.string().min(1) })).max(100)
}) satisfies z.ZodType<Schemas['LocalFacilityProducts']>;

export type Product = z.infer<typeof productListSchema>['products'][number];

export const productKind = z.enum(['private_sauna', 'shared_sauna', 'day_tent', 'overnight_tent']);
export type ProductKind = z.infer<typeof productKind>;
