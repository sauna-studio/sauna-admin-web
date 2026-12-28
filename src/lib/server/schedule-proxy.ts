import { z } from 'zod';
import {
	day,
	scheduleChangePageSchema,
	scheduleRequestSchema,
	scheduleResultSchema,
	scheduleSchema
} from '#lib/schedule/schemas.js';
import { beforeQuery, productRoutes } from './product-routes.js';
import { proxyStaff } from './staff-proxy.js';

const tenAtMost = z
	.string()
	.regex(/^(?:[1-9]|10)$/)
	.optional();

const route = productRoutes({
	schedule: {
		GET: { output: scheduleSchema, query: z.strictObject({ from: day, through: day }) }
	},
	'schedule-changes': {
		GET: {
			output: scheduleChangePageSchema,
			query: z.strictObject({ limit: tenAtMost, before: beforeQuery })
		},
		POST: { output: scheduleResultSchema, input: scheduleRequestSchema }
	}
});

export const proxySchedule = proxyStaff.bind(null, { name: 'schedule', route });
