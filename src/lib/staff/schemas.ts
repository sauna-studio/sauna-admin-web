import { z } from 'zod';
import type { components } from '#lib/api/schema.js';

type Schemas = components['schemas'];
export const guid = z.guid();
export const instant = z.iso.datetime({ precision: 6 });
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
