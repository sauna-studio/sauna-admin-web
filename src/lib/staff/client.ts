import createClient from 'openapi-fetch';
import type { z } from 'zod';
import type { paths } from '#lib/api/schema.js';
import { facilityPageSchema, type Facility } from './schemas.js';

export class StaffFailure extends Error {
	constructor(readonly status: number) {
		super('The staff operation failed');
	}
}

/** The parts that every staff screen shares. Each screen has its own proxy with its own routes. */
export function staffClient(screen: 'stops' | 'prices', csrfToken: string, signal: AbortSignal) {
	const api = createClient<paths>({
		baseUrl: `${window.location.origin}/${screen}/api`,
		credentials: 'same-origin',
		cache: 'no-store',
		signal
	});
	const header = { Origin: 'http://localhost:5174' as const };
	const change = { ...header, 'X-Sauna-CSRF': csrfToken };
	function read<Schema extends z.ZodType>(
		{ response, data }: { response: Response; data?: unknown },
		schema: Schema
	): z.infer<Schema> {
		if (!response.ok) throw new StaffFailure(response.status);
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
			if (next && (seen.has(next) || seen.size >= 100)) throw new StaffFailure(503);
			if (next) seen.add(next);
			after = next;
		} while (after);
		return found;
	}
	const facilities = (): Promise<Facility[]> =>
		all(async (after) => {
			const { facilities, next } = read(
				await api.GET('/staff/facilities', { params: { header, query: { after } } }),
				facilityPageSchema
			);
			return { items: facilities, next };
		});
	return { api, header, change, read, all, facilities };
}
