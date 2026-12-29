import { describe, expect, it } from 'vitest';
import { japanMinute, localMinute } from '#lib/staff/time.js';
import { bookingLabel, currentMinute, stopStatus } from './labels.js';
import { displayTime } from '#lib/staff/labels.js';
import type { AffectedBooking, Stop } from './schemas.js';

describe('Japan time', () => {
	it('converts form values without using the time zone of the device', () => {
		expect(japanMinute('2031-01-01T08:30')).toBe('2030-12-31T23:30:00Z');
		expect(japanMinute('')).toBeNull();
		expect(japanMinute('2031-01-01T08:30:15')).toBeNull();
		expect(japanMinute('2031-13-01T08:30')).toBeNull();
		expect(displayTime('2030-12-31T23:30:00.000000Z')).toBe('2031-01-01 08:30');
		const time = Date.parse('2030-12-31T23:30:59.999Z');
		expect(localMinute(time)).toBe('2031-01-01T08:30');
		expect(currentMinute(time)).toBe('2030-12-31T23:30:00Z');
	});
});

describe('labels', () => {
	const stop = {
		startsAt: '2031-01-01T00:00:00.000000Z',
		endsAt: '2031-01-02T00:00:00.000000Z'
	} as Stop;
	it('follows the half-open period and shows a release first', () => {
		expect(stopStatus(stop, Date.parse(stop.startsAt) - 1)).toBe('停止予定');
		expect(stopStatus(stop, Date.parse(stop.startsAt))).toBe('停止中');
		expect(stopStatus(stop, Date.parse(stop.endsAt))).toBe('終了');
		const release = { releasedAt: stop.startsAt };
		expect(stopStatus({ ...stop, release }, Date.parse(stop.startsAt))).toBe('解除済み');
	});
	it('separates reservations, holds and staff allocations', () => {
		const booking = { expired: false } as AffectedBooking;
		const hold = { id: '', state: 'held' as const };
		expect(bookingLabel(booking)).toBe('スタッフの個別割当');
		expect(bookingLabel({ ...booking, hold })).toBe('予約前の仮押さえ');
		expect(bookingLabel({ ...booking, hold, expired: true })).toBe('期限切れの仮押さえ');
		expect(bookingLabel({ ...booking, hold, reservation: { id: '', status: 'confirmed' } })).toBe(
			'確定した予約'
		);
	});
});
