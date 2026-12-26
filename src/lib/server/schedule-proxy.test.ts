import { describe, expect, it, vi } from 'vitest';
import { authOrigin } from './auth-proxy.js';
import { proxySchedule } from './schedule-proxy.js';

const token = 'a'.repeat(43);
const csrf = 'c'.repeat(43);
const id = (n: number) => `aaaaaaaa-0000-4000-8000-00000000000${n}`;
const products = `staff/facilities/${id(1)}/products`;
const schedule = `${products}/${id(2)}/schedule`;
const range = '?from=2031-01-01&through=2031-01-31';
const cookie = `__Host-sauna-staff-session=${token}`;
const hours = { opensMinute: 540, closesMinute: 1440 };
const result = { revision: 1, remainingAllocations: 2 };
const current = {
	kind: 'shared_sauna',
	revision: 0,
	today: '2031-01-01',
	rule: { slotMinutes: 60 },
	openDays: [{ day: '2031-01-02', ...hours }]
};
const history = {
	changes: [
		{
			revision: 1,
			recordedAt: '2031-01-01T00:00:00.000001Z',
			rule: { current: { slotMinutes: 60 } },
			days: [{ day: '2031-01-02', current: hours }]
		}
	],
	next: 1
};
const terms = {
	expectedRevision: 0,
	rule: { slotMinutes: 30 },
	days: [
		{ day: '2031-01-02', status: 'closed' },
		{ day: '2031-01-03', status: 'open', ...hours }
	]
};

type Options = {
	method?: string;
	body?: string;
	headers?: Record<string, string | null>;
	reply?: Response;
};
async function run(target: string, { method = 'GET', body, headers = {}, reply }: Options = {}) {
	const url = new URL('/schedule/api/' + target, authOrigin);
	const all: Record<string, string | null> = {
		Host: url.host,
		Cookie: cookie,
		'Sec-Fetch-Site': 'same-origin',
		'Sec-Fetch-Mode': 'cors',
		'Sec-Fetch-Dest': 'empty',
		...(method === 'GET' ? {} : { Origin: authOrigin, 'X-Sauna-CSRF': csrf }),
		...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
		...headers
	};
	const request = new Request(url, {
		method,
		headers: Object.entries(all).filter((pair): pair is [string, string] => pair[1] !== null),
		body
	});
	const fetcher = vi.fn<typeof fetch>().mockResolvedValue(reply ?? Response.json(result));
	const path = url.pathname.slice('/schedule/api/'.length);
	return { response: await proxySchedule(request, url, path, fetcher), fetcher };
}
const change = (body: object | string = terms, options: Options = {}) =>
	run(schedule + '-changes', {
		method: 'POST',
		body: typeof body === 'string' ? body : JSON.stringify(body),
		...options
	});

describe('fixed staff schedule BFF', () => {
	it('forwards the four reads and one change', async () => {
		for (const [target, json] of [
			['staff/facilities', { facilities: [{ id: id(1), name: 'Riverside', role: 'owner' }] }],
			[products + '?limit=100', { products: [{ id: id(2), name: 'Hut' }] }],
			[schedule + range, current],
			[schedule + '-changes?limit=5&before=3', history]
		] as const) {
			const { response, fetcher } = await run(target, { reply: Response.json(json) });
			expect(response.status, target).toBe(200);
			expect(await response.json()).toEqual(json);
			expect(fetcher.mock.calls[0][0]).toBe('http://127.0.0.1:8080/' + target);
		}
		const { response, fetcher } = await change();
		expect(await response.json()).toEqual(result);
		const [url, options] = fetcher.mock.calls[0];
		expect(url).toBe(`http://127.0.0.1:8080/${schedule}-changes`);
		expect(options?.method).toBe('POST');
		expect(await new Response(options?.body).json()).toEqual(terms);
		expect(new Headers(options?.headers).get('X-Sauna-CSRF') === csrf).toBe(true);
	});
	it('accepts a whole year in one request', async () => {
		const days = Array.from({ length: 366 }, (_, n) => ({
			day: new Date(Date.UTC(2032, 0, 1 + n)).toISOString().slice(0, 10),
			status: 'open',
			...hours
		}));
		expect((await change({ expectedRevision: 0, days })).response.status).toBe(200);
		expect((await change({ expectedRevision: 0, days: [...days, days[0]] })).response.status).toBe(
			400
		);
	});
	it("refuses other routes, including the other screens'", async () => {
		for (const [target, method] of [
			[`staff/facilities/${id(1)}/inventory-blocks`, 'GET'],
			[products, 'POST'],
			[`${products}/${id(2)}/price`, 'GET'],
			[`${products}/${id(2)}/price`, 'PUT'],
			[`${products}/${id(2)}/offering`, 'GET'],
			[schedule, 'POST'],
			[schedule, 'PUT'],
			[schedule + '-changes', 'PUT'],
			[schedule + '-changes', 'DELETE'],
			[schedule + '-changes/1', 'GET'],
			[`${products}/x/schedule`, 'GET']
		]) {
			const { response, fetcher } = await run(target, { method });
			expect(response.status, method + target).toBe(404);
			expect(fetcher).not.toHaveBeenCalled();
		}
	});
	it('refuses unsafe requests, ambiguous days and unknown queries before the API', async () => {
		for (const [status, headers] of [
			[403, { Origin: null }],
			[403, { 'X-Sauna-CSRF': null }],
			[403, { 'Sec-Fetch-Site': 'cross-site' }],
			[401, { Cookie: null }],
			[400, { 'Idempotency-Key': id(9) }]
		] as [number, Record<string, string | null>][]) {
			const { response, fetcher } = await change(terms, { headers });
			expect(response.status).toBe(status);
			expect(fetcher).not.toHaveBeenCalled();
		}
		const day = '2031-01-02';
		for (const body of [
			{ expectedRevision: 0 },
			{ days: terms.days },
			{ ...terms, expectedRevision: -1 },
			{ ...terms, force: true },
			{ ...terms, rule: { slotMinutes: 0 } },
			{ ...terms, rule: null },
			{ ...terms, days: [] },
			{ ...terms, days: [{ day }] },
			{ ...terms, days: [{ day, status: 'open' }] },
			{ ...terms, days: [{ day, status: 'closed', ...hours }] },
			{ ...terms, days: [{ day: '2031-02-29', status: 'closed' }] },
			{ ...terms, days: [{ day, status: 'open', opensMinute: 600, closesMinute: 600 }] },
			''
		])
			expect((await change(body)).response.status, JSON.stringify(body)).toBe(400);
		for (const target of [
			schedule,
			schedule + '?from=2031-01-01',
			schedule + '?from=2031-01-01&through=x',
			schedule + range + '&x=1',
			schedule + '-changes?limit=11',
			schedule + '-changes?before=0'
		])
			expect((await run(target)).response.status, target).toBe(400);
	});
	it('passes on a conflict and hides unexpected replies', async () => {
		const conflict = await change(terms, { reply: new Response('detail', { status: 409 }) });
		expect(conflict.response.status).toBe(409);
		expect(await conflict.response.text()).not.toContain('detail');
		for (const json of [
			{ ...current, userID: id(7) },
			{ ...current, openDays: [{ day: '2031-02-29', ...hours }] },
			{ ...current, openDays: [{ day: '2031-01-01', opensMinute: 60, closesMinute: 60 }] }
		])
			expect((await run(schedule + range, { reply: Response.json(json) })).response.status).toBe(
				503
			);
	});
});
