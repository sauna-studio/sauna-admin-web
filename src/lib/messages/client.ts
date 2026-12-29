import { staffClient, StaffFailure } from '../staff/client.js';
import {
	conversationPageSchema,
	conversationSchema,
	messagePageSchema,
	receiptSchema,
	type Position,
	type Reply
} from './schemas.js';

export const pageSize = 20;
/** The latest messages come newest first, like older ones. Newer ones come oldest first. */
export type Range = { before?: number; after?: number };
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

export function messagesClient(csrfToken: string, signal: AbortSignal) {
	const { api, header, change, read, facilities } = staffClient('messages', csrfToken, signal);
	const booking = '/staff/facilities/{facilityID}/reservations/{reservationID}/messages' as const;
	return {
		facilities,
		conversations: async (facilityID: string, waiting: boolean, next?: Position) =>
			read(
				await api.GET('/staff/facilities/{facilityID}/conversations', {
					params: { path: { facilityID }, header, query: { waiting, limit: pageSize, ...next } }
				}),
				conversationPageSchema
			),
		async messages(facilityID: string, reservationID: string, range: Range = {}) {
			const page = read(
				await api.GET(booking, {
					params: { path: { facilityID, reservationID }, header, query: range }
				}),
				messagePageSchema
			);
			const { before, after } = range;
			// Numbers have no gaps, so a page that skips or repeats one cannot be trusted.
			const expected = (index: number) =>
				after !== undefined
					? after + 1 + index
					: (before === undefined ? page.messages[0].number : before - 1) - index;
			if (
				!same(page.conversation.reservationID, reservationID) ||
				page.messages.some((item, index) => item.number !== expected(index))
			)
				throw new StaffFailure(503);
			return page;
		},
		reply: async (facilityID: string, reservationID: string, key: string, body: Reply) =>
			read(
				await api.POST(booking, {
					params: {
						path: { facilityID, reservationID },
						header: { ...change, 'Idempotency-Key': key }
					},
					body
				}),
				receiptSchema
			).number,
		async dismiss(facilityID: string, reservationID: string, seenNumber: number) {
			const conversation = read(
				await api.POST(`${booking}/dismiss`, {
					params: { path: { facilityID, reservationID }, header: change },
					body: { seenNumber }
				}),
				conversationSchema
			);
			if (!same(conversation.reservationID, reservationID)) throw new StaffFailure(503);
			return conversation;
		}
	};
}
