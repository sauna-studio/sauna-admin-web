import { describe, expect, it, vi } from 'vitest';
import { authOrigin } from './auth-proxy.js';
import { proxyMessages } from './messages-proxy.js';

const id = (n: number) => `aaaaaaaa-0000-4000-8000-00000000000${n}`;
const base = `staff/facilities/${id(1)}`;
const booking = `${base}/reservations/${id(2)}/messages`;
const moment = '2031-01-01T00:00:00.000001Z';
const conversation = {
	reservationID: id(2),
	status: 'confirmed',
	products: ['朝のサウナ'],
	startsAt: moment,
	endsAt: '2031-01-01T02:00:00.000000Z',
	lastNumber: 2,
	lastMessageAt: moment,
	waiting: true
};
const question = { number: 1, from: 'customer', text: '質問', sentAt: moment };
const answer = {
	number: 2,
	from: 'facility',
	text: '回答',
	sentAt: moment,
	senderID: id(3),
	senderName: '佐藤'
};
const page = { conversation, messages: [answer, question], more: false };
const list = '?waiting=true&limit=20';

type Options = { body?: unknown; key?: string; reply?: unknown; status?: number };
async function run(method: string, target: string, options: Options = {}) {
	const { body, key, reply, status = 200 } = options;
	const url = new URL('/messages/api/' + target, authOrigin);
	const headers: Record<string, string> = {
		Host: url.host,
		Cookie: `__Host-sauna-staff-session=${'a'.repeat(43)}`,
		'Sec-Fetch-Site': 'same-origin',
		'Sec-Fetch-Mode': 'cors',
		'Sec-Fetch-Dest': 'empty'
	};
	if (method !== 'GET')
		Object.assign(headers, { Origin: authOrigin, 'X-Sauna-CSRF': 'c'.repeat(43) });
	if (body !== undefined) headers['Content-Type'] = 'application/json';
	if (key) headers['Idempotency-Key'] = key;
	const request = new Request(url, {
		method,
		headers,
		body: body === undefined ? undefined : JSON.stringify(body)
	});
	const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json(reply ?? {}, { status }));
	const path = url.pathname.slice('/messages/api/'.length);
	return { response: await proxyMessages(request, url, path, fetcher), fetcher };
}

describe('fixed staff message BFF', () => {
	it.each([
		['GET', 'staff/facilities', undefined, undefined, { facilities: [] }],
		[
			'GET',
			`${base}/conversations${list}`,
			undefined,
			undefined,
			{ conversations: [conversation] }
		],
		[
			'GET',
			`${base}/conversations?waiting=false&limit=20&after=${id(2)}&afterMessageAt=${moment}`,
			undefined,
			undefined,
			{ conversations: [], next: { after: id(2), afterMessageAt: moment } }
		],
		['GET', booking, undefined, undefined, page],
		['GET', booking + '?after=2', undefined, undefined, { ...page, messages: [] }],
		['POST', booking, { seenNumber: 0, text: '案内' }, id(9), { number: 3 }],
		['POST', booking + '/dismiss', { seenNumber: 2 }, undefined, conversation]
	])('forwards %s %s', async (method, target, body, key, reply) => {
		const { response, fetcher } = await run(method, target, { body, key, reply });
		expect(response.status).toBe(200);
		expect(await response.json()).toEqual(reply);
		const [url, init] = fetcher.mock.calls[0];
		expect(url).toBe('http://127.0.0.1:8080/' + target);
		expect(new Headers(init?.headers).get('Idempotency-Key')).toBe(key ?? null);
	});

	it('refuses other routes, incomplete positions and unexpected fields', async () => {
		for (const [method, target, status, options] of [
			['GET', `${base}/reservations/${id(2)}`, 404],
			['GET', booking + '/dismiss', 404],
			['PUT', booking, 404],
			['GET', `${base}/conversations/${id(2)}${list}`, 404],
			['GET', `${base}/reservations/x/messages`, 404],
			['GET', `${base}/members`, 404],
			['GET', `${base}/conversations`, 400],
			['GET', `${base}/conversations${list}&after=${id(2)}`, 400],
			[
				'GET',
				`${base}/conversations${list}&after=${id(2)}&afterMessageAt=2031-01-01T00:00:00Z`,
				400
			],
			['GET', `${base}/conversations${list}&person=${id(3)}`, 400],
			['GET', booking + '?before=2&after=1', 400],
			['GET', booking + '?after=2147483648', 400],
			['POST', booking, 400, { body: { seenNumber: 1, text: 'a' } }],
			['POST', booking, 400, { body: { text: 'a' }, key: id(9) }],
			['POST', booking, 400, { body: { seenNumber: 1, text: 'a', senderID: id(3) }, key: id(9) }],
			['POST', booking + '/dismiss', 400, { body: { seenNumber: 0 } }],
			['POST', booking + '/dismiss', 400, { body: { seenNumber: 1 }, key: id(9) }]
		] as [string, string, number, Options?][]) {
			const { response, fetcher } = await run(method, target, options);
			expect(response.status, `${method} ${target}`).toBe(status);
			expect(fetcher).not.toHaveBeenCalled();
		}
	});

	it('does not pass on the customer, amounts or another booking', async () => {
		for (const [target, reply] of [
			[booking, { ...page, messages: [{ ...question, senderID: id(4) }] }],
			[booking, { ...page, messages: [{ ...answer, senderID: undefined }] }],
			[booking, { ...page, conversation: { ...conversation, reservationID: id(5) } }],
			[booking, { ...page, conversation: { ...conversation, totalMinor: '1' } }],
			[`${base}/conversations${list}`, { conversations: [{ ...conversation, userID: id(4) }] }]
		] as const)
			expect((await run('GET', target, { reply })).response.status).toBe(503);
		const long = {
			...page,
			messages: Array.from({ length: 50 }, (_, index) => ({
				...question,
				number: 60 - index,
				text: '👨'.repeat(1000)
			}))
		};
		expect((await run('GET', booking, { reply: long })).response.status).toBe(200);
	});
});
