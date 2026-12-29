import { StaffFailure } from '#lib/staff/client.js';
import type { Facility } from '#lib/staff/schemas.js';
import { StaffPage } from '#lib/staff/staff-page.svelte.js';
import { stopsClient } from './client.js';
import { localMinute } from '#lib/staff/time.js';
import { currentMinute } from './labels.js';
import {
	cancelRequestSchema,
	stopRequestSchema,
	type AffectedBooking,
	type BookingState,
	type Resource,
	type Stop,
	type StopRequest
} from './schemas.js';

type Client = ReturnType<typeof stopsClient>;
type Proposal = { key: string; request: StopRequest };
type Affected = { stop: Stop; bookings: AffectedBooking[]; next?: string };

/** One booking as it was last read, and one key for every attempt to cancel it. */
export type Cancellation = { key: string; reservationID: string; preview: BookingState };

const blank = () => ({
	scope: '',
	resourceID: '',
	startsAt: localMinute(Date.now()),
	endsAt: '',
	reason: ''
});

/** `uncertain` means that sending the same proposal again is safe. */
export class Stops extends StaffPage<Client> {
	resources = $state.raw<Resource[]>([]);
	stops = $state.raw<Stop[]>([]);
	next = $state.raw<string | undefined>();
	affected = $state.raw<Affected | null>(null);
	/** Belongs to one facility. It must never carry over to another one. */
	draft = $state(blank());
	proposal = $state.raw<Proposal | null>(null);
	releasing = $state.raw<Stop | null>(null);
	cancellation = $state.raw<Cancellation | null>(null);
	/** The reason for a cancellation. */
	cause = $state('');
	private since = '';

	protected connect = stopsClient;

	protected clear() {
		this.resources = [];
		this.stops = [];
		this.next = undefined;
		this.affected = null;
		this.draft = blank();
		this.proposal = null;
		this.releasing = null;
		this.cancellation = null;
		this.cause = '';
	}

	protected async read(api: Client, facility: Facility) {
		const since = currentMinute(Date.now());
		const [resources, page] = await Promise.all([
			api.resources(facility.id),
			api.stops(facility.id, since)
		]);
		return () => {
			this.since = since;
			this.resources = resources;
			this.stops = page.blocks;
			this.next = page.next;
			this.affected = null;
			this.releasing = null;
			if (!this.canChange && !this.uncertain) this.proposal = null;
			if (!this.uncertain) this.cancellation = null;
		};
	}

	more() {
		const { facility, next } = this;
		if (!facility || !next) return Promise.resolve();
		return this.run(async (api, signal) => {
			const page = await api.stops(facility.id, this.since, next);
			await this.authorize(signal);
			this.stops = [...this.stops, ...page.blocks];
			this.next = page.next;
		});
	}

	/** Freezes the conditions and one key. Both stay the same for every retry. */
	propose(draft: unknown) {
		if (this.busy || !this.canChange || this.uncertain) return false;
		const request = stopRequestSchema.safeParse(draft);
		this.notice = '';
		if (!request.success) {
			this.notice = '対象と期間を確認してください。終了は開始より後にします。';
			return false;
		}
		if (Date.parse(request.data.endsAt) <= Date.now()) {
			this.notice = '終了日時には、現在より後の日時を指定してください。';
			return false;
		}
		this.releasing = null;
		this.cancellation = null;
		this.proposal = { key: crypto.randomUUID(), request: request.data };
		return true;
	}

	withdraw() {
		if (this.busy) return;
		this.notice = this.uncertain
			? '送信した停止は登録されている可能性があります。一覧を更新して確認してください。'
			: '';
		this.proposal = null;
		this.uncertain = false;
	}

	register() {
		const { facility, proposal } = this;
		if (!facility || !proposal || !this.canChange) return Promise.resolve();
		return this.run(async (api, signal) => {
			let stop: Stop;
			this.sent = true;
			try {
				stop = await api.register(facility.id, proposal.key, proposal.request);
			} catch (error) {
				signal.throwIfAborted();
				const status = error instanceof StaffFailure ? error.status : 0;
				if (status === 400 || status === 409) {
					// Nothing is stored under this key and these conditions.
					this.sent = false;
					this.proposal = null;
					this.uncertain = false;
					this.notice =
						status === 400
							? '停止を登録できませんでした。期間と対象を確認してください。'
							: '停止を登録できませんでした。最初からやり直してください。';
					return;
				}
				if (![401, 403, 404, 429].includes(status)) this.uncertain = true;
				throw error;
			}
			this.sent = false;
			this.saved = '停止は登録されました。';
			this.proposal = null;
			this.uncertain = false;
			this.draft = blank();
			const fresh = await this.reload(api, signal, facility, stop);
			if (stop.release) this.notice = 'この停止は登録済みですが、その後に解除されています。';
			else
				this.notice = fresh
					? '停止を登録しました。影響する予約を確認してください。既存の予約は取り消されていません。'
					: '停止を登録しました。表示を更新できなかったため、一覧を更新してください。';
		}, '停止を登録できたか確認できていません。同じ内容で送り直しても、二重には登録されません。');
	}

	confirmRelease(stop: Stop | null) {
		if (this.busy || (stop && (!this.canChange || stop.release || this.uncertain))) return;
		this.proposal = null;
		this.cancellation = null;
		this.releasing = stop;
		this.notice = '';
	}

