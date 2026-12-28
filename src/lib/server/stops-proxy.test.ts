import { describe, expect, it, vi } from 'vitest';
import { authOrigin } from './auth-proxy.js';
import { proxyStops } from './stops-proxy.js';

const token = 'a'.repeat(43);
const csrf = 'c'.repeat(43);
const id = (n: number) => `aaaaaaaa-0000-4000-8000-00000000000${n}`;
const base = `staff/facilities/${id(1)}`;
const blocks = `${base}/inventory-blocks`;
const period = '?startsAt=2031-01-01T00:00:00Z&endsAt=9999-12-31T23:59:00Z';
const cookie = `__Host-sauna-staff-session=${token}`;
const terms = {
	scope: 'resource',
	resourceID: id(2),
	startsAt: '2031-01-01T00:00:00Z',
	endsAt: '2031-01-02T00:00:00Z',
	reason: 'flood'
};
const stop = {
	id: id(3),
	facilityID: id(1),
	scope: 'resource',
	resourceID: id(2),
	startsAt: '2031-01-01T00:00:00.000000Z',
	endsAt: '2031-01-02T00:00:00.000000Z',
	registration: { reason: 'flood', recordedAt: '2030-12-31T00:00:00.000001Z' }
};
const reads: [string, object][] = [
	['staff/facilities', { facilities: [{ id: id(1), name: 'Riverside', role: 'manager' }] }],
	[
		`${base}/inventory-resources`,
		{ resources: [{ id: id(2), kind: 'sauna', name: 'Hut', capacity: 4, enabled: false }] }
	],
	[blocks + period, { blocks: [stop], next: id(3) }],
	[`${blocks}/${id(3)}/affected-bookings`, { bookings: [] }]
];

type Options = {
	method?: string;
	body?: string;
	headers?: Record<string, string | null>;
	reply?: Response;
};
async function run(target: string, { method = 'GET', body, headers = {}, reply }: Options = {}) {
	const url = new URL('/stops/api/' + target, authOrigin);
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
	const fetcher = vi.fn<typeof fetch>().mockResolvedValue(reply ?? Response.json(stop));
	const path = url.pathname.slice('/stops/api/'.length);
	return { response: await proxyStops(request, url, path, fetcher), fetcher };
}
const register = (body: object | string = terms, options: Options = {}) =>
	run(blocks, {
		method: 'POST',
		body: typeof body === 'string' ? body : JSON.stringify(body),
		...options,
		headers: { 'Idempotency-Key': id(9), ...options.headers }
	});

