import { z } from 'zod';
import {
	settingsChangePageSchema,
	settingsRequestSchema,
	settingsSchema
} from '#lib/products/schemas.js';
import { beforeQuery, productRoutes } from './product-routes.js';
import { limitQuery, proxyStaff } from './staff-proxy.js';

const route = productRoutes({
	settings: { GET: { output: settingsSchema } },
	'settings-changes': {
		GET: {
			output: settingsChangePageSchema,
			query: z.strictObject({ limit: limitQuery, before: beforeQuery })
		},
		POST: { output: settingsSchema, input: settingsRequestSchema }
	}
});

export const proxyProducts = proxyStaff.bind(null, { name: 'products', route });