	release() {
		const { facility, releasing } = this;
		if (!facility || !releasing || !this.canChange) return Promise.resolve();
		return this.run(async (api, signal) => {
			this.sent = true;
			const stop = await api.release(releasing);
			this.sent = false;
			this.saved = '停止は解除されました。';
			this.releasing = null;
			this.stops = this.stops.map((item) => (item.id === stop.id ? stop : item));
			const fresh = await this.reload(api, signal, facility);
			this.notice =
				'停止を解除しました。同じ期間に別の停止があれば、その停止は続きます。' +
				(fresh ? '' : '表示を更新できなかったため、一覧を更新してください。');
		}, '解除できたか確認できていません。一覧を更新して、停止の状態を確認してください。');
	}

	/** The change is already stored. A failed read must not look like a failed change. */
	private async reload(api: Client, signal: AbortSignal, facility: Facility, stop?: Stop) {
		try {
			await this.load(api, signal, facility);
			if (stop) await this.showAffected(api, signal, stop);
			return true;
		} catch (error) {
			signal.throwIfAborted();
			if (error instanceof StaffFailure && [401, 403].includes(error.status)) throw error;
			return false;
		}
	}

	private async showAffected(api: Client, signal: AbortSignal, stop: Stop) {
		const page = await api.affected(stop);
		await this.authorize(signal);
		this.affected = { stop, ...page };
	}

	show(stop: Stop) {
		return this.run((api, signal) => this.showAffected(api, signal, stop));
	}

	moreAffected() {
		const { affected } = this;
		if (!affected?.next) return Promise.resolve();
		return this.run(async (api, signal) => {
			const page = await api.affected(affected.stop, affected.next);
			await this.authorize(signal);
			const bookings = [...affected.bookings, ...page.bookings];
			this.affected = { stop: affected.stop, bookings, next: page.next };
		});
	}

	/** Any member may look. The API decides again whether the booking can be cancelled. */
	review(reservationID: string) {
		const { facility, affected } = this;
		if (!facility || this.busy || this.uncertain) return Promise.resolve();
		// If this read fails, an earlier booking must not stay open for cancellation.
		this.cancellation = null;
		return this.run(async (api, signal) => {
			const preview = await api.booking(facility.id, reservationID);
			await this.authorize(signal);
			this.proposal = null;
			this.releasing = null;
			this.cause = affected?.stop.registration?.reason ?? '';
			this.cancellation = { key: crypto.randomUUID(), reservationID, preview };
		});
	}

	closeCancellation() {
		if (this.busy) return;
		this.notice = this.uncertain
			? '送信した取消は受け付けられている可能性があります。影響する予約から、予約の状態を確認してください。'
			: '';
		this.cancellation = null;
		this.uncertain = false;
	}

	cancelBooking() {
		const { facility, cancellation, cause } = this;
		if (!facility || !cancellation || !this.canChange || cancellation.preview.state !== 'available')
			return Promise.resolve();
		const { key, reservationID, preview } = cancellation;
		const { currency, refundMinor } = preview;
		const request = cancelRequestSchema.safeParse({
			reservationID,
			reason: cause,
			currency,
			refundMinor
		});
		if (!request.success) {
			this.notice = '取消の理由を選んでください。';
			return Promise.resolve();
		}
		return this.run(async (api, signal) => {
			this.sent = true;
			try {
				const receipt = await api.cancel(facility.id, key, request.data);
				this.sent = false;
				this.saved = '予約の取消は受け付けられました。';
				this.uncertain = false;
				this.cancellation = {
					...cancellation,
					preview: {
						state: 'accepted',
						currency: receipt.currency,
						totalMinor: preview.totalMinor,
						refundMinor: receipt.refundMinor,
						firstUseAt: preview.firstUseAt,
						acceptedAt: receipt.acceptedAt,
						acceptedBy: 'facility'
					}
				};
				this.notice = '予約の取消を受け付けました。返金はこれから処理されます。';
			} catch (error) {
				signal.throwIfAborted();
				const status = error instanceof StaffFailure ? error.status : 0;
				if (status === 409) {
					// Someone else may have cancelled it, or the visit began. Only the booking can tell.
					this.uncertain = true;
					const { state } = await this.readAgain(api, signal, facility, cancellation);
					this.sent = false;
					this.uncertain = false;
					this.notice =
						state === 'accepted'
							? 'この申請では取り消していませんが、予約の取消はすでに受け付けられています。'
							: '予約を取り消せませんでした。最新の状態を確認してください。';
					return;
				}
				if (status === 400) {
					this.sent = false;
					this.uncertain = false;
					this.notice = '予約を取り消せませんでした。閉じてから、最初からやり直してください。';
					return;
				}
				if (![401, 403, 404, 429].includes(status)) this.uncertain = true;
				throw error;
			}
		}, '取消を受け付けたか確認できていません。同じ内容で送り直しても、二重には取り消されません。');
	}

	/** Looks at the booking without sending the cancellation again. */
	checkCancellation() {
		const { facility, cancellation } = this;
		if (!facility || !cancellation || !this.uncertain) return Promise.resolve();
		return this.run(async (api, signal) => {
			const { state } = await this.readAgain(api, signal, facility, cancellation);
			// An unchanged booking does not prove that the earlier request failed.
			if (state === 'available') {
				this.notice =
					'予約はまだ取り消されていません。送信した取消が処理中の可能性があります。' +
					(this.canChange
						? '同じ内容で送り直しても、二重には取り消されません。'
						: '時間をおいて、もう一度確認してください。');
				return;
			}
			this.uncertain = false;
			this.notice =
				state === 'accepted'
					? '予約の取消は受け付けられています。'
					: '予約は取り消されていません。最新の状態を確認してください。';
		});
	}

	private async readAgain(
		api: Client,
		signal: AbortSignal,
		facility: Facility,
		cancellation: Cancellation
	) {
		const preview = await api.booking(facility.id, cancellation.reservationID);
		await this.authorize(signal);
		this.cancellation = { ...cancellation, preview };
		return preview;
	}
}
