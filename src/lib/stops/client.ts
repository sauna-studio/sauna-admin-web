import { staffClient, StaffFailure } from '../staff/client.js';
import {
	affectedPageSchema,
	bookingStateSchema,
	cancelReceiptSchema,
	resourcePageSchema,
	stopPageSchema,
	stopSchema,
	type BookingState,
	type CancelReceipt,
	type CancelRequest,
	type Resource,
	type Stop,
	type StopRequest
} from './schemas.js';

const farFuture = '9999-12-31T23:59:00Z';
const sameID = (a: string | undefined, b: string | undefined) =>
	a?.toLowerCase() === b?.toLowerCase();
const sameTime = (a: string, b: string) => Date.parse(a) === Date.parse(b);

export function stopsClient(csrfToken: string, signal: AbortSignal) {
	const { api, header, change, read, all, facilities } = staffClient('stops', csrfToken, signal);
	return {
		facilities,
		resources: (facilityID: string): Promise<Resource[]> =>
			all(async (after) => {
				const { resources, next } = read(
					await api.GET('/staff/facilities/{facilityID}/inventory-resources', {
						params: { path: { facilityID }, header, query: { after } }
					}),
					resourcePageSchema
				);
				return { items: resources, next };
			}),
		/** Stops that have not ended at the given time, including released ones. */
		stops: async (facilityID: string, startsAt: string, after?: string) =>
			read(
				await api.GET('/staff/facilities/{facilityID}/inventory-blocks', {
					params: {
						path: { facilityID },
						header,
						query: { startsAt, endsAt: farFuture, limit: 50, after }
					}
				}),
				stopPageSchema
			),
		async register(facilityID: string, key: string, body: StopRequest): Promise<Stop> {
			const stop = read(
				await api.POST('/staff/facilities/{facilityID}/inventory-blocks', {
					params: { path: { facilityID }, header: { ...change, 'Idempotency-Key': key } },
					body
				}),
				stopSchema
			);
			if (
				stop.scope !== body.scope ||
				!sameID(stop.resourceID, body.resourceID) ||
				!sameTime(stop.startsAt, body.startsAt) ||
				!sameTime(stop.endsAt, body.endsAt) ||
				stop.registration?.reason !== body.reason
			)
				throw new StaffFailure(503);
			return stop;
		},
		async release({ facilityID, id }: Stop): Promise<Stop> {
			const stop = read(
				await api.POST('/staff/facilities/{facilityID}/inventory-blocks/{blockID}/release', {
					params: { path: { facilityID, blockID: id }, header: change }
				}),
				stopSchema
			);
			if (!sameID(stop.id, id) || !stop.release) throw new StaffFailure(503);
			return stop;
		},
		affected: async ({ facilityID, id }: Stop, after?: string) =>
			read(
				await api.GET(
					'/staff/facilities/{facilityID}/inventory-blocks/{blockID}/affected-bookings',
					{
						params: {
							path: { facilityID, blockID: id },
							header,
							query: { limit: 50, after }
						}
					}
				),
				affectedPageSchema
			),
		booking: async (facilityID: string, reservationID: string): Promise<BookingState> =>
			read(
				await api.POST('/staff/facilities/{facilityID}/reservation-cancellations/preview', {
					params: { path: { facilityID }, header: change },
					body: { reservationID }
				}),
				bookingStateSchema
			),
		async cancel(facilityID: string, key: string, body: CancelRequest): Promise<CancelReceipt> {
			const receipt = read(
				await api.POST('/staff/facilities/{facilityID}/reservation-cancellations', {
					params: { path: { facilityID }, header: { ...change, 'Idempotency-Key': key } },
					body
				}),
				cancelReceiptSchema
			);
			if (
				receipt.currency !== body.currency ||
				receipt.refundMinor !== body.refundMinor ||
				receipt.reason !== body.reason
			)
				throw new StaffFailure(503);
			return receipt;
		}
	};
}
