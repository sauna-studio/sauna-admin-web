import { z } from 'zod';
import {
	refundPageSchema,
	resolutionReceiptSchema,
	resolutionSchema,
	seatReleaseReceiptSchema,
	seatReleaseSchema
} from '#lib/refunds/schemas.js';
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

/** Reads, and the record of what a person did. Cancelling a booking stays on the screen for stops. */
function route(method: string, path: string): Target | null {
	if (path === 'staff/facilities')
		return method === 'GET'
			? {
					output: facilityPageSchema,
					query: z.strictObject({ limit: limitQuery, after: guid.optional() })
				}
			: null;
	const [area, root, facilityID, resource, ...rest] = path.split('/');
	if (
		area !== 'staff' ||
		root !== 'facilities' ||
		!guid.safeParse(facilityID).success ||
		resource !== 'reservation-cancellations'
	)
		return null;
	switch (`${method} ${rest.join('/')}`) {
		case 'GET ':
			return { output: refundPageSchema, query: listQuery };
		case 'POST resolution':
			return { output: resolutionReceiptSchema, input: resolutionSchema };
		case 'POST seat-release':
			return { output: seatReleaseReceiptSchema, input: seatReleaseSchema };
		default:
			return null;
	}
}

export const proxyRefunds = proxyStaff.bind(null, { name: 'refunds', route });
