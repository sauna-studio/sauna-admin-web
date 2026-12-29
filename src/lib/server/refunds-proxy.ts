import { z } from 'zod';
import { refundPageSchema } from '#lib/refunds/schemas.js';
import { facilityPageSchema, guid, instant } from '#lib/staff/schemas.js';
import { limitQuery, proxyStaff, type Target } from './staff-proxy.js';

const listQuery = z
	.strictObject({
		attention: z.enum(['true', 'false']),
		limit: z.literal('20'),
		after: guid.optional(),
		afterAcceptedAt: instant.optional()
	})
	.refine((query) => (query.after === undefined) === (query.afterAcceptedAt === undefined));

/** Reads only. Cancelling a booking stays on the screen for stops. */
function route(method: string, path: string): Target | null {
	if (method !== 'GET') return null;
	if (path === 'staff/facilities')
		return {
			output: facilityPageSchema,
			query: z.strictObject({ limit: limitQuery, after: guid.optional() })
		};
	const [area, root, facilityID, resource, ...rest] = path.split('/');
	return area === 'staff' &&
		root === 'facilities' &&
		guid.safeParse(facilityID).success &&
		resource === 'reservation-cancellations' &&
		!rest.length
		? { output: refundPageSchema, query: listQuery }
		: null;
}

export const proxyRefunds = proxyStaff.bind(null, { name: 'refunds', route });