describe('fixed staff stop BFF', () => {
	it.each(reads)('forwards the read %s without a CSRF token', async (target, json) => {
		const { response, fetcher } = await run(target, { reply: Response.json(json) });
		expect(response.status).toBe(200);
		expect(await response.json()).toEqual(json);
		expect(response.headers.get('Cache-Control')).toBe('no-store');
		expect(fetcher).toHaveBeenCalledTimes(1);
		const [url, options] = fetcher.mock.calls[0];
		expect(url).toBe('http://127.0.0.1:8080/' + target);
		const sent = new Headers(options?.headers);
		expect([...sent.keys()].sort()).toEqual(['cookie', 'origin']);
		expect(sent.get('Cookie') === cookie).toBe(true);
	});
	it('forwards each change once with only its own headers and body', async () => {
		const created = await register();
		expect(created.response.status).toBe(200);
		const [url, options] = created.fetcher.mock.calls[0];
		expect(url).toBe('http://127.0.0.1:8080/' + blocks);
		expect(await new Response(options?.body).json()).toEqual(terms);
		const sent = new Headers(options?.headers);
		expect(sent.get('Idempotency-Key')).toBe(id(9));
		expect(sent.get('X-Sauna-CSRF') === csrf).toBe(true);

		const release = { releasedAt: '2031-01-01T00:00:00.000000Z' };
		const released = await run(`${blocks}/${id(3)}/release`, {
			method: 'POST',
			reply: Response.json({ ...stop, release })
		});
		expect(released.response.status).toBe(200);
		expect(released.fetcher.mock.calls[0][1]?.body).toBeUndefined();
	});
	it('rejects other routes and methods', async () => {
		for (const [target, method] of [
			['staff/facilities', 'POST'],
			['facilities', 'GET'],
			['staff/products', 'GET'],
			[`staff/facilities/${id(1)}`, 'GET'],
			[`${base}/products`, 'GET'],
			[`${base}/inventory-resources`, 'POST'],
			[`${blocks}/${id(3)}`, 'GET'],
			[`${blocks}/${id(3)}/release`, 'GET'],
			[`${blocks}/${id(3)}/release/again`, 'POST'],
			[`${blocks}/${id(3)}/affected-bookings`, 'POST'],
			[`${blocks}/not-an-id/release`, 'POST'],
			[`${blocks}/`, 'GET'],
			['staff/facilities/not-an-id/inventory-resources', 'GET'],
			['staff/facilities/%2e%2e/inventory-resources', 'GET']
		]) {
			const { response, fetcher } = await run(target, { method });
			expect(response.status, target).toBe(404);
			expect(fetcher).not.toHaveBeenCalled();
		}
	});
	it('requires a same-origin API request with one session and a CSRF token for changes', async () => {
		const cases: [number, Options][] = [
			[403, { headers: { 'Sec-Fetch-Site': 'cross-site' } }],
			[403, { headers: { 'Sec-Fetch-Mode': 'navigate' } }],
			[403, { headers: { Origin: 'http://localhost:5173' } }],
			[404, { headers: { Host: '127.0.0.1:5174' } }],
			[401, { headers: { Cookie: `__Host-sauna-customer-session=${token}` } }],
			[400, { headers: { Cookie: `${cookie}; ${cookie}` } }],
			[400, { headers: { Cookie: '__Host-sauna-staff-session=short' } }],
			[400, { headers: { 'Idempotency-Key': id(9) } }]
		];
		for (const [status, options] of cases) {
			const { response, fetcher } = await run('staff/facilities', options);
			expect(response.status).toBe(status);
			expect(fetcher).not.toHaveBeenCalled();
		}
		for (const [status, headers] of [
			[403, { Origin: null }],
			[403, { 'X-Sauna-CSRF': null }],
			[403, { 'X-Sauna-CSRF': 'short' }],
			[400, { 'Idempotency-Key': null }],
			[400, { 'Idempotency-Key': 'x' }],
			[400, { 'Content-Type': 'text/plain' }],
			[400, { 'Content-Encoding': 'gzip' }]
		] as [number, Record<string, string | null>][]) {
			const { response, fetcher } = await register(terms, { headers });
			expect(response.status).toBe(status);
			expect(fetcher).not.toHaveBeenCalled();
		}
	});
	it('rejects ambiguous conditions, queries and bodies before the API', async () => {
		const { resourceID, ...withoutResource } = terms;
		for (const body of [
			withoutResource,
			{ ...withoutResource, scope: 'facility', resourceID },
			{ ...terms, resourceID: null },
			{ ...terms, reason: 'party' },
			{ ...terms, note: 'text' },
			{ ...terms, endsAt: terms.startsAt },
			{ ...terms, endsAt: '2031-02-30T00:00:00Z' },
			{ ...terms, startsAt: '2031-01-01T00:00:30Z' },
			'{',
			''
		]) {
			const { response, fetcher } = await register(body);
			expect(response.status).toBe(400);
			expect(fetcher).not.toHaveBeenCalled();
		}
		for (const target of [
			'staff/facilities?limit=0',
			'staff/facilities?limit=101',
			'staff/facilities?limit=1&limit=1',
			'staff/facilities?after=x',
			'staff/facilities?role=owner',
			blocks,
			blocks + '?startsAt=2031-01-01T00:00:00Z'
		]) {
			const { response, fetcher } = await run(target);
			expect(response.status, target).toBe(400);
			expect(fetcher).not.toHaveBeenCalled();
		}
		for (const [target, body] of [
			[`${blocks}/${id(3)}/release`, '{}'],
			[`${blocks}/${id(3)}/release?force=true`, undefined]
		]) {
			const { response } = await run(target!, { method: 'POST', body });
			expect(response.status).toBe(400);
		}
	});
	it('accepts a long page of affected bookings', async () => {
		const line = {
			productID: id(4),
			productKind: 'shared_sauna',
			resourceID: id(2),
			startsAt: stop.startsAt,
			endsAt: stop.endsAt,
			count: 1
		};
		const bookings = Array.from({ length: 50 }, () => ({
			id: id(5),
			expired: false,
			allocations: Array.from({ length: 16 }, () => line)
		}));
		const reply = Response.json({ bookings });
		expect(JSON.stringify({ bookings }).length).toBeGreaterThan(128 * 1024);
		const { response } = await run(`${blocks}/${id(3)}/affected-bookings?limit=50`, { reply });
		expect(response.status).toBe(200);
	});
	it('hides upstream details and unexpected replies', async () => {
		for (const [status, expected] of [
			[400, 400],
			[401, 401],
			[404, 404],
			[409, 409],
			[429, 429],
			[500, 503],
			[204, 503]
		]) {
			const reply = new Response(status === 204 ? null : 'secret detail', { status });
			const { response } = await register(terms, { reply });
			expect(response.status).toBe(expected);
			expect(await response.json()).toEqual({
				message: 'スタッフ用の操作を完了できませんでした。'
			});
		}
		for (const json of [
			{ ...stop, facilityID: id(8) },
			{ ...stop, userID: id(7) },
			{ ...stop, scope: 'facility' },
			{ ...stop, startsAt: '2031-01-01T00:00:00Z' }
		]) {
			expect((await register(terms, { reply: Response.json(json) })).response.status).toBe(503);
			const listed = await run(blocks + period, { reply: Response.json({ blocks: [stop, json] }) });
			expect(listed.response.status).toBe(503);
		}
		const failed = vi.fn<typeof fetch>().mockRejectedValue(new Error('down'));
		const url = new URL('/stops/api/staff/facilities', authOrigin);
		const headers = {
			Host: url.host,
			Cookie: cookie,
			'Sec-Fetch-Site': 'same-origin',
			'Sec-Fetch-Mode': 'cors',
			'Sec-Fetch-Dest': 'empty'
		};
		const response = await proxyStops(
			new Request(url, { headers }),
			url,
			'staff/facilities',
			failed
		);
		expect(response.status).toBe(503);
	});
	it('forwards a cancellation with its key and a booking lookup without one', async () => {
		const cancellations = `${base}/reservation-cancellations`;
		const request = { reservationID: id(4), reason: 'flood', currency: 'JPY', refundMinor: '3200' };
		const acceptedAt = '2031-01-01T00:00:00.000001Z';
		const receipt = { currency: 'JPY', refundMinor: '3200', reason: 'flood', acceptedAt };
		const available = {
			state: 'available',
			currency: 'JPY',
			totalMinor: '3200',
			refundMinor: '3200',
			uncoveredAllocations: 0
		};
		const post = (suffix: string, body: object, json: object, key: string | null) =>
			run(cancellations + suffix, {
				method: 'POST',
				body: JSON.stringify(body),
				headers: { 'Idempotency-Key': key },
				reply: Response.json(json)
			});
		const booking = { reservationID: id(4) };
		const sent = await post('', request, receipt, id(9));
		expect(sent.response.status).toBe(200);
		expect(sent.fetcher.mock.calls[0][0]).toBe('http://127.0.0.1:8080/' + cancellations);
		expect(new Headers(sent.fetcher.mock.calls[0][1]?.headers).get('Idempotency-Key')).toBe(id(9));
		expect((await post('/preview', booking, available, null)).response.status).toBe(200);

		for (const [suffix, body, key, status] of [
			['', request, null, 400],
			['', { ...request, refundMinor: '0' }, id(9), 400],
			['', { ...request, reason: 'storm' }, id(9), 400],
			['', { ...request, feeMinor: '0' }, id(9), 400],
			['/preview', booking, id(9), 400],
			['/preview', request, null, 400],
			['/receipt', { ...booking, requestID: id(9) }, null, 404]
		] as const) {
			const refused = await post(suffix, body, receipt, key);
			expect(refused.response.status).toBe(status);
			expect(refused.fetcher).not.toHaveBeenCalled();
		}
		expect((await run(cancellations + '/preview')).response.status).toBe(404);
		// Replies that would show a wrong amount, or more than staff may see, are not passed on.
		for (const reply of [
			{ ...available, refundMinor: '1000' },
			{ ...available, refundMinor: undefined },
			{ ...available, state: 'started' },
			{ ...available, userID: id(5) },
			{ ...available, state: 'accepted', uncoveredAllocations: undefined, acceptedAt },
			{ state: 'needs_review', currency: 'JPY', totalMinor: '3200', acceptedBy: 'customer' }
		])
			expect((await post('/preview', booking, reply, null)).response.status).toBe(503);
		const { response } = await post('', request, { ...receipt, decidedBy: id(5) }, id(9));
		expect(response.status).toBe(503);
	});
});
