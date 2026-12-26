import { z } from 'zod';
import {
	day,
	scheduleChangePageSchema,
	scheduleRequestSchema,
	scheduleResultSchema,
	scheduleSchema
} from '#lib/schedule/schemas.js';
import { facilityPageSchema, guid, productListSchema } from '#lib/staff/schemas.js';
import { limitQuery, proxyStaff, type Target } from './staff-proxy.js';

const listQuery = z.strictObject({ limit: limitQuery });
const pageQuery = z.strictObject({ limit: limitQuery, after: guid.optional() });
const rangeQuery = z.strictObject({ from: day, through: day });
const changesQuery = z.strictObject({
	limit: z
		.string()
		.regex(/^(?:[1-9]|10)$/)
		.optional(),
	before: z
		.string()
		.regex(/^[1-9][0-9]{0,9}$/)
		.optional()
});

function route(method: string, path: string): Target | null {
	const [area, root, facilityID, resource, id, action, ...rest] = path.split('/');
	if (area !== 'staff' || root !== 'facilities' || rest.length) return null;
	const get = method === 'GET';
	if (facilityID === undefined)
		return get ? { output: facilityPageSchema, query: pageQuery } : null;
	if (!guid.safeParse(facilityID).success || resource !== 'products') return null;
	if (id === undefined) return get ? { output: productListSchema, query: listQuery } : null;
	if (!guid.safeParse(id).success) return null;
	if (action === 'schedule') return get ? { output: scheduleSchema, query: rangeQuery } : null;
	if (action === 'schedule-changes') {
		if (get) return { output: scheduleChangePageSchema, query: changesQuery };
		return method === 'POST'
			? { output: scheduleResultSchema, input: scheduleRequestSchema }
			: null;
	}
	return null;
}

export const proxySchedule = proxyStaff.bind(null, { name: 'schedule', route });
