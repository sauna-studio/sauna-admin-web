import { describe, expect, it, vi } from 'vitest';
import { authOrigin } from './auth-proxy.js';
import { proxyShifts } from './shifts-proxy.js';

const csrf = 'c'.repeat(43);
const id = (n: number) => `aaaaaaaa-0000-4000-8000-00000000000${n}`;
const base = `staff/facilities/${id(1)}`;
const times = { startsAt: '2031-01-01T00:00:00Z', endsAt: '2031-01-01T08:00:00Z' };
const period = `?startsAt=${times.startsAt}&endsAt=2031-01-08T00:00:00Z`;
const shift = {
	id: id(3),
	personID: id(2),
	currentMember: true,
	kind: 'work',
	...times,
	cancelled: false,
	revision: 1
};
const member = { personID: id(2), role: 'staff', name: '佐藤', nameRevision: 1 };
const registration = { personID: id(2), kind: 'work', ...times };
const recorded = {
	revision: 1,
	changedBy: id(4),
	...times,
	cancelled: false,
	recordedAt: '2030-12-31T00:00:00.000001Z'
};

type Options = { body?: unknown; key?: string | null; reply?: unknown; status?: number };
async function run(method: string, target: string, { body, key, reply, status }: Options = {}) {
	const url = new URL('/shifts/api/' + target, authOrigin);
	const headers: Record<string, string> = {
		Host: url.host,
		Cookie: `__Host-sauna-staff-session=${'a'.repeat(43)}`,
		'Sec-Fetch-Site': 'same-origin',
		'Sec-Fetch-Mode': 'cors',
		'Sec-Fetch-Dest': 'empty'
	};
	if (method !== 'GET') Object.assign(headers, { Origin: authOrigin, 'X-Sauna-CSRF': csrf });
	if (body !== undefined) headers['Content-Type'] = 'application/json';
	if (key) headers['Idempotency-Key'] = key;
	const request = new Request(url, {
		method,
		headers,
		body: body === undefined ? undefined : JSON.stringify(body)
	});
	const fetcher = vi
		.fn<typeof fetch>()
		.mockResolvedValue(Response.json(reply ?? {}, { status: status ?? 200 }));
	const path = url.pathname.slice('/shifts/api/'.length);
	return { response: await proxyShifts(request, url, path, fetcher), fetcher };
}

describe('fixed staff shift BFF', () => {
	it.each([
		['GET', 'staff/facilities', undefined, null, { facilities: [] }],
		['GET', `${base}/shifts${period}`, undefined, null, { shifts: [shift] }],
		[
			'GET',
			`${base}/shifts${period}&after=${id(3)}&afterStartsAt=${times.startsAt}`,
			undefined,
			null,
			{ shifts: [], next: { after: id(3), afterStartsAt: times.startsAt } }
		],
		['POST', `${base}/shifts`, registration, id(9), shift],
		['PUT', `${base}/shifts/${id(3)}`, { expectedRevision: 1, ...times }, null, shift],
		['POST', `${base}/shifts/${id(3)}/cancel`, { expectedRevision: 1 }, null, shift],
		['GET', `${base}/shifts/${id(3)}/changes?before=2`, undefined, null, { changes: [recorded] }],
		['GET', `${base}/members`, undefined, null, { members: [member] }],
		['PUT', `${base}/members/${id(2)}/name`, { expectedRevision: 0, name: '佐藤' }, null, member]
	])('forwards %s %s', async (method, target, body, key, reply) => {
		const { response, fetcher } = await run(method, target, { body, key, reply });
		expect(response.status).toBe(200);
		expect(await response.json()).toEqual(reply);
		expect(response.headers.get('Cache-Control')).toBe('no-store');
		const [url, options] = fetcher.mock.calls[0];
		expect(url).toBe('http://127.0.0.1:8080/' + target);
		expect(new Headers(options?.headers).get('Idempotency-Key')).toBe(key);
	});

	it('refuses other routes, methods and incomplete positions', async () => {
		for (const [method, target, status] of [
			['DELETE', `${base}/shifts/${id(3)}`, 404],
			['GET', `${base}/shifts/${id(3)}`, 404],
			['GET', `${base}/shifts/${id(3)}/cancel`, 404],
			['POST', `${base}/shifts/${id(3)}/changes`, 404],
			['GET', `${base}/shifts/x/changes`, 404],
			['GET', `${base}/members/${id(2)}`, 404],
			['GET', `${base}/products`, 404],
			['GET', `${base}/constructor`, 404],
			['GET', 'staff/facilities/x/shifts', 404],
			['GET', `${base}/shifts`, 400],
			['GET', `${base}/shifts${period}&after=${id(3)}`, 400],
			['GET', `${base}/shifts${period}&person=${id(2)}`, 400],
			['GET', `${base}/members?before=1`, 400]
		] as const) {
			const { response, fetcher } = await run(method, target);
			expect(response.status, `${method} ${target}`).toBe(status);
			expect(fetcher).not.toHaveBeenCalled();
		}
	});

	it('refuses requests that the API would refuse', async () => {
		const leave = { ...registration, kind: 'leave', leaveCategory: 'paid' };
		for (const [body, key] of [
			[registration, null],
			[{ ...registration, leaveCategory: 'paid' }, id(9)],
			[{ ...leave, leaveCategory: undefined }, id(9)],
			[{ ...leave, leaveCategory: 'illness' }, id(9)],
			[{ ...registration, endsAt: '2031-01-02T00:01:00Z' }, id(9)],
			[{ ...leave, endsAt: '2031-04-04T00:01:00Z' }, id(9)],
			[{ ...registration, endsAt: times.startsAt }, id(9)],
			[{ ...registration, note: 'private' }, id(9)]
		] as const) {
			const { response, fetcher } = await run('POST', `${base}/shifts`, { body, key });
			expect(response.status).toBe(400);
			expect(fetcher).not.toHaveBeenCalled();
		}
		const long = { ...leave, endsAt: '2031-04-04T00:00:00Z' };
		expect(
			(await run('POST', `${base}/shifts`, { body: long, key: id(9), reply: shift })).response
				.status
		).toBe(200);
	});

	it('does not pass on replies with unexpected personal data', async () => {
		for (const [target, reply] of [
			[`${base}/shifts${period}`, { shifts: [{ ...shift, email: 'x@example.com' }] }],
			[`${base}/shifts${period}`, { shifts: [{ ...shift, leaveCategory: 'paid' }] }],
			[`${base}/members`, { members: [{ ...member, phone: '1' }] }]
		] as const)
			expect((await run('GET', target, { reply })).response.status).toBe(503);
		expect((await run('GET', `${base}/members`, { status: 409 })).response.status).toBe(409);
	});
});
