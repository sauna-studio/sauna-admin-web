import { describe, expect, it, vi } from 'vitest';
import { authOrigin } from './auth-proxy.js';
import { proxyProducts } from './products-proxy.js';

const token = 'a'.repeat(43);
const csrf = 'c'.repeat(43);
const id = (n: number) => `aaaaaaaa-0000-4000-8000-00000000000${n}`;
const products = `staff/facilities/${id(1)}/products`;
const settings = `${products}/${id(2)}/settings`;
const cookie = `__Host-sauna-staff-session=${token}`;
const conditions = {
	capacity: 6,
	minimumDurationMinutes: 60,
	maximumDurationMinutes: 240,
	minimumNights: 0,
	maximumNights: 0
};
const sale = { unitPriceMinor: '200', priceRevision: 1, scheduleRevision: 0 };
const current = {
	kind: 'shared_sauna',
	revision: 1,
	matchesHistory: true,
	name: 'Hut',
	published: true,
	conditions,
	currency: 'JPY',
	sale
};
const history = {
	changes: [
		{
			revision: 1,
			recordedAt: '2031-01-01T00:00:00.000001Z',
			previous: { name: 'Hut', published: false },
			current: { name: 'Hut', published: true, conditions },
			followsPrevious: true
		}
	],
	next: 1
};
const terms = {
	expectedRevision: 0,
	name: 'Hut',
	conditions,
	published: true,
	expectedSale: sale
};

type Options = {
	method?: string;
	body?: string;
	headers?: Record<string, string | null>;
	reply?: Response;
};
async function run(target: string, { method = 'GET', body, headers = {}, reply }: Options = {}) {
	const url = new URL('/products/api/' + target, authOrigin);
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
	const fetcher = vi.fn<typeof fetch>().mockResolvedValue(reply ?? Response.json(current));
	const path = url.pathname.slice('/products/api/'.length);
	return { response: await proxyProducts(request, url, path, fetcher), fetcher };
}
const change = (body: object | string = terms, options: Options = {}) =>
	run(settings + '-changes', {
		method: 'POST',
		body: typeof body === 'string' ? body : JSON.stringify(body),
		...options
	});

describe('fixed staff product settings BFF', () => {
	it('forwards the four reads and one change', async () => {
		for (const [target, json] of [
			['staff/facilities', { facilities: [{ id: id(1), name: 'Riverside', role: 'owner' }] }],
			[products + '?limit=100', { products: [{ id: id(2), name: 'Hut' }] }],
			[settings, current],
			[settings + '-changes?limit=20&before=3', history]
		] as const) {
			const { response, fetcher } = await run(target, { reply: Response.json(json) });
			expect(response.status, target).toBe(200);
			expect(await response.json()).toEqual(json);
			expect(fetcher.mock.calls[0][0]).toBe('http://127.0.0.1:8080/' + target);
		}
		const { response, fetcher } = await change();
		expect(await response.json()).toEqual(current);
		const [url, options] = fetcher.mock.calls[0];
		expect(url).toBe(`http://127.0.0.1:8080/${settings}-changes`);
		expect(options?.method).toBe('POST');
		expect(await new Response(options?.body).json()).toEqual(terms);
	});
	it("refuses other routes, including removed ones and the other screens'", async () => {
		for (const [target, method] of [
			[`staff/facilities/${id(1)}/inventory-blocks`, 'GET'],
			[products, 'POST'],
			[`${products}/${id(2)}`, 'PATCH'],
			[`${products}/${id(2)}`, 'GET'],
			[`${products}/${id(2)}/offering`, 'PUT'],
			[`${products}/${id(2)}/price`, 'PUT'],
			[`${products}/${id(2)}/schedule-changes`, 'POST'],
			[`${products}/${id(2)}/constructor`, 'GET'],
			[settings, 'POST'],
			[settings, 'PUT'],
			[settings + '-changes', 'PUT'],
			[settings + '-changes', 'DELETE'],
			[settings + '-changes/1', 'GET'],
			[`${products}/x/settings`, 'GET']
		]) {
			const { response, fetcher } = await run(target, { method });
			expect(response.status, method + target).toBe(404);
			expect(fetcher).not.toHaveBeenCalled();
		}
	});
	it('refuses unsafe requests, incomplete changes and unknown queries before the API', async () => {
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
		for (const body of [
			{ expectedRevision: 0 },
			{ name: 'Hut' },
			{ ...terms, kind: 'day_tent' },
			{ ...terms, name: '' },
			{ ...terms, name: '🌊'.repeat(201) },
			{ ...terms, name: null },
			{ ...terms, conditions: { capacity: 6 } },
			{ ...terms, conditions: { ...conditions, capacity: 0 } },
			{ ...terms, conditions: { ...conditions, minimumDurationMinutes: 241 } },
			{ ...terms, expectedSale: undefined },
			{ ...terms, published: false },
			{ expectedRevision: 0, name: 'Hut', expectedSale: sale },
			''
		])
			expect((await change(body)).response.status, JSON.stringify(body)).toBe(400);
		for (const target of [
			settings + '?x=1',
			settings + '-changes?limit=101',
			settings + '-changes?before=0'
		])
			expect((await run(target)).response.status, target).toBe(400);
	});
	it('passes on a conflict and hides unexpected replies', async () => {
		const conflict = await change(terms, { reply: new Response('detail', { status: 409 }) });
		expect(conflict.response.status).toBe(409);
		expect(await conflict.response.text()).not.toContain('detail');
		for (const json of [
			{ ...current, userID: id(7) },
			{ ...current, matchesHistory: undefined },
			{ ...current, revision: 0 },
			{ ...current, conditions: { ...conditions, maximumNights: -1 } }
		])
			expect((await run(settings, { reply: Response.json(json) })).response.status).toBe(503);
		// Names from before the current rules stay readable, or nobody could correct them.
		const older = { ...current, name: 'a'.repeat(200) + ' ' };
		expect((await run(settings, { reply: Response.json(older) })).response.status).toBe(200);
	});
});
