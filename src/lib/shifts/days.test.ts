import { describe, expect, it } from 'vitest';
import {
	changeLabel,
	dayInJapan,
	distinctLabel,
	kindLabel,
	partsByDay,
	progress,
	startOfDay
} from './days.js';
import type { Shift } from './schemas.js';

const id = (n: number) => `aaaaaaaa-0000-4000-8000-00000000000${n}`;
const shift = (startsAt: string, endsAt: string, change: Partial<Shift> = {}): Shift => ({
	id: id(1),
	personID: id(2),
	currentMember: true,
	kind: 'work',
	startsAt,
	endsAt,
	cancelled: false,
	...change
});

describe('staff entries by day in Japan', () => {
	it('uses Japanese midnight whatever the device uses', () => {
		expect(startOfDay('2031-01-01')).toBe('2030-12-31T15:00:00Z');
		expect(dayInJapan(Date.parse('2030-12-31T15:00:00Z'))).toBe('2031-01-01');
		expect(dayInJapan(Date.parse('2030-12-31T14:59:59Z'))).toBe('2030-12-31');
	});
	it('shows a night shift on both days and marks where it continues', () => {
		const night = shift('2031-01-01T13:00:00Z', '2031-01-01T21:00:00Z');
		const days = partsByDay([night], '2031-01-01', 3);
		expect(days.map(({ parts }) => parts.length)).toEqual([1, 1, 0]);
		expect(days[0].parts[0]).toMatchObject({
			from: '22:00',
			through: '24:00',
			before: false,
			after: true
		});
		expect(days[1].parts[0]).toMatchObject({
			from: '0:00',
			through: '6:00',
			before: true,
			after: false
		});
	});
	it('ends an entry at midnight without starting the next day', () => {
		const evening = shift('2031-01-01T08:30:00Z', '2031-01-01T15:00:00Z');
		const days = partsByDay([evening], '2031-01-01', 2);
		expect(days[0].parts[0]).toMatchObject({ from: '17:30', through: '24:00', after: false });
		expect(days[1].parts).toEqual([]);
	});
	it('fills every day of a long leave', () => {
		const leave = shift('2030-12-30T15:00:00Z', '2031-01-09T15:00:00Z', { kind: 'leave' });
		const days = partsByDay([leave], '2031-01-01', 7);
		expect(days.every(({ parts }) => parts[0].before && parts[0].through === '24:00')).toBe(true);
	});
});

describe('labels', () => {
	it('hides nothing and invents nothing about leave', () => {
		expect(kindLabel({ kind: 'work' })).toBe('勤務');
		expect(kindLabel({ kind: 'leave' })).toBe('休み');
		expect(kindLabel({ kind: 'leave', leaveCategory: 'paid' })).toBe('有給休暇');
	});
	it('tells people with the same name or without a name apart', () => {
		const people = [
			{ personID: id(1), name: '佐藤' },
			{ personID: id(2), name: '佐藤' },
			{ personID: id(3), name: '鈴木' },
			{ personID: id(4) }
		];
		expect(people.map((person) => distinctLabel(person, people))).toEqual([
			'佐藤（ID末尾 0001）',
			'佐藤（ID末尾 0002）',
			'鈴木',
			'名前が未登録（ID末尾 0004）'
		]);
		// The same person's other entries are not another person.
		expect(distinctLabel(people[2], [people[2], { ...people[2] }])).toBe('鈴木');
	});
	it('knows whether an entry has begun or is over', () => {
		const entry = shift('2031-01-01T00:00:00Z', '2031-01-01T08:00:00Z');
		const at = (time: string) => progress(entry, Date.parse(time));
		expect(at('2030-12-31T23:59:59Z')).toBe('planned');
		expect(at('2031-01-01T00:00:00Z')).toBe('running');
		expect(at('2031-01-01T08:00:00Z')).toBe('over');
	});
	it('names what each change did', () => {
		const change = {
			revision: 1,
			changedBy: id(1),
			startsAt: '2031-01-01T00:00:00Z',
			endsAt: '2031-01-01T08:00:00Z',
			cancelled: false,
			recordedAt: '2031-01-01T00:00:00.000000Z'
		};
		expect(changeLabel(change)).toBe('登録');
		expect(changeLabel({ ...change, revision: 2 })).toBe('変更');
		expect(changeLabel({ ...change, revision: 3, cancelled: true })).toBe('取消');
	});
});
