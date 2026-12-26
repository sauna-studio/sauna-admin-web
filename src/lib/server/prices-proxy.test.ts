import { describe, expect, it, vi } from 'vitest';
import { authOrigin } from './auth-proxy.js';
import { proxyPrices } from './prices-proxy.js';

const token = 'a'.repeat(43);
const csrf = 'c'.repeat(43);
const id = (n: number) => `aaaaaaaa-0000-4000-8000-00000000000${n}`;
const products = `staff/facilities/${id(1)}/products`;
const priced = `${products}/${id(2)}/price`;
const cookie = `__Host-sauna-staff-session=${token}`;
const price = { currency: 'JPY', unitPriceMinor: '300', revision: 1, matchesHistory: true };
const terms = { unitPriceMinor: '300', expectedUnitPriceMinor: '200', expectedRevision: 0 };
const entry = {
	revision: 1,
	currency: 'JPY',
	previousMinor: '200',
	priceMinor: '300',
	recordedAt: '2031-01-01T00:00:00.000001Z',
	followsPrevious: true
};

type Options = {
	method?: string;
	body?: string;
	headers?: Record<string, string | null>;
	reply?: Response;
};
async function run(target: string, { method = 'GET', body, headers = {}, reply }: Options = {}) {
	const url = new URL('/prices/api/' + target, authOrigin);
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
	const fetcher = vi.fn<typeof fetch>().mockResolvedValue(reply ?? Response.json(price));
	const path = url.pathname.slice('/prices/api/'.length);
	return { response: await proxyPrices(request, url, path, fetcher), fetcher };
}
const change = (body: object | string = terms, options: Options = {}) =>
	run(priced, {
		method: 'PUT',
		body: typeof body === 'string' ? body : JSON.stringify(body),
		...options
	});

describe('fixed staff price BFF', () => {
	it('forwards the four reads and one change', async () => {
		for (const [target, json] of [
			['staff/facilities', { facilities: [{ id: id(1), name: 'Riverside', role: 'owner' }] }],
			[products + '?limit=100', { products: [{ id: id(2), name: 'Hut' }] }],
			[priced, price],
			[priced + '-changes?limit=20&before=3', { changes: [entry], next: 1 }]
		] as const) {
			const { response, fetcher } = await run(target, { reply: Response.json(json) });
			expect(response.status, target).toBe(200);
			expect(await response.json()).toEqual(json);
			expect(fetcher.mock.calls[0][0]).toBe('http://127.0.0.1:8080/' + target);
		}
		const { response, fetcher } = await change();
		expect(response.status).toBe(200);
		const [url, options] = fetcher.mock.calls[0];
		expect(url).toBe('http://127.0.0.1:8080/' + priced);
		expect(options?.method).toBe('PUT');
		expect(await new Response(options?.body).json()).toEqual(terms);
		expect(new Headers(options?.headers).get('X-Sauna-CSRF') === csrf).toBe(true);
	});
	it("refuses other routes, including the other screen's", async () => {
		for (const [target, method] of [
			[`staff/facilities/${id(1)}/inventory-blocks`, 'GET'],
			[`staff/facilities/${id(1)}/inventory-resources`, 'GET'],
			[products, 'PUT'],
			[`${products}/${id(2)}`, 'GET'],
			[`${products}/${id(2)}/offering`, 'GET'],
			[priced, 'POST'],
			[priced, 'PATCH'],
			[priced + '-changes', 'PUT'],
			[priced + '/now', 'GET'],
			[`${products}/x/price`, 'GET']
		]) {
			const { response, fetcher } = await run(target, { method });
			expect(response.status, method + target).toBe(404);
			expect(fetcher).not.toHaveBeenCalled();
		}
	});
	it('refuses unsafe requests, ambiguous amounts and unknown queries before the API', async () => {
		for (const [status, headers] of [
			[403, { Origin: null }],
			[403, { 'X-Sauna-CSRF': null }],
			[403, { 'Sec-Fetch-Site': 'cross-site' }],
			[401, { Cookie: null }],
			[400, { 'Idempotency-Key': id(9) }],
			[400, { 'Content-Type': 'text/plain' }]
		] as [number, Record<string, string | null>][]) {
			const { response, fetcher } = await change(terms, { headers });
			expect(response.status).toBe(status);
			expect(fetcher).not.toHaveBeenCalled();
		}
		for (const body of [
			{ ...terms, unitPriceMinor: '1000000001' },
			{ ...terms, unitPriceMinor: '01' },
			{ ...terms, unitPriceMinor: 300 },
			{ ...terms, expectedRevision: -1 },
			{ ...terms, expectedRevision: 0.5 },
			{ ...terms, currency: 'USD' },
			{ unitPriceMinor: '300' },
			''
		])
			expect((await change(body)).response.status).toBe(400);
		for (const query of ['?limit=0', '?before=0', '?before=x', '?before=1&before=2', '?after=1'])
			expect((await run(priced + '-changes' + query)).response.status, query).toBe(400);
		expect((await run(priced + '?x=1')).response.status).toBe(400);
	});
	it('passes on a conflict and hides unexpected replies', async () => {
		const conflict = await change(terms, { reply: new Response('detail', { status: 409 }) });
		expect(conflict.response.status).toBe(409);
		expect(await conflict.response.text()).not.toContain('detail');
		for (const json of [
			{ ...price, userID: id(7) },
			{ ...price, unitPriceMinor: '-1' },
			{ ...price, unitPriceMinor: '9223372036854775808' },
			{ ...price, matchesHistory: undefined },
			{ ...price, revision: 0 }
		])
			expect((await change(terms, { reply: Response.json(json) })).response.status).toBe(503);
	});
});
