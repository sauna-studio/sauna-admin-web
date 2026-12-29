import { addDays } from '#lib/schedule/days.js';
import { StaffFailure } from '#lib/staff/client.js';
import type { Facility } from '#lib/staff/schemas.js';
import { StaffPage } from '#lib/staff/staff-page.svelte.js';
import { japanMinute, localMinute } from '#lib/staff/time.js';
import { shiftsClient } from './client.js';
import { dayInJapan, partsByDay, progress, startOfDay } from './days.js';
import {
	changeSchema,
	nameRequestSchema,
	registrationSchema,
	type Member,
	type Registration,
	type Shift,
	type ShiftChange
} from './schemas.js';

type Client = ReturnType<typeof shiftsClient>;
type Proposal = { key: string; request: Registration; name?: string };
type Editing = { shift: Shift; startsAt: string; endsAt: string; leaveCategory: string };

export const shownDays = 7;
const blank = () => ({ personID: '', kind: '', leaveCategory: '', startsAt: '', endsAt: '' });
const invalid =
	'期間を確認してください。終了は開始と現在より後にします。勤務は24時間まで、休暇は93日までです。';
const refused =
	'保存していません。同じ人の別の予定と重なっているか、先に別の変更が入ったか、予定が終わっています。最新の予定を確認してください。';
const notCancelled =
	'取り消していません。先に別の変更が入ったか、予定が終わっています。最新の予定を確認してください。';
const ended = '予定が終わったか、変更できない状態になりました。最新の予定を確認してください。';

/** `uncertain` belongs to a registration. Sending the same proposal again is safe. */
export class ShiftsView extends StaffPage<Client> {
	/** First day of the shown week in Japan. It stays when the facility changes. */
	first = $state(dayInJapan(Date.now()));
	shifts = $state.raw<Shift[]>([]);
	members = $state.raw<Member[]>([]);
	draft = $state(blank());
	proposal = $state.raw<Proposal | null>(null);
	editing = $state<Editing | null>(null);
	cancelling = $state.raw<Shift | null>(null);
	history = $state.raw<{ shift: Shift; changes: ShiftChange[]; next?: number } | null>(null);
	renaming = $state<{ member: Member; name: string } | null>(null);
	/** Entries whose change got no reply. Each stays reachable until its history has been read. */
	unsettled = $state.raw<Shift[]>([]);
	days = $derived(partsByDay(this.shifts, this.first, shownDays));
	/** Everybody whose name could be confused with another one. */
	people = $derived([...this.members, ...this.shifts]);
	/** The week that is being read. The shown one stays until the entries arrive. */
	private asked: string | null = null;

	protected connect = shiftsClient;

	protected clear() {
		this.shifts = [];
		this.members = [];
		this.draft = blank();
		this.proposal = null;
		this.unsettled = [];
		this.closePanels();
	}

	private closePanels() {
		this.editing = null;
		this.cancelling = null;
		this.history = null;
		this.renaming = null;
	}

	isMine(shift: Shift) {
		return shift.personID.toLowerCase() === this.userID.toLowerCase();
	}

	protected async read(api: Client, facility: Facility) {
		const first = this.asked ?? this.first;
		const [shifts, members] = await Promise.all([
			api.shifts(facility.id, startOfDay(first), startOfDay(addDays(first, shownDays))),
			facility.role === 'staff' ? null : this.readMembers(api, facility)
		]);
		return () => {
			this.first = first;
			this.shifts = shifts;
			this.members = members ?? [];
			this.closePanels();
			if (!members) this.facility = { ...facility, role: 'staff' };
			if (!this.canChange && !this.uncertain) this.proposal = null;
		};
	}

	/** Only owners and managers may read the members. A refusal here means that the role changed. */
	private async readMembers(api: Client, facility: Facility) {
		try {
			return await api.members(facility.id);
		} catch (error) {
			if (error instanceof StaffFailure && error.status === 404) return null;
			throw error;
		}
	}

	move(first: string) {
		const { facility } = this;
		if (!facility || this.busy) return Promise.resolve();
		return this.run(async (api, signal) => {
			this.asked = first;
			try {
				await this.load(api, signal, facility);
			} finally {
				this.asked = null;
			}
		});
	}

