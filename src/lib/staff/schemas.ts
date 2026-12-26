import { z } from 'zod';
import type { components } from '#lib/api/schema.js';

type Schemas = components['schemas'];
export const guid = z.guid();
export const instant = z.iso.datetime({ precision: 6 });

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
