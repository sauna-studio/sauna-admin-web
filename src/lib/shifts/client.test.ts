import { afterEach, describe, expect, it, vi } from 'vitest';
import { shiftsClient } from './client.js';

const id = (n: number) => `aaaaaaaa-0000-4000-8000-00000000000${n}`;
const shift = (n: number, hour: number) => ({
	id: id(n),
	personID: id(9),
	currentMember: true,
	kind: 'work',
	startsAt: `2031-01-01T0${hour}:00:00Z`,
	endsAt: '2031-01-01T09:00:00Z',
	cancelled: false
});
const at = (n: number, hour: number) => ({
	after: id(n),
	afterStartsAt: `2031-01-01T0${hour}:00:00Z`
});

function answer(...pages: object[]) {
	vi.stubGlobal('window', { location: { origin: 'http://localhost:5174' } });
	const fetcher = vi.fn<typeof fetch>();
	for (const page of pages) fetcher.mockResolvedValueOnce(Response.json(page));
	vi.stubGlobal('fetch', fetcher);
	const load = () =>
		shiftsClient('c'.repeat(43), new AbortController().signal).shifts(
			id(1),
			'2031-01-01T00:00:00Z',
			'2031-01-08T00:00:00Z'
		);
	return { load, fetcher };
}
afterEach(() => vi.unstubAllGlobals());

describe('reading every entry of a week', () => {
	it('passes both parts of the position and keeps an entry that moved only once', async () => {
		const { load, fetcher } = answer(
			{ shifts: [shift(1, 1), shift(2, 2)], next: at(2, 2) },
			// The first entry was moved behind the position in the meantime.
			{ shifts: [shift(3, 3), shift(1, 4)] }
		);
		const found = await load();
		expect(found.map((item) => [item.id, item.startsAt.slice(11, 13)])).toEqual([
			[id(2), '02'],
			[id(3), '03'],
			[id(1), '04']
		]);
		const second = fetcher.mock.calls[1][0];
		const query = new URL(second instanceof Request ? second.url : String(second)).searchParams;
		expect(query.get('after')).toBe(id(2));
		expect(query.get('afterStartsAt')).toBe('2031-01-01T02:00:00Z');
	});
	it('gives up instead of reading for ever', async () => {
		const pages = Array.from({ length: 60 }, () => ({ shifts: [shift(1, 1)], next: at(1, 1) }));
		const { load, fetcher } = answer(...pages);
		await expect(load()).rejects.toThrow();
		expect(fetcher).toHaveBeenCalledTimes(50);
	});
});