	/** Freezes the entry and one key. Both stay the same for every retry. */
	propose() {
		if (this.busy || !this.canChange || this.uncertain) return false;
		const { personID, kind, leaveCategory, startsAt, endsAt } = this.draft;
		const request = registrationSchema.safeParse({
			personID,
			kind,
			...(kind === 'leave' ? { leaveCategory } : {}),
			startsAt: japanMinute(startsAt),
			endsAt: japanMinute(endsAt)
		});
		const valid = request.success && Date.parse(request.data.endsAt) > Date.now();
		this.notice = valid ? '' : invalid;
		if (!valid) return false;
		this.closePanels();
		const name = this.members.find((item) => item.personID === personID)?.name;
		this.proposal = { key: crypto.randomUUID(), request: request.data, name };
		return true;
	}

	withdraw() {
		if (this.busy) return;
		this.notice = this.uncertain
			? '送信した予定は登録されている可能性があります。その予定の週を表示して確認してください。'
			: '';
		this.proposal = null;
		this.uncertain = false;
	}

	register() {
		const { facility, proposal } = this;
		if (!facility || !proposal || !this.canChange) return Promise.resolve();
		return this.run(async (api, signal) => {
			let shift: Shift;
			this.sent = true;
			try {
				shift = await api.register(facility.id, proposal.key, proposal.request);
			} catch (error) {
				signal.throwIfAborted();
				const status = error instanceof StaffFailure ? error.status : 0;
				if (status === 400 || status === 409) {
					// Nothing is stored under this key and these conditions.
					this.sent = false;
					this.uncertain = false;
					this.proposal = null;
					if (status === 400) this.notice = '予定を登録できませんでした。期間を確認してください。';
					else
						await this.finish(
							api,
							signal,
							facility,
							'この人の別の予定と重なるため、登録できませんでした。その週の予定を確認してください。'
						);
					return;
				}
				if (![401, 403, 404, 429].includes(status)) this.uncertain = true;
				throw error;
			}
			this.saved = '予定は登録されました。';
			this.proposal = null;
			this.uncertain = false;
			this.draft = blank();
			// A retry returns the entry as it is now, which others may have changed since.
			const { startsAt, endsAt } = proposal.request;
			const moved = shift.startsAt !== startsAt || shift.endsAt !== endsAt;
			let done = '予定を登録しました。';
			if (shift.cancelled) done = 'この予定は登録済みですが、その後に取り消されています。';
			else if (moved) done = 'この予定は登録済みですが、その後に期間が変更されています。';
			const end = startOfDay(addDays(this.first, shownDays));
			// Otherwise the person would look for the entry in the week that is shown.
			if (!shift.cancelled && (shift.startsAt >= end || shift.endsAt <= startOfDay(this.first)))
				done += '表示している週の外の予定です。';
			await this.finish(api, signal, facility, done);
		}, '予定を登録できたか確認できていません。同じ内容で送り直しても、二重には登録されません。');
	}

	edit(shift: Shift | null) {
		if (this.busy || this.uncertain || (shift && !this.canEdit(shift))) return;
		this.closePanels();
		this.proposal = null;
		this.notice = '';
		this.editing = shift && {
			shift,
			startsAt: localMinute(Date.parse(shift.startsAt)),
			endsAt: localMinute(Date.parse(shift.endsAt)),
			leaveCategory: shift.leaveCategory ?? ''
		};
	}

	canEdit(shift: Shift) {
		return shift.currentMember && this.canCancel(shift);
	}

	canCancel(shift: Shift) {
		return this.canChange && shift.revision !== undefined && progress(shift, this.now) !== 'over';
	}

	change() {
		const { facility, editing } = this;
		if (!facility || !editing || this.busy) return Promise.resolve();
		const { shift, startsAt, endsAt, leaveCategory } = editing;
		if (!this.canEdit(shift)) return this.expire();
		const request = changeSchema.safeParse({
			expectedRevision: shift.revision,
			...(shift.kind === 'leave' ? { leaveCategory } : {}),
			// The start is fixed once it has passed, even if the person typed another one before.
			startsAt: progress(shift, this.now) === 'planned' ? japanMinute(startsAt) : shift.startsAt,
			endsAt: japanMinute(endsAt)
		});
		if (!request.success || Date.parse(request.data.endsAt) <= Date.now()) {
			this.notice = invalid;
			return Promise.resolve();
		}
		return this.write(
			(api) => api.change(facility.id, shift.id, request.data),
			'予定を変更しました。',
			'変更できたか確認できていません。変更の履歴で確認してください。',
			{ shift }
		);
	}

