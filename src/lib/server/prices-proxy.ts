import { z } from 'zod';
import {
	priceChangePageSchema,
	priceRequestSchema,
	priceSchema,
	productListSchema
} from '#lib/prices/schemas.js';
import { facilityPageSchema, guid } from '#lib/staff/schemas.js';
import { limitQuery, proxyStaff, type Target } from './staff-proxy.js';

const listQuery = z.strictObject({ limit: limitQuery });
const pageQuery = z.strictObject({ limit: limitQuery, after: guid.optional() });
const changesQuery = z.strictObject({
	limit: limitQuery,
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
	if (action === 'price') {
		if (get) return { output: priceSchema };
		return method === 'PUT' ? { output: priceSchema, input: priceRequestSchema } : null;
	}
	if (action === 'price-changes')
		return get ? { output: priceChangePageSchema, query: changesQuery } : null;
	return null;
}

export const proxyPrices = proxyStaff.bind(null, { name: 'prices', route });
