import { staffClient, StaffFailure } from '#lib/staff/client.js';
import {
	scheduleChangePageSchema,
	scheduleResultSchema,
	scheduleSchema,
	type Schedule,
	type ScheduleRequest
} from './schemas.js';

export function scheduleClient(csrfToken: string, signal: AbortSignal) {
	const { api, header, change, read, facilities, products } = staffClient(
		'schedule',
		csrfToken,
		signal
	);
	return {
		facilities,
		products,
		async schedule(facilityID: string, productID: string, from: string, through: string) {
			const schedule: Schedule = read(
				await api.GET('/staff/facilities/{facilityID}/products/{productID}/schedule', {
					params: { path: { facilityID, productID }, header, query: { from, through } }
				}),
				scheduleSchema
			);
			// A day outside the range would be compared with the wrong value.
			if (schedule.openDays.some(({ day }) => day < from || day > through))
				throw new StaffFailure(503);
			return schedule;
		},
		changes: async (facilityID: string, productID: string, before?: number) =>
			read(
				await api.GET('/staff/facilities/{facilityID}/products/{productID}/schedule-changes', {
					params: { path: { facilityID, productID }, header, query: { limit: 5, before } }
				}),
				scheduleChangePageSchema
			),
		/** Returns how many holds and allocations remain on the changed days. */
		async change(facilityID: string, productID: string, body: ScheduleRequest) {
			const { revision, remainingAllocations } = read(
				await api.POST('/staff/facilities/{facilityID}/products/{productID}/schedule-changes', {
					params: { path: { facilityID, productID }, header: change },
					body
				}),
				scheduleResultSchema
			);
			if (revision !== body.expectedRevision + 1 || remainingAllocations === undefined)
				throw new StaffFailure(503);
			return { revision, remainingAllocations };
		}
	};
}
