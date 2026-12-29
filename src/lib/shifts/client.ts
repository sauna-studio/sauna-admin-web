import { staffClient, StaffFailure } from '../staff/client.js';
import {
	changePageSchema,
	memberPageSchema,
	memberSchema,
	shiftPageSchema,
	shiftSchema,
	type ChangeRequest,
	type Member,
	type Registration,
	type Shift
} from './schemas.js';

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

export function shiftsClient(csrfToken: string, signal: AbortSignal) {
	const { api, header, change, read, all, facilities } = staffClient('shifts', csrfToken, signal);
	const entry = '/staff/facilities/{facilityID}/shifts/{shiftID}' as const;
	return {
		facilities,
		members: (facilityID: string): Promise<Member[]> =>
			all(async (after) => {
				const { members, next } = read(
					await api.GET('/staff/facilities/{facilityID}/members', {
						params: { path: { facilityID }, header, query: { after } }
					}),
					memberPageSchema
				);
				return { items: members, next };
			}),
		/** Every entry of the period. An entry that moves meanwhile can appear twice, so the last read wins. */
		async shifts(facilityID: string, startsAt: string, endsAt: string): Promise<Shift[]> {
			const found = new Map<string, Shift>();
			let next: { after: string; afterStartsAt: string } | undefined;
			for (let page = 0; page < 50; page++) {
				const reply = read(
					await api.GET('/staff/facilities/{facilityID}/shifts', {
						params: { path: { facilityID }, header, query: { startsAt, endsAt, ...next } }
					}),
					shiftPageSchema
				);
				for (const shift of reply.shifts) found.set(shift.id, shift);
				next = reply.next;
				if (!next)
					return [...found.values()].sort((a, b) =>
						a.startsAt < b.startsAt ? -1 : a.startsAt > b.startsAt ? 1 : a.id < b.id ? -1 : 1
					);
			}
			throw new StaffFailure(503);
		},
		async register(facilityID: string, key: string, body: Registration): Promise<Shift> {
			const shift = read(
				await api.POST('/staff/facilities/{facilityID}/shifts', {
					params: { path: { facilityID }, header: { ...change, 'Idempotency-Key': key } },
					body
				}),
				shiftSchema
			);
			// A retry returns the entry as it is now, so its period may differ from the request.
			if (!same(shift.personID, body.personID) || shift.kind !== body.kind)
				throw new StaffFailure(503);
			return shift;
		},
		async change(facilityID: string, shiftID: string, body: ChangeRequest): Promise<Shift> {
			const shift = read(
				await api.PUT(entry, { params: { path: { facilityID, shiftID }, header: change }, body }),
				shiftSchema
			);
			if (
				!same(shift.id, shiftID) ||
				shift.startsAt !== body.startsAt ||
				shift.endsAt !== body.endsAt ||
				shift.leaveCategory !== body.leaveCategory
			)
				throw new StaffFailure(503);
			return shift;
		},
		async cancel(facilityID: string, shiftID: string, expectedRevision: number): Promise<Shift> {
			const shift = read(
				await api.POST(`${entry}/cancel`, {
					params: { path: { facilityID, shiftID }, header: change },
					body: { expectedRevision }
				}),
				shiftSchema
			);
			if (!same(shift.id, shiftID) || !shift.cancelled) throw new StaffFailure(503);
			return shift;
		},
		changes: async (facilityID: string, shiftID: string, before?: number) =>
			read(
				await api.GET(`${entry}/changes`, {
					params: { path: { facilityID, shiftID }, header, query: { limit: 20, before } }
				}),
				changePageSchema
			),
		async rename(facilityID: string, { personID, nameRevision }: Member, name: string) {
			const member = read(
				await api.PUT('/staff/facilities/{facilityID}/members/{personID}/name', {
					params: { path: { facilityID, personID }, header: change },
					body: { expectedRevision: nameRevision, name }
				}),
				memberSchema
			);
			if (!same(member.personID, personID)) throw new StaffFailure(503);
			return member;
		}
	};
}
