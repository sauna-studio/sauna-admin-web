import type { AffectedBooking, BookingState, Resource, Stop } from './schemas.js';

export const reasonLabels = {
	maintenance: '整備',
	flood: '洪水',
	weather: '天候',
	other: 'その他'
} as const;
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

/** What the facility can do about a booking in each state. */
export const bookingStates: Record<BookingState['state'], { label: string; text: string }> = {
	available: {
		label: '支払い済み・利用開始前',
		text: '施設の都合で受け入れられない場合に、予約全体を取り消せます。'
	},
	accepted: {
		label: '取消を受付済み',
		text: '在庫の解放と、返金がある場合の送金は、受付の後に別に処理されます。完了したかどうかは、この画面では確認できません。'
	},
	unpaid: {
		label: '支払い前',
		text: 'まだ支払いが確認されていないため、施設都合の取消の対象になりません。'
	},
	inactive: {
		label: '支払いがないまま終了',
		text: '期限切れか取消で終了しています。支払いがないため、返金はありません。'
	},
	started: {
		label: '利用開始後',
		text: '最初の利用時刻を過ぎているため、この画面からは取り消せません。'
	},
	own_booking: {
		label: '自分の予約',
		text: '自分の予約は、施設都合では取り消せません。必要な場合は、別のオーナーか管理者が操作してください。'
	},
	needs_review: {
		label: '個別の対応が必要',
		text: '支払いや返金の記録に確認が必要な点があるため、この画面からは取り消せません。'
	}
};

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
