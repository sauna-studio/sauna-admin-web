import { ProductPage } from '#lib/staff/product-page.svelte.js';
import type { Facility, Product } from '#lib/staff/schemas.js';
import { scheduleClient } from './client.js';
import {
	applyChanges,
	countDays,
	daysBetween,
	differences,
	fieldTime,
	isDay,
	maximumDays,
	monthDays,
	monthInJapan,
	parseTime,
	shiftMonth,
	weekday,
	type DayChange,
	type Hours
} from './days.js';
import { parseRule, sameRule, type RuleInput } from './rules.js';
import type { Rule, Schedule, ScheduleChange, ScheduleRequest } from './schemas.js';

type Client = ReturnType<typeof scheduleClient>;
type Shown = {
	product: Product;
	month: string;
	schedule: Schedule;
	changes: ScheduleChange[];
	next?: number;
};
/** Only what differs from the current state. */
type Proposal = { rule?: { previous?: Rule; current: Rule }; days: DayChange[] };

const past = '過去の日付は変更できません。今日以降の日付を入力してください。';
const everyDay = () => [0, 1, 2, 3, 4, 5, 6];

export class ScheduleView extends ProductPage<Client, Shown, Proposal> {
	private month = '';
	/** Only the fields that the person edited, so that an old value never returns after someone else's change. */
	private ruleDraft = $state.raw<Partial<RuleInput> | null>(null);
	from = $state('');
	through = $state('');
	weekdays = $state(everyDay());
	status = $state<'open' | 'closed'>('open');
	opens = $state('');
	closes = $state('');

	protected readonly subject = '営業設定';
	protected readonly advice =
		'日付が過去になっていないか、商品の利用条件が設定されているかを確認してください。';
	protected connect = scheduleClient;

	protected clearDraft() {
		this.ruleDraft = null;
		this.from = '';
		this.through = '';
		this.weekdays = everyDay();
		this.status = 'open';
		this.opens = '';
		this.closes = '';
	}

	protected describe() {
		return '';
	}

	private get currentRule(): RuleInput {
		const { slotMinutes, checkInMinute, checkOutMinute } = this.shown?.schedule.rule ?? {};
		const time = (minute?: number) => (minute === undefined ? '' : fieldTime(minute));
		return {
			slot: slotMinutes === undefined ? '' : String(slotMinutes),
			checkIn: time(checkInMinute),
			checkOut: time(checkOutMinute)
		};
	}

	get ruleInput(): RuleInput {
		return { ...this.currentRule, ...this.ruleDraft };
	}

	editRule(part: Partial<RuleInput>) {
		this.ruleDraft = { ...this.ruleDraft, ...part };
		this.settleDraft();
	}

	protected settleDraft() {
		const current = this.currentRule;
		const edited = Object.entries(this.ruleDraft ?? {}).filter(
			([name, value]) => value !== current[name as keyof RuleInput]
		);
		this.ruleDraft = edited.length ? Object.fromEntries(edited) : null;
	}

	protected async snapshot(
		api: Client,
		facility: Facility,
		product: Product,
		month = this.month || monthInJapan(Date.now())
	) {
		const days = monthDays(month);
		const [schedule, { changes, next }] = await this.consistent(
			() => api.schedule(facility.id, product.id, days[0], days[days.length - 1]),
			() => api.changes(facility.id, product.id)
		);
		return { product, month, schedule, changes, next };
	}

	/** Only the shown days change. Unsent input stays. */
	turn(count: number) {
		const { facility, shown } = this;
		if (!facility || !shown || this.uncertain || this.proposal) return Promise.resolve();
		const month = shiftMonth(shown.month, count);
		if (month < '2000-01' || month > '2100-12') return Promise.resolve();
		return this.run(async (api, signal) => {
			const next = await this.snapshot(api, facility, shown.product, month);
			await this.authorize(signal);
			this.month = month;
			this.shown = next;
		});
	}

	more() {
		const { facility, shown } = this;
		if (!facility || !shown?.next) return Promise.resolve();
		return this.run(async (api, signal) => {
			const page = await api.changes(facility.id, shown.product.id, shown.next);
			await this.authorize(signal);
			this.shown = { ...shown, changes: [...shown.changes, ...page.changes], next: page.next };
		});
	}

