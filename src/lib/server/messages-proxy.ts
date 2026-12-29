import { z } from 'zod';
import {
	conversationPageSchema,
	conversationSchema,
	dismissalSchema,
	messagePageSchema,
	moment,
	receiptSchema,
	replySchema
} from '#lib/messages/schemas.js';
import { facilityPageSchema, guid } from '#lib/staff/schemas.js';
import { limitQuery, proxyStaff, type Target } from './staff-proxy.js';

const place = z
	.string()
	.regex(/^(?:0|[1-9][0-9]{0,9})$/)
	.refine((value) => Number(value) <= 2_147_483_647);
const listQuery = z
	.strictObject({
		waiting: z.enum(['true', 'false']),
		limit: z.literal('20'),
		after: guid.optional(),
		afterMessageAt: moment.optional()
	})
	.refine((query) => (query.after === undefined) === (query.afterMessageAt === undefined));
const messageQuery = z
	.strictObject({ before: place.optional(), after: place.optional() })
	.refine((query) => query.before === undefined || query.after === undefined);

function route(method: string, path: string): Target | null {
	if (path === 'staff/facilities')
		return method === 'GET'
			? {
					output: facilityPageSchema,
					query: z.strictObject({ limit: limitQuery, after: guid.optional() })
				}
			: null;
	const [area, root, facilityID, resource, id, ...rest] = path.split('/');
	if (area !== 'staff' || root !== 'facilities' || !guid.safeParse(facilityID).success) return null;
	if (resource === 'conversations')
		return method === 'GET' && id === undefined
			? { output: conversationPageSchema, query: listQuery }
			: null;
	if (resource !== 'reservations' || !guid.safeParse(id).success) return null;
	const same = (value: string) => value.toLowerCase() === id.toLowerCase();
	switch (`${method} ${rest.join('/')}`) {
		case 'GET messages':
			return {
				output: messagePageSchema,
				query: messageQuery,
				belongs: (reply) => same(messagePageSchema.parse(reply).conversation.reservationID)
			};
		case 'POST messages':
			return { output: receiptSchema, input: replySchema, idempotent: true };
		case 'POST messages/dismiss':
			return {
				output: conversationSchema,
				input: dismissalSchema,
				belongs: (reply) => same(conversationSchema.parse(reply).reservationID)
			};
		default:
			return null;
	}
}

export const proxyMessages = proxyStaff.bind(null, { name: 'messages', route });
