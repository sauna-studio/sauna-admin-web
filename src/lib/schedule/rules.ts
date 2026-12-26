import { displayMinute, parseTime } from './days.js';
import type { Rule, Schedule } from './schemas.js';

export type RuleInput = { slot: string; checkIn: string; checkOut: string };
export const kindLabels: Record<Schedule['kind'], string> = {
	private_sauna: '貸切サウナ',
	shared_sauna: '共用サウナ',
	day_tent: '日帰りテント',
	overnight_tent: '宿泊テント'
};

export function displayRule(rule?: Rule) {
	if (!rule) return '未設定';
	if (rule.slotMinutes !== undefined) return `1枠 ${rule.slotMinutes}分`;
	if (rule.checkInMinute !== undefined && rule.checkOutMinute !== undefined)
		return `チェックイン ${displayMinute(rule.checkInMinute)}、チェックアウト ${displayMinute(rule.checkOutMinute)}`;
	return '枠と時刻の指定なし';
}

/** Null when the input is missing or not valid for this kind of product. */
export function parseRule(kind: Schedule['kind'], input: RuleInput): Rule | null {
	if (kind === 'day_tent') return {};
	if (kind === 'overnight_tent') {
		const checkInMinute = parseTime(input.checkIn);
		const checkOutMinute = parseTime(input.checkOut);
		return checkInMinute === null || checkOutMinute === null
			? null
			: { checkInMinute, checkOutMinute };
	}
	const slot = input.slot.normalize('NFKC').trim();
	const slotMinutes = /^\d{1,4}$/.test(slot) ? Number(slot) : 0;
	return slotMinutes >= 1 && slotMinutes <= 1440 ? { slotMinutes } : null;
}

export const sameRule = (left?: Rule, right?: Rule) =>
	!!left &&
	!!right &&
	left.slotMinutes === right.slotMinutes &&
	left.checkInMinute === right.checkInMinute &&
	left.checkOutMinute === right.checkOutMinute;
