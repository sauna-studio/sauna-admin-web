import { describe, expect, it, vi } from 'vitest';
import { authOrigin } from './auth-proxy.js';
import { proxyRefunds } from './refunds-proxy.js';

const id = (n: number) => `aaaaaaaa-0000-4000-8000-00000000000${n}`;
const list = `staff/facilities/${id(1)}/reservation-cancellations`;
const moment = '2031-01-01T00:00:00.000001Z';
const refund = {
	reservationID: id(2),
	acceptedAt: moment,
	acceptedBy: 'customer',
	firstUseAt: moment,
	paidAt: moment,
	currency: 'JPY',
	totalMinor: '1000',
	refundMinor: '1000',
	refundStatus: 'pending',
	problems: [],
	revision: 0,
	seats: 'held'
};
const record = {
	reservationID: id(2),
	expectedRevision: 0,
	problems: ['failed'],
	outcome: 'refunded_in_stripe'
};

async function run(
	method: string,
	target: string,
	reply: unknown = {},
	status = 200,
	body?: unknown
) {
	const url = new URL('/refunds/api/' + target, authOrigin);
	const request = new Request(url, {
		method,
		headers: {
			Host: url.host,
			Cookie: `__Host-sauna-staff-session=${'a'.repeat(43)}`,
			'Sec-Fetch-Site': 'same-origin',
			'Sec-Fetch-Mode': 'cors',
			'Sec-Fetch-Dest': 'empty',
			...(method === 'GET' ? {} : { Origin: authOrigin, 'X-Sauna-CSRF': 'c'.repeat(43) }),
			...(body === undefined ? {} : { 'Content-Type': 'application/json' })
		},
		body: body === undefined ? undefined : JSON.stringify(body)
	});
	const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json(reply, { status }));
	const path = url.pathname.slice('/refunds/api/'.length);
	return { response: await proxyRefunds(request, url, path, fetcher), fetcher };
}

describe('fixed refund status BFF', () => {
	it.each([
		['staff/facilities', { facilities: [] }],
		[list + '?attention=true&limit=20', { cancellations: [refund] }],
		[
			`${list}?attention=false&limit=20&after=${id(2)}&afterAcceptedAt=${moment}`,
			{ cancellations: [], next: { after: id(2), afterAcceptedAt: moment } }
		]
	])('forwards GET %s', async (target, reply) => {
		const { response, fetcher } = await run('GET', target, reply);
		expect(response.status).toBe(200);
		expect(await response.json()).toEqual(reply);
		expect(fetcher.mock.calls[0][0]).toBe('http://127.0.0.1:8080/' + target);
	});

	it('cannot cancel a booking and refuses other routes and incomplete positions', async () => {
		for (const [method, target, status] of [
			['POST', list, 404],
			['GET', list + '/preview', 404],
			['GET', list.replace(id(1), 'x') + '?attention=true&limit=20', 404],
			['GET', list, 400],
			['GET', list + '?attention=true', 400],
			['GET', list + '?attention=yes&limit=20', 400],
			['GET', list + '?attention=true&limit=50', 400],
			['GET', list + '?attention=true&attention=true&limit=20', 400],
			['GET', list + '?attention=true&limit=20&after=' + id(2), 400],
			['GET', list + '?attention=true&limit=20&afterAcceptedAt=' + moment, 400]
		] as const) {
			const { response, fetcher } = await run(method, target);
			expect([method, target, response.status]).toEqual([method, target, status]);
			expect(fetcher).not.toHaveBeenCalled();
		}
	});

	it('forwards a record and refuses anything that the screen cannot send', async () => {
		const receipt = { revision: 1, recordedAt: moment };
		const { response, fetcher } = await run('POST', list + '/resolution', receipt, 200, record);
		expect(response.status).toBe(200);
		expect(await response.json()).toEqual(receipt);
		expect(fetcher.mock.calls[0][0]).toBe('http://127.0.0.1:8080/' + list + '/resolution');
		for (const change of [
			{ outcome: 'done' },
			{ problems: ['unknown'] },
			{ expectedRevision: -1 },
			{ note: 'text' }
		]) {
			const refused = await run('POST', list + '/resolution', receipt, 200, {
				...record,
				...change
			});
			expect(refused.response.status).toBe(400);
			expect(refused.fetcher).not.toHaveBeenCalled();
		}
		const conflict = await run('POST', list + '/resolution', {}, 409, record);
		expect(conflict.response.status).toBe(409);
	});

	it('forwards a decision about seats without anything else', async () => {
		const receipt = { decidedAt: moment };
		const body = { reservationID: id(2), expectedRevision: 1 };
		const { response, fetcher } = await run('POST', list + '/seat-release', receipt, 200, body);
		expect(response.status).toBe(200);
		expect(fetcher.mock.calls[0][0]).toBe('http://127.0.0.1:8080/' + list + '/seat-release');
		for (const change of [{ expectedRevision: -1 }, { seats: 'released' }, { problems: [] }]) {
			const refused = await run('POST', list + '/seat-release', receipt, 200, {
				...body,
				...change
			});
			expect(refused.response.status).toBe(400);
		}
	});

	it('hides replies that contradict themselves or name a payment', async () => {
		for (const extra of [{ paymentID: 'pi_test' }, { refundedAt: moment }]) {
			const { response } = await run('GET', list + '?attention=true&limit=20', {
				cancellations: [{ ...refund, ...extra }]
			});
			expect(response.status).toBe(503);
			expect(await response.text()).not.toContain('pi_test');
		}
	});
});
