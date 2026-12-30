import { StaffFailure } from '#lib/staff/client.js';
import type { Facility } from '#lib/staff/schemas.js';
import { StaffPage } from '#lib/staff/staff-page.svelte.js';
import { refundsClient } from './client.js';
import { outcomesFor } from './labels.js';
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
	private asked: boolean | null = null;

	protected connect = refundsClient;

	protected clear() {
		this.refunds = [];
		this.next = null;
		this.stopRecording();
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
		return this.run(async (api, signal) => {
			this.sent = true;
			let done =
				outcome === 'reopened' ? '対応済みの記録を取り消しました。' : '対応を記録しました。';
			try {
				await api.resolve(facility.id, request.data);
				this.saved = done;
			} catch (error) {
				signal.throwIfAborted();
				if (!(error instanceof StaffFailure) || error.status !== 409) throw error;
				done =
					'今回の内容は記録していません。すでに対応が記録されているか、返金の状況が変わりました。「すべて」で最新の状態を確認してください。';
			}
			this.sent = false;
			this.stopRecording();
			try {
				await this.load(api, signal, facility);
				this.notice = done;
			} catch (error) {
				signal.throwIfAborted();
				if (error instanceof StaffFailure && [401, 403].includes(error.status)) throw error;
				this.notice = done + '表示を更新できなかったため、一覧を更新してください。';
			}
		}, '記録できたか確認できていません。一覧を更新して確認してください。同じ対応が二重に記録されることはありません。');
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
