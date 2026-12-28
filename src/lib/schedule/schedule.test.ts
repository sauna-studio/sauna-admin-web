import { describe, expect, it } from 'vitest';
import {
	addDays,
	applyChanges,
	daysBetween,
	describeDays,
	differences,
	displayDay,
	displayHours,
	groupChanges,
	isDay,
	monthDays,
	monthInJapan,
	parseTime,
	shiftMonth
} from './days.js';
import { displayRule, parseRule, sameRule } from './rules.js';

const hours = { opensMinute: 540, closesMinute: 1080 };

describe('calendar days in Japan', () => {
	it('accepts only real days from 2000 to 2100', () => {
		for (const day of ['2000-01-01', '2032-02-29', '2100-12-31'])
			expect(isDay(day), day).toBe(true);
		for (const day of [
			'1999-12-31',
			'2101-01-01',
			'2031-02-29',
			'2100-02-29',
			'2031-13-01',
			'2031-1-1',
			''
		])
			expect(isDay(day), day).toBe(false);
	});
	it('counts across months, years and leap days', () => {
		expect(addDays('2031-12-31', 1)).toBe('2032-01-01');
		expect(daysBetween('2032-02-28', '2032-03-01')).toEqual([
			'2032-02-28',
			'2032-02-29',
			'2032-03-01'
		]);
		expect(daysBetween('2032-01-01', '2032-12-31')).toHaveLength(366);
		expect(daysBetween('2032-01-02', '2032-01-01')).toEqual([]);
		expect([shiftMonth('2031-12', 1), shiftMonth('2031-01', -1)]).toEqual(['2032-01', '2030-12']);
		expect(monthDays('2100-02')).toHaveLength(28);
		expect(monthDays('2100-12').at(-1)).toBe('2100-12-31');
		expect(displayDay('2031-01-01')).toBe('2031-01-01（水）');
	});
	it('uses the date in Japan, not UTC', () => {
		expect(monthInJapan(Date.parse('2030-12-31T14:59:59Z'))).toBe('2030-12');
		expect(monthInJapan(Date.parse('2030-12-31T15:00:00Z'))).toBe('2031-01');
	});
	it('reads and shows times', () => {
		expect(['00:00', '09:05', '23:59', '24:00', '9:00', ''].map(parseTime)).toEqual([
			0,
			545,
			1439,
			null,
			null,
			null
		]);
		expect(displayHours({ opensMinute: 0, closesMinute: 1440 })).toBe('0:00〜24:00');
		expect(displayHours()).toBe('休業');
	});
	it('does not present weekends as every day', () => {
		const month = daysBetween('2031-01-01', '2031-01-31');
		expect(describeDays(month)).toBe('2031-01-01（水） から 2031-01-31（金） までの毎日');
		expect(describeDays(month.filter((day) => /（[土日]）/.test(displayDay(day))))).toBe(
			'2031-01-04（土） から 2031-01-26（日） までのうち8日（日・土）'
		);
	});
	it('keeps only days that differ and applies them to one month', () => {
		const open = [
			{ day: '2031-01-01', ...hours },
			{ day: '2031-01-03', ...hours }
		];
		const days = ['2031-01-01', '2031-01-02', '2031-02-01'];
		const changes = differences(days, hours, open);
		expect(changes).toEqual([
			{ day: '2031-01-02', previous: undefined, current: hours },
			{ day: '2031-02-01', previous: undefined, current: hours }
		]);
		expect(applyChanges(open, changes, '2031-01').map(({ day }) => day)).toEqual([
			'2031-01-01',
			'2031-01-02',
			'2031-01-03'
		]);
		const closed = differences(days, undefined, open);
		expect(closed).toEqual([{ day: '2031-01-01', previous: hours, current: undefined }]);
		expect(applyChanges(open, closed, '2031-01').map(({ day }) => day)).toEqual(['2031-01-03']);
		expect(groupChanges([...changes, ...closed])).toEqual([
			{ label: '休業 → 9:00〜18:00', days: ['2031-01-02', '2031-02-01'] },
			{ label: '9:00〜18:00 → 休業', days: ['2031-01-01'] }
		]);
	});
});

describe('sales rules', () => {
	const input = { slot: ' ６０ ', checkIn: '15:00', checkOut: '00:00' };
	it('reads only the fields of the kind', () => {
		expect(parseRule('shared_sauna', input)).toEqual({ slotMinutes: 60 });
		expect(parseRule('overnight_tent', input)).toEqual({ checkInMinute: 900, checkOutMinute: 0 });
		expect(parseRule('day_tent', input)).toEqual({});
		for (const slot of ['', '0', '1441', '1.5', '-1', '60分'])
			expect(parseRule('private_sauna', { ...input, slot }), slot).toBeNull();
		expect(parseRule('overnight_tent', { ...input, checkOut: '' })).toBeNull();
	});
	it('distinguishes a missing rule from one without fields', () => {
		expect(sameRule(undefined, {})).toBe(false);
		expect(sameRule({}, {})).toBe(true);
		expect(displayRule()).toBe('未設定');
		expect(displayRule({ checkInMinute: 900, checkOutMinute: 0 })).toBe(
			'チェックイン 15:00、チェックアウト 0:00'
		);
	});
});
