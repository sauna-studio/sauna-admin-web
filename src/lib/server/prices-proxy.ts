import { z } from 'zod';
import { priceChangePageSchema, priceRequestSchema, priceSchema } from '#lib/prices/schemas.js';
import { beforeQuery, productRoutes } from './product-routes.js';
import { limitQuery, proxyStaff } from './staff-proxy.js';

const route = productRoutes({
	price: {
		GET: { output: priceSchema },
		PUT: { output: priceSchema, input: priceRequestSchema }
	},
	'price-changes': {
		GET: {
			output: priceChangePageSchema,
			query: z.strictObject({ limit: limitQuery, before: beforeQuery })
		}
	}
});

export const proxyPrices = proxyStaff.bind(null, { name: 'prices', route });
