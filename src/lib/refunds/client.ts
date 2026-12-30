import { staffClient } from '../staff/client.js';
import {
	refundPageSchema,
	resolutionReceiptSchema,
	seatReleaseReceiptSchema,
	type Position,
	type Resolution,
	type SeatRelease
} from './schemas.js';

export const pageSize = 20;

export function refundsClient(csrfToken: string, signal: AbortSignal) {
	const { api, header, change, read, facilities } = staffClient('refunds', csrfToken, signal);
	return {
		facilities,
		refunds: async (facilityID: string, attention: boolean, next?: Position) =>
			read(
				await api.GET('/staff/facilities/{facilityID}/reservation-cancellations', {
					params: { path: { facilityID }, header, query: { attention, limit: pageSize, ...next } }
				}),
				refundPageSchema
			),
		resolve: async (facilityID: string, body: Resolution) =>
			read(
				await api.POST('/staff/facilities/{facilityID}/reservation-cancellations/resolution', {
					params: { path: { facilityID }, header: change },
					body
				}),
				resolutionReceiptSchema
			),
		releaseSeats: async (facilityID: string, body: SeatRelease) =>
			read(
				await api.POST('/staff/facilities/{facilityID}/reservation-cancellations/seat-release', {
					params: { path: { facilityID }, header: change },
					body
				}),
				seatReleaseReceiptSchema
			)
	};
}
