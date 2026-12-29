import { staffClient } from '../staff/client.js';
import { refundPageSchema, type Position } from './schemas.js';

export const pageSize = 20;

export function refundsClient(csrfToken: string, signal: AbortSignal) {
	const { api, header, read, facilities } = staffClient('refunds', csrfToken, signal);
	return {
		facilities,
		refunds: async (facilityID: string, attention: boolean, next?: Position) =>
			read(
				await api.GET('/staff/facilities/{facilityID}/reservation-cancellations', {
					params: { path: { facilityID }, header, query: { attention, limit: pageSize, ...next } }
				}),
				refundPageSchema
			)
	};
}
