import { z } from 'zod';
import { facilityPageSchema, guid, productListSchema } from '#lib/staff/schemas.js';
import { limitQuery, type Target } from './staff-proxy.js';

const listQuery = z.strictObject({ limit: limitQuery });
const pageQuery = z.strictObject({ limit: limitQuery, after: guid.optional() });
export const beforeQuery = z
	.string()
	.regex(/^[1-9][0-9]{0,9}$/)
	.optional();

type Actions = Record<string, { GET?: Target; PUT?: Target; POST?: Target }>;

/** The routes of a screen about one product: its facility, its products, and only the named actions. */
export const productRoutes =
	(actions: Actions) =>
	(method: string, path: string): Target | null => {
		const [area, root, facilityID, resource, id, action, ...rest] = path.split('/');
		if (area !== 'staff' || root !== 'facilities' || rest.length) return null;
		const get = method === 'GET';
		if (facilityID === undefined)
			return get ? { output: facilityPageSchema, query: pageQuery } : null;
		if (!guid.safeParse(facilityID).success || resource !== 'products') return null;
		if (id === undefined) return get ? { output: productListSchema, query: listQuery } : null;
		if (!guid.safeParse(id).success || !Object.hasOwn(actions, action)) return null;
		return method === 'GET' || method === 'PUT' || method === 'POST'
			? (actions[action][method] ?? null)
			: null;
	};
