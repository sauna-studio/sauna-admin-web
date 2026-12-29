import { addDays, daysBetween } from '#lib/schedule/days.js';
import type { Shift, ShiftChange } from './schemas.js';

export const categoryLabels: Record<NonNullable<Shift['leaveCategory']>, string> = {
	paid: '有給休暇',
	special: '特別休暇',
	absence: '欠勤',
	other: 'その他の休暇'
};

const calendar = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tokyo', dateStyle: 'short' });
const clock = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tokyo', timeStyle: 'short' });
export const dayInJapan = (time: number) => calendar.format(time);
/** Midnight in Japan at the start of the day, in the form that the API accepts. */
export const startOfDay = (day: string) =>
	new Date(day + 'T00:00:00+09:00').toISOString().slice(0, 19) + 'Z';

export type Part = { shift: Shift; from: string; through: string; before: boolean; after: boolean };

/** Shows an entry on every day that it touches, marked where it continues. */
export function partsByDay(shifts: Shift[], first: string, count: number) {
	return daysBetween(first, addDays(first, count - 1)).map((day) => {
		const start = startOfDay(day);
		const end = startOfDay(addDays(day, 1));
		const parts = shifts
			.filter((shift) => shift.startsAt < end && shift.endsAt > start)
			.map((shift): Part => {
				const before = shift.startsAt < start;
				const after = shift.endsAt > end;
				return {
					shift,
					before,
					after,
					from: before ? '0:00' : time(shift.startsAt),
					through: shift.endsAt >= end ? '24:00' : time(shift.endsAt)
				};
			});
		return { day, parts };
	});
}
const time = (value: string) => clock.format(new Date(value)).replace(/^0/, '');

type Person = { personID: string; name?: string };
export const personLabel = (person: Person) =>
	person.name ?? `名前が未登録（ID末尾 ${person.personID.slice(-4)}）`;

/** Two people can have the same name. Then the end of the ID tells them apart. */
export function distinctLabel(person: Person, others: Person[]) {
	const twin =
		person.name !== undefined &&
		others.some((other) => other.personID !== person.personID && other.name === person.name);
	return twin ? `${person.name}（ID末尾 ${person.personID.slice(-4)}）` : personLabel(person);
}

export const kindLabel = (entry: Pick<Shift, 'kind' | 'leaveCategory'>) =>
	entry.kind === 'work'
		? '勤務'
		: entry.leaveCategory
			? categoryLabels[entry.leaveCategory]
			: '休み';

export type Progress = 'planned' | 'running' | 'over';
export function progress(shift: Shift, now: number): Progress {
	if (Date.parse(shift.endsAt) <= now) return 'over';
	return Date.parse(shift.startsAt) <= now ? 'running' : 'planned';
}

export function changeLabel(change: ShiftChange) {
	return change.cancelled ? '取消' : change.revision === 1 ? '登録' : '変更';
}
