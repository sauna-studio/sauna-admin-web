import { StaffFailure } from '#lib/staff/client.js';
import type { Facility } from '#lib/staff/schemas.js';
import { StaffPage } from '#lib/staff/staff-page.svelte.js';
import { refundsClient } from './client.js';
import { canReleaseSeats, outcomesFor } from './labels.js';
import { resolutionSchema, type Position, type Refund } from './schemas.js';

type Client = ReturnType<typeof refundsClient>;
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

export class RefundsView extends StaffPage<Client> {
	/** Latest cancellation first. */
	refunds = $state.raw<Refund[]>([]);
	next = $state.raw<Position | null>(null);
	onlyAttention = $state(true);
	/** The cancellation whose record is being written, as it was shown at that time. */
	recording = $state.raw<Refund | null>(null);
	outcome = $state('');
	/** The cancellation whose seats the person is about to give up. */
	releasing = $state.raw<Refund | null>(null);
	private asked: boolean | null = null;

	protected connect = refundsClient;

	protected clear() {
		this.refunds = [];
		this.next = null;
		this.stopRecording();
		this.stopReleasing();
	}

	protected async read(api: Client, facility: Facility) {
		const attention = this.asked ?? this.onlyAttention;
		const page = await api.refunds(facility.id, attention);
		return () => {
			this.onlyAttention = attention;
			this.refunds = page.cancellations;
			this.next = page.next ?? null;
			// The person has to decide about what is shown now.
			this.stopRecording();
			this.stopReleasing();
		};
	}

	filter(attention: boolean) {
		const { facility } = this;
		if (!facility || this.busy) return Promise.resolve();
		return this.run(async (api, signal) => {
			this.asked = attention;
			try {
				await this.load(api, signal, facility);
			} finally {
				this.asked = null;
			}
		});
	}

	startRecording(refund: Refund) {
		if (this.busy || !this.canChange || !outcomesFor(refund).length) return;
		this.stopReleasing();
		this.recording = refund;
		this.outcome = '';
		this.notice = '';
	}

	stopRecording() {
		this.recording = null;
		this.outcome = '';
	}

	record() {
		const { facility, recording } = this;
		if (!facility || !recording || !this.canChange) return Promise.resolve();
		const request = resolutionSchema.safeParse({
			reservationID: recording.reservationID,
			expectedRevision: recording.revision,
			problems: recording.problems,
			outcome: this.outcome
		});
		if (!request.success) {
			this.notice = '対応の内容を選んでください。';
			return Promise.resolve();
		}
		const { outcome } = request.data;
		const kept =
			outcome !== 'reopened' && recording.seats === 'held'
				? '予約枠はまだ残っています。空けるときは、「すべて」の一覧から操作してください。'
				: '';
		return this.submit(
			(api) => api.resolve(facility.id, request.data),
			outcome === 'reopened' ? '対応済みの記録を取り消しました。' : '対応を記録しました。' + kept,
			'今回の内容は記録していません。すでに対応が記録されているか、返金の状況が変わりました。「すべて」で最新の状態を確認してください。',
			'記録できたか確認できていません。一覧を更新して確認してください。同じ対応が二重に記録されることはありません。'
		);
	}

	startReleasing(refund: Refund) {
		if (this.busy || !this.canChange || !canReleaseSeats(refund, this.now)) return;
		this.stopRecording();
		this.releasing = refund;
		this.notice = '';
	}

	stopReleasing() {
		this.releasing = null;
	}

	releaseSeats() {
		const { facility, releasing } = this;
		if (!facility || !releasing || !this.canChange) return Promise.resolve();
		const { reservationID, revision: expectedRevision } = releasing;
		return this.submit(
			(api) => api.releaseSeats(facility.id, { reservationID, expectedRevision }),
			'予約枠を空けると決めました。数秒後に空きます。',
			'今回の操作では予約枠を空けていません。すでに空いているか、返金の状況が変わりました。「すべて」で最新の状態を確認してください。',
			'予約枠を空けられたか確認できていません。一覧を更新して確認してください。'
		);
	}

	/** Sends one change and reads the list again, whether or not the API accepted it. */
	private submit(
		send: (api: Client) => Promise<unknown>,
		accepted: string,
		refused: string,
		unknown: string
	) {
		return this.run(async (api, signal) => {
			this.sent = true;
			let done = accepted;
			try {
				await send(api);
				this.saved = done;
			} catch (error) {
				signal.throwIfAborted();
				if (!(error instanceof StaffFailure) || error.status !== 409) throw error;
				done = refused;
			}
			this.sent = false;
			this.stopRecording();
			this.stopReleasing();
			try {
				await this.load(api, signal, this.facility!);
				this.notice = done;
			} catch (error) {
				signal.throwIfAborted();
				if (error instanceof StaffFailure && [401, 403].includes(error.status)) throw error;
				this.notice = done + '表示を更新できなかったため、一覧を更新してください。';
			}
		}, unknown);
	}

	more() {
		const { facility, next } = this;
		if (!facility || !next) return Promise.resolve();
		return this.run(async (api, signal) => {
			const page = await api.refunds(facility.id, this.onlyAttention, next);
			await this.authorize(signal);
			const known = (item: Refund) =>
				this.refunds.some((other) => same(other.reservationID, item.reservationID));
			this.refunds = [...this.refunds, ...page.cancellations.filter((item) => !known(item))];
			this.next = page.next ?? null;
		});
	}
}
