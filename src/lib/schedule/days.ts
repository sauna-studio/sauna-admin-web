/** Calendar days in Japan as `YYYY-MM-DD`. The text sorts by date and never touches the local time zone. */
export type Hours = { opensMinute: number; closesMinute: number };
export const weekdayNames = ['日', '月', '火', '水', '木', '金', '土'];
export const maximumDays = 366;

const utc = (day: string) => new Date(day + 'T00:00:00Z');
const text = (date: Date) => date.toISOString().slice(0, 10);

/** Rejects days such as 2031-02-29, which `Date` would move to March. */
export function isDay(day: string) {
	if (!/^(20\d{2}|2100)-\d{2}-\d{2}$/.test(day)) return false;
	const date = utc(day);
	return !Number.isNaN(date.getTime()) && text(date) === day;
}

export function addDays(day: string, count: number) {
	const date = utc(day);
	date.setUTCDate(date.getUTCDate() + count);
	return text(date);
}

/** Both ends are included. */
export function countDays(from: string, through: string) {
	return (utc(through).getTime() - utc(from).getTime()) / 86_400_000 + 1;
}

export const daysBetween = (from: string, through: string) =>
	Array.from({ length: Math.max(0, countDays(from, through)) }, (_, index) => addDays(from, index));

export const weekday = (day: string) => utc(day).getUTCDay();
export const displayDay = (day: string) => `${day}（${weekdayNames[weekday(day)]}）`;

/** `month` is `YYYY-MM`. */
export function shiftMonth(month: string, count: number) {
	const date = utc(month + '-01');
	date.setUTCMonth(date.getUTCMonth() + count);
	return text(date).slice(0, 7);
}
export const monthDays = (month: string) =>
	daysBetween(month + '-01', addDays(shiftMonth(month, 1) + '-01', -1));
export const displayMonth = (month: string) => `${month.slice(0, 4)}年${Number(month.slice(5))}月`;

const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tokyo', dateStyle: 'short' });
export const monthInJapan = (now: number) => today.format(now).slice(0, 7);

/** Minutes after midnight from the value of a time field. */
export function parseTime(value: string) {
	const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value);
	return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}
export const fieldTime = (minute: number) =>
	`${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
export const displayMinute = (minute: number) => fieldTime(minute).replace(/^0/, '');
export const displayHours = (hours?: Hours) =>
	hours ? `${displayMinute(hours.opensMinute)}〜${displayMinute(hours.closesMinute)}` : '休業';

export type DayChange = { day: string; previous?: Hours; current?: Hours };

/** Days with the same values before and after belong together. */
export function groupChanges(changes: DayChange[]) {
	const groups = new Map<string, { label: string; days: string[] }>();
	for (const { day, previous, current } of changes) {
		const label = `${displayHours(previous)} → ${displayHours(current)}`;
		const group = groups.get(label) ?? { label, days: [] };
		group.days.push(day);
		groups.set(label, group);
	}
	return [...groups.values()];
}

export type OpenDay = Hours & { day: string };

/** The days whose hours differ from the wanted ones. */
export function differences(days: string[], wanted: Hours | undefined, openDays: OpenDay[]) {
	const open = new Map(
		openDays.map(({ day, opensMinute, closesMinute }) => [day, { opensMinute, closesMinute }])
	);
	return days
		.map((day): DayChange => ({ day, previous: open.get(day), current: wanted }))
		.filter(
			({ previous }) =>
				previous?.opensMinute !== wanted?.opensMinute ||
				previous?.closesMinute !== wanted?.closesMinute
		);
}

/** The open days of one month after a change. */
export function applyChanges(openDays: OpenDay[], changes: DayChange[], month: string): OpenDay[] {
	const changed = new Set(changes.map(({ day }) => day));
	return [
		...openDays.filter(({ day }) => !changed.has(day)),
		...changes.flatMap(({ day, current }) =>
			current && day.startsWith(month) ? [{ day, ...current }] : []
		)
	].sort((a, b) => a.day.localeCompare(b.day));
}

/** Says when days in between are missing, so that weekends do not read as whole months. */
export function describeDays(days: string[]) {
	const [first, last] = [days[0], days[days.length - 1]];
	const range = `${displayDay(first)} から ${displayDay(last)} まで`;
	if (countDays(first, last) === days.length) return range + 'の毎日';
	const names = weekdayNames.filter((_, index) => days.some((day) => weekday(day) === index));
	return `${range}のうち${days.length}日（${names.join('・')}）`;
}
