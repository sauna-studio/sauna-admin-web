import createClient from 'openapi-fetch';
import type { z } from 'zod';
import type { paths } from '#lib/api/schema.js';
import {
	affectedPageSchema,
	facilityPageSchema,
	resourcePageSchema,
	stopPageSchema,
	stopSchema,
	type Facility,
	type Resource,
	type Stop,
	type StopRequest
} from './schemas.js';

export class StopFailure extends Error {
	constructor(readonly status: number) {
		super('The stop operation failed');
	}
}

const Origin = 'http://localhost:5174' as const;
const farFuture = '9999-12-31T23:59:00Z';
const sameID = (a: string | undefined, b: string | undefined) =>
	a?.toLowerCase() === b?.toLowerCase();
const sameTime = (a: string, b: string) => Date.parse(a) === Date.parse(b);

export function stopsClient(csrfToken: string, signal: AbortSignal) {
	const api = createClient<paths>({
		baseUrl: window.location.origin + '/stops/api',
		credentials: 'same-origin',
		cache: 'no-store',
		signal
	});
	const header = { Origin };
	const change = { ...header, 'X-Sauna-CSRF': csrfToken };
	function read<Schema extends z.ZodType>(
		{ response, data }: { response: Response; data?: unknown },
		schema: Schema
	): z.infer<Schema> {
		if (!response.ok) throw new StopFailure(response.status);
		return schema.parse(data);
	}
	/** Reads every page. A repeated position would otherwise loop forever. */
	async function all<Item>(load: (after?: string) => Promise<{ items: Item[]; next?: string }>) {
		const found: Item[] = [];
		const seen = new Set<string>();
		let after: string | undefined;
		do {
			const { items, next } = await load(after);
			found.push(...items);
			if (next && (seen.has(next) || seen.size >= 100)) throw new StopFailure(503);
			if (next) seen.add(next);
			after = next;
		} while (after);
		return found;
	}
	return {
		facilities: (): Promise<Facility[]> =>
			all(async (after) => {
				const { facilities, next } = read(
					await api.GET('/staff/facilities', { params: { header, query: { after } } }),
					facilityPageSchema
				);
				return { items: facilities, next };
			}),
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
				throw new StopFailure(503);
			return stop;
		},
		async release({ facilityID, id }: Stop): Promise<Stop> {
			const stop = read(
				await api.POST('/staff/facilities/{facilityID}/inventory-blocks/{blockID}/release', {
					params: { path: { facilityID, blockID: id }, header: change }
				}),
				stopSchema
			);
			if (!sameID(stop.id, id) || !stop.release) throw new StopFailure(503);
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
			)
	};
}