	confirmCancel(shift: Shift | null) {
		if (this.busy || this.uncertain || (shift && !this.canCancel(shift))) return;
		this.closePanels();
		this.proposal = null;
		this.notice = '';
		this.cancelling = shift;
	}

	cancel() {
		const { facility, cancelling } = this;
		if (!facility || !cancelling || this.busy) return Promise.resolve();
		if (cancelling.revision === undefined || !this.canCancel(cancelling)) return this.expire();
		const { id, revision } = cancelling;
		return this.write(
			(api) => api.cancel(facility.id, id, revision),
			'予定を取り消しました。',
			'取り消せたか確認できていません。変更の履歴で確認してください。',
			{ shift: cancelling, conflict: notCancelled }
		);
	}

	/** The entry ended while its panel was open. */
	private expire() {
		this.closePanels();
		this.notice = ended;
		return Promise.resolve();
	}

	startRenaming(member: Member | null) {
		if (this.busy || this.uncertain) return;
		this.closePanels();
		this.notice = '';
		this.renaming = member && { member, name: member.name ?? '' };
	}

	rename() {
		const { facility, renaming } = this;
		if (!facility || !renaming || this.busy || !this.canChange) return Promise.resolve();
		const { member } = renaming;
		const request = nameRequestSchema.safeParse({
			expectedRevision: member.nameRevision,
			name: renaming.name
		});
		if (!request.success || [...request.data.name].length > 40) {
			this.notice = '表示名は1〜40文字で入力してください。';
			return Promise.resolve();
		}
		return this.write(
			(api) => api.rename(facility.id, member, request.data.name),
			'表示名を保存しました。',
			'表示名を保存できたか確認できていません。一覧を更新して確認してください。',
			{
				rejected: '表示名を保存できませんでした。改行や見えない文字は使えません。',
				conflict:
					'保存していません。先に別の人が表示名を変更しています。最新の表示名を確認してください。'
			}
		);
	}

	/** Changes that name the revision they replace. A repeated request can only be refused. */
	private write(
		send: (api: Client) => Promise<unknown>,
		done: string,
		unknown: string,
		{
			shift = null,
			rejected = invalid,
			conflict = refused
		}: { shift?: Shift | null; rejected?: string; conflict?: string }
	) {
		const { facility } = this;
		if (!facility) return Promise.resolve();
		return this.run(async (api, signal) => {
			this.sent = true;
			try {
				await send(api);
			} catch (error) {
				signal.throwIfAborted();
				const status = error instanceof StaffFailure ? error.status : 0;
				if (status === 400) {
					this.sent = false;
					this.notice = rejected;
					return;
				}
				if (status !== 409) {
					// Sending it again could only be refused, and that would hide whether this one arrived.
					if (![401, 403, 404, 429].includes(status)) {
						this.closePanels();
						if (shift && !this.unsettled.some(({ id }) => id === shift.id))
							this.unsettled = [...this.unsettled, shift];
					}
					throw error;
				}
				await this.finish(api, signal, facility, conflict);
				return;
			}
			this.saved = done;
			await this.finish(api, signal, facility, done);
		}, unknown);
	}

	/** The result is already known. A failed read must not look like a failed change. */
	private async finish(api: Client, signal: AbortSignal, facility: Facility, notice: string) {
		this.sent = false;
		try {
			await this.load(api, signal, facility);
			this.notice = notice;
		} catch (error) {
			signal.throwIfAborted();
			if (error instanceof StaffFailure && [401, 403].includes(error.status)) throw error;
			this.closePanels();
			this.notice = notice + '表示を更新できなかったため、一覧を更新してください。';
		}
	}

	showHistory(shift: Shift | null) {
		const { facility } = this;
		if (this.uncertain) return Promise.resolve();
		if (!shift || !facility || !this.canChange) {
			this.history = null;
			return Promise.resolve();
		}
		return this.run(async (api, signal) => {
			const page = await api.changes(facility.id, shift.id);
			await this.authorize(signal);
			this.closePanels();
			this.proposal = null;
			this.unsettled = this.unsettled.filter(({ id }) => id !== shift.id);
			this.history = { shift, ...page };
		});
	}

	moreHistory() {
		const { facility, history } = this;
		if (!facility || !history?.next) return Promise.resolve();
		return this.run(async (api, signal) => {
			const page = await api.changes(facility.id, history.shift.id, history.next);
			await this.authorize(signal);
			this.history = {
				shift: history.shift,
				changes: [...history.changes, ...page.changes],
				next: page.next
			};
		});
	}
}
