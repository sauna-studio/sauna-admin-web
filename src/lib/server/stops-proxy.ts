import { z } from 'zod';
import { facilityPageSchema, guid } from '#lib/staff/schemas.js';
import {
	affectedPageSchema,
	bookingSchema,
	bookingStateSchema,
	cancelReceiptSchema,
	cancelRequestSchema,
	resourcePageSchema,
	stopPageSchema,
	stopRequestSchema,
	stopSchema,
	type Stop
} from '#lib/stops/schemas.js';
import { limitQuery, proxyStaff, type Target } from './staff-proxy.js';

const page = { limit: limitQuery, after: guid.optional() };
const minute = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00Z$/);
const pageQuery = z.strictObject(page);
const periodQuery = z.strictObject({ ...page, startsAt: minute, endsAt: minute });

function route(method: string, path: string): Target | null {
	const [area, root, facilityID, resource, id, action, ...rest] = path.split('/');
	if (area !== 'staff' || root !== 'facilities' || rest.length) return null;
	const get = method === 'GET';
	if (facilityID === undefined)
		return get ? { output: facilityPageSchema, query: pageQuery } : null;
	if (!guid.safeParse(facilityID).success) return null;
	if (resource === 'inventory-resources' && id === undefined)
		return get ? { output: resourcePageSchema, query: pageQuery } : null;
	if (resource === 'reservation-cancellations' && action === undefined && method === 'POST') {
		if (id === undefined)
			return { output: cancelReceiptSchema, input: cancelRequestSchema, idempotent: true };
		return id === 'preview' ? { output: bookingStateSchema, input: bookingSchema } : null;
	}
	if (resource !== 'inventory-blocks') return null;
	const here = (stop: Stop) => stop.facilityID.toLowerCase() === facilityID.toLowerCase();
	const change = { output: stopSchema, belongs: (reply: unknown) => here(reply as Stop) };
	if (id === undefined) {
		if (get)
			return {
				output: stopPageSchema,
				query: periodQuery,
				belongs: (reply) => (reply as { blocks: Stop[] }).blocks.every(here)
			};
		return method === 'POST' ? { ...change, input: stopRequestSchema, idempotent: true } : null;
	}
	if (!guid.safeParse(id).success) return null;
	if (action === 'release') return method === 'POST' ? change : null;
	if (action === 'affected-bookings')
		return get ? { output: affectedPageSchema, query: pageQuery } : null;
	return null;
}

export const proxyStops = proxyStaff.bind(null, { name: 'stops', route });
