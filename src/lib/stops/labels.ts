import type { AffectedBooking, Facility, Resource, Stop } from './schemas.js';

export const reasonLabels = {
	maintenance: '整備',
	flood: '洪水',
	weather: '天候',
	other: 'その他'
} as const;
export const roleLabels: Record<Facility['role'], string> = {
	owner: 'オーナー',
	manager: '管理者',
	staff: 'スタッフ'
};
export const kindLabels: Record<Resource['kind'], string> = { sauna: 'サウナ', tent: 'テント' };
export const productLabels = {
	private_sauna: '貸切サウナ',
	shared_sauna: '共用サウナ',
	day_tent: '日帰りテント',
	overnight_tent: '宿泊テント'
} as const;
const reservationLabels = {
	draft: '作成中の予約',
	pending_payment: '支払い待ちの予約',
	confirmed: '確定した予約',
	cancelled: '取り消した予約',
	expired: '期限切れの予約'
} as const;

// The Swedish locale prints ISO-like dates without rearranging the parts.
const clock = new Intl.DateTimeFormat('sv-SE', {
	timeZone: 'Asia/Tokyo',
	dateStyle: 'short',
	timeStyle: 'short'
});
export const displayTime = (value: string) => clock.format(new Date(value));

/** The value of a datetime-local field, read as Japan time. Returns null when it is incomplete. */
export function japanMinute(local: string): string | null {
	if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(local)) return null;
	const time = new Date(local + ':00+09:00');
	return Number.isNaN(time.getTime()) ? null : time.toISOString().slice(0, 19) + 'Z';
}
export const localMinute = (time: number) =>
	new Date(time + 9 * 3_600_000).toISOString().slice(0, 16);
export const currentMinute = (time: number) => new Date(time).toISOString().slice(0, 16) + ':00Z';

export function stopStatus(stop: Stop, now: number) {
	if (stop.release) return '解除済み';
	if (Date.parse(stop.endsAt) <= now) return '終了';
	return Date.parse(stop.startsAt) <= now ? '停止中' : '停止予定';
}

export function bookingLabel(booking: AffectedBooking) {
	if (booking.reservation) return reservationLabels[booking.reservation.status];
	if (booking.expired) return booking.hold ? '期限切れの仮押さえ' : '期限切れの個別割当';
	return booking.hold ? '予約前の仮押さえ' : 'スタッフの個別割当';
}
