import { z } from 'zod';
import { facilityPageSchema, guid } from '#lib/staff/schemas.js';
import {
	cancellationSchema,
	changePageSchema,
	changeSchema,
	memberPageSchema,
	memberSchema,
	nameRequestSchema,
	registrationSchema,
	shiftPageSchema,
	shiftSchema
} from '#lib/shifts/schemas.js';
import { beforeQuery } from './product-routes.js';
import { limitQuery, proxyStaff, type Target } from './staff-proxy.js';

const minute = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00Z$/);
const pageQuery = z.strictObject({ limit: limitQuery, after: guid.optional() });
const periodQuery = z
	.strictObject({
		startsAt: minute,
		endsAt: minute,
		limit: limitQuery,
		after: guid.optional(),
		afterStartsAt: minute.optional()
	})
	.refine((query) => (query.after === undefined) === (query.afterStartsAt === undefined));

/** `method resource/action`, with `*` for an identifier. */
const routes: Record<string, Target> = {
	'GET shifts': { output: shiftPageSchema, query: periodQuery },
	'POST shifts': { output: shiftSchema, input: registrationSchema, idempotent: true },
	'PUT shifts/*': { output: shiftSchema, input: changeSchema },
	'POST shifts/*/cancel': { output: shiftSchema, input: cancellationSchema },
	'GET shifts/*/changes': {
		output: changePageSchema,
		query: z.strictObject({ limit: limitQuery, before: beforeQuery })
	},
	'GET members': { output: memberPageSchema, query: pageQuery },
	'PUT members/*/name': { output: memberSchema, input: nameRequestSchema }
};

function route(method: string, path: string): Target | null {
	if (path === 'staff/facilities')
		return method === 'GET' ? { output: facilityPageSchema, query: pageQuery } : null;
	const [area, root, facilityID, resource, id, ...rest] = path.split('/');
	if (area !== 'staff' || root !== 'facilities' || !guid.safeParse(facilityID).success) return null;
	if (id !== undefined && !guid.safeParse(id).success) return null;
	const shape = [resource, ...(id === undefined ? [] : ['*']), ...rest].join('/');
	return Object.hasOwn(routes, `${method} ${shape}`) ? routes[`${method} ${shape}`] : null;
}

export const proxyShifts = proxyStaff.bind(null, { name: 'shifts', route });
