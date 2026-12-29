import { afterEach, describe, expect, it, vi } from 'vitest';
import { messagesClient, type Range } from './client.js';
import { messageText } from './schemas.js';

const id = (n: number) => `aaaaaaaa-0000-4000-8000-00000000000${n}`;
const moment = '2031-01-01T00:00:00.000001Z';
const conversation = {
	reservationID: id(2),
	status: 'expired',
	products: ['サウナ'],
	startsAt: moment,
	endsAt: moment,
	lastNumber: 9,
	lastMessageAt: moment,
	waiting: false
};

async function read(numbers: number[], range?: Range, change = {}) {
	vi.stubGlobal('window', { location: { origin: 'http://localhost:5174' } });
	const messages = numbers.map((number) => ({
		number,
		from: 'customer',
		text: 'a',
		sentAt: moment
	}));
	const reply = { conversation: { ...conversation, ...change }, messages, more: false };
	vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockResolvedValue(Response.json(reply)));
	const page = await messagesClient('c'.repeat(43), new AbortController().signal).messages(
		id(1),
		id(2),
		range
	);
	return page.messages.map(({ number }) => number);
}
afterEach(() => vi.unstubAllGlobals());

describe('staff messages', () => {
	it('accepts only pages of this booking without gaps in the requested direction', async () => {
		expect(await read([9, 8])).toEqual([9, 8]);
		expect(await read([])).toEqual([]);
		expect(await read([4, 3], { before: 5 })).toEqual([4, 3]);
		expect(await read([6, 7], { after: 5 })).toEqual([6, 7]);
		for (const [numbers, range] of [
			[[9, 7], undefined],
			[[8, 9], undefined],
			[[3], { before: 5 }],
			[[7], { after: 5 }],
			[[6, 6], { after: 5 }]
		] as [number[], Range?][])
			await expect(read(numbers, range)).rejects.toThrow();
		await expect(read([9], undefined, { reservationID: id(3) })).rejects.toThrow();
	});

	it('prepares the text like the API and explains what it would refuse', () => {
		expect(messageText(' 一行目\r\n二行目\t終わり\n')).toEqual({ text: '一行目\n二行目 終わり' });
		// Counted as code points, not as UTF-16 units.
		expect(messageText('👨‍👩‍👧' + '𠮷'.repeat(995))).toEqual({ text: '👨‍👩‍👧' + '𠮷'.repeat(995) });
		expect(messageText('𠮷'.repeat(1001))).toMatchObject({ count: 1001 });
		for (const text of ['', ' \n ', '\u200b\u200d', '\u2800'])
			expect(messageText(text)).toMatchObject({ problem: '返信を入力してください。' });
		for (const text of ['a\u0000b', 'a\u202eb', 'a\u2028b'])
			expect(messageText(text)).toMatchObject({ problem: expect.stringContaining('使えない文字') });
	});
});