	/** The hours for the chosen days, or a sentence that says what to correct. */
	private target(today: string): { days: string[]; hours?: Hours } | string {
		const { from, through } = this;
		if (!from && !through) return { days: [] };
		if (!isDay(from) || !isDay(through)) return '最初の日と最後の日を、両方とも入力してください。';
		if (from < today) return past;
		if (from > through) return '最後の日は、最初の日以降にしてください。';
		if (countDays(from, through) > maximumDays) return `期間は${maximumDays}日以内にしてください。`;
		const days = daysBetween(from, through).filter((day) => this.weekdays.includes(weekday(day)));
		if (!days.length) return '選んだ曜日の日付が期間にありません。';
		if (this.status === 'closed') return { days };
		const opensMinute = parseTime(this.opens);
		// A time field has no 24:00. Closing at 0:00 can only mean the end of the day.
		const closing = parseTime(this.closes);
		const closesMinute = closing === 0 ? 1440 : closing;
		if (opensMinute === null || closesMinute === null)
			return '開店と閉店の時刻を入力してください。';
		if (opensMinute >= closesMinute) return '閉店は、開店より後の時刻にしてください。';
		return { days, hours: { opensMinute, closesMinute } };
	}

	/** Compares the input with the current values of the chosen days before asking for confirmation. */
	async propose(incomplete = false) {
		const { facility, shown } = this;
		if (this.busy || this.uncertain || !this.canChange || !facility || !shown) return;
		if (incomplete) {
			this.notice = '日付か時刻の入力が途中です。最後まで入力するか、空欄に戻してください。';
			return;
		}
		const { product, schedule } = shown;
		const target = this.target(schedule.today);
		if (typeof target === 'string') {
			this.notice = target;
			return;
		}
		const { days, hours } = target;
		const wanted =
			this.ruleDraft || (!schedule.rule && hours)
				? parseRule(schedule.kind, this.ruleInput)
				: undefined;
		if (wanted === null) {
			this.notice =
				schedule.kind === 'overnight_tent'
					? 'チェックインとチェックアウトの時刻を入力してください。'
					: '1枠の長さは、1〜1440の整数で入力してください。';
			return;
		}
		const rule =
			wanted && !sameRule(schedule.rule, wanted)
				? { previous: schedule.rule, current: wanted }
				: undefined;
		return this.run(async (api, signal) => {
			let changed: DayChange[] = [];
			if (days.length) {
				const current = await api.schedule(facility.id, product.id, days[0], days[days.length - 1]);
				if (current.revision !== schedule.revision)
					return this.explainConflict(api, signal, facility, product);
				// The date may have changed since the page was read.
				if (days[0] < current.today) {
					await this.authorize(signal);
					this.shown = { ...shown, schedule: { ...schedule, today: current.today } };
					this.notice = past;
					return;
				}
				changed = differences(days, hours, current.openDays);
			}
			await this.authorize(signal);
			if (rule || changed.length) this.proposal = { rule, days: changed };
			else this.notice = '現在の設定と同じか、変更する内容がありません。';
		});
	}

	change() {
		const { proposal } = this;
		return this.submit(async (api, facility, shown) => {
			const { rule, days } = proposal!;
			const body: ScheduleRequest = {
				expectedRevision: shown.schedule.revision,
				...(rule && { rule: rule.current }),
				...(days.length && {
					days: days.map(({ day, current }) =>
						current ? { day, status: 'open', ...current } : { day, status: 'closed' }
					)
				})
			};
			const { revision, remainingAllocations } = await api.change(
				facility.id,
				shown.product.id,
				body
			);
			const where = rule ? '今後の' : '変更した日に重なる';
			return {
				shown: {
					...shown,
					schedule: {
						...shown.schedule,
						revision,
						rule: rule?.current ?? shown.schedule.rule,
						openDays: applyChanges(shown.schedule.openDays, days, shown.month)
					}
				},
				done:
					'営業設定を変更しました。' +
					(remainingAllocations
						? `${where}仮押さえ・予約・割当が${remainingAllocations}件残っています。これらは取り消されていません。`
						: `${where}仮押さえ・予約・割当は見つかりませんでした。`)
			};
		});
	}
}
