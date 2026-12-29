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
	refundStatus: 'pending'
};

async function run(method: string, target: string, reply: unknown = {}, status = 200) {
	const url = new URL('/refunds/api/' + target, authOrigin);
	const request = new Request(url, {
		method,
		headers: {
			Host: url.host,
			Cookie: `__Host-sauna-staff-session=${'a'.repeat(43)}`,
			'Sec-Fetch-Site': 'same-origin',
			'Sec-Fetch-Mode': 'cors',
			'Sec-Fetch-Dest': 'empty',
			...(method === 'GET' ? {} : { Origin: authOrigin, 'X-Sauna-CSRF': 'c'.repeat(43) })
		}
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
