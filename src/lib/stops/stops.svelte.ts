import { readSession, type AuthSession } from '#lib/auth/client.js';
import { stopsClient, StopFailure } from './client.js';
import { currentMinute, localMinute } from './labels.js';
import {
	stopRequestSchema,
	type AffectedBooking,
	type Facility,
	type Resource,
	type Stop,
	type StopRequest
} from './schemas.js';

type Client = ReturnType<typeof stopsClient>;
type Proposal = { key: string; request: StopRequest };
type Affected = { stop: Stop; bookings: AffectedBooking[]; next?: string };

const denied =
	'この施設か対象が見つからないか、操作する権限がありません。所属や役割が変わった可能性があります。';
const unread = '情報を取得できませんでした。時間をおいてもう一度お試しください。';
const blank = () => ({
	scope: '',
	resourceID: '',
	startsAt: localMinute(Date.now()),
	endsAt: '',
	reason: ''
});

export class Stops {
	facilities = $state.raw<Facility[] | null>(null);
	facility = $state.raw<Facility | null>(null);
	/** The facility whose data was requested last, even if that failed. */
	wanted = $state('');
	resources = $state.raw<Resource[]>([]);
	stops = $state.raw<Stop[]>([]);
	next = $state.raw<string | undefined>();
	affected = $state.raw<Affected | null>(null);
	/** Belongs to one facility. It must never carry over to another one. */
	draft = $state(blank());
	proposal = $state.raw<Proposal | null>(null);
	/** The registration was sent, but no answer arrived. Sending it again is safe. */
	uncertain = $state(false);
	releasing = $state.raw<Stop | null>(null);
	busy = $state(false);
	login = $state(false);
	notice = $state('');
	now = $state(0);
	private owner: AuthSession | null = null;
	private request = new AbortController();
	private since = '';
	/** A change is on its way and its result is unknown. */
	private sent = false;
	/** A change that the API confirmed during the current operation. */
	private saved = '';

	get canChange() {
		return this.facility?.role === 'owner' || this.facility?.role === 'manager';
	}

	private closeFacility() {
		this.facility = null;
		this.wanted = '';
		this.resources = [];
		this.stops = [];
		this.next = undefined;
		this.affected = null;
		this.draft = blank();
		this.proposal = null;
		this.uncertain = false;
		this.releasing = null;
	}

	reset(notice = '') {
		this.request.abort();
		this.closeFacility();
		this.facilities = null;
		this.owner = null;
		this.sent = false;
		this.saved = '';
		this.busy = false;
		this.login = false;
		this.notice = notice;
	}

	private lost() {
		const unresolved = this.sent || this.uncertain;
		this.reset(
			this.saved +
				'ログインが必要です。もう一度ログインしてください。' +
				(unresolved
					? '送信した操作の結果は確認できていません。ログイン後に一覧で確認してください。'
					: '')
		);
		this.login = true;
	}

	mount() {
		const tick = () => {
			this.now = Date.now();
			if (this.owner && this.now >= this.owner.expiresAtUnixSeconds * 1000) this.lost();
		};
		// Browsers may restore this page after a logout elsewhere.
		const restored = (event: PageTransitionEvent) => {
			if (event.persisted) void this.start();
		};
		const shown = () => {
			if (!document.hidden) void this.verify();
		};
		tick();
		const timer = setInterval(tick, 1000);
		window.addEventListener('pageshow', restored);
		document.addEventListener('visibilitychange', shown);
		void this.start();
		return () => {
			clearInterval(timer);
			window.removeEventListener('pageshow', restored);
			document.removeEventListener('visibilitychange', shown);
			this.reset();
		};
	}

	private async authorize(signal: AbortSignal) {
		const session = await readSession(AbortSignal.any([signal, AbortSignal.timeout(12_000)]));
		signal.throwIfAborted();
		if (
			!session ||
			Date.now() >= session.expiresAtUnixSeconds * 1000 ||
			(this.owner &&
				(this.owner.userID !== session.userID || this.owner.csrfToken !== session.csrfToken))
		)
			throw new StopFailure(401);
		this.owner = session;
		return session;
	}

	/** Another tab may have signed out while this one was hidden. */
	private async verify() {
		const { signal } = this.request;
		if (this.busy || !this.owner) return;
		try {
			await this.authorize(signal);
		} catch (error) {
			// An unreachable service says nothing about the session.
			if (!signal.aborted && error instanceof StopFailure) this.lost();
		}
	}

	private async run(work: (api: Client, signal: AbortSignal) => Promise<void>, unknown = unread) {
		if (this.busy) return;
		this.busy = true;
		this.notice = '';
		this.login = false;
		this.request.abort();
		this.request = new AbortController();
		const { signal } = this.request;
		try {
			const { csrfToken } = await this.authorize(signal);
			await work(
				stopsClient(csrfToken, AbortSignal.any([signal, AbortSignal.timeout(15_000)])),
				signal
			);
		} catch (error) {
			if (signal.aborted) return;
			const status = error instanceof StopFailure ? error.status : 0;
			if (status === 401 || status === 403) this.lost();
			else if (status === 404) {
				// After a refused read, stop showing data that may no longer be read.
				if (!this.sent && !this.uncertain) this.closeFacility();
				this.notice = denied;
			} else if (status === 429)
				this.notice = '操作が集中しています。少し待ってから、もう一度お試しください。';
			else this.notice = this.sent ? unknown : unread;
		} finally {
			if (!signal.aborted) {
				this.now = Date.now();
				this.sent = false;
				this.saved = '';
				this.busy = false;
			}
		}
	}

	start() {
		this.reset();
		return this.run(async (api, signal) => {
			const facilities = await api.facilities();
			await this.authorize(signal);
			this.facilities = facilities;
			if (facilities.length === 1) await this.load(api, signal, facilities[0]);
		});
	}

	select(id: string) {
		const facility = this.facilities?.find((item) => item.id === id);
		if (this.busy || this.uncertain || !facility) return Promise.resolve();
		this.closeFacility();
		return this.run((api, signal) => this.load(api, signal, facility));
	}

	/** Reads the role again as well, because it may have changed since the page opened. */
	refresh() {
		const { wanted } = this;
		return this.run(async (api, signal) => {
			const facilities = await api.facilities();
			await this.authorize(signal);
			this.facilities = facilities;
			const facility = facilities.find((item) => item.id === wanted);
			if (facility) return this.load(api, signal, facility);
			const { uncertain } = this;
			this.closeFacility();
			this.notice = denied + (uncertain ? '送信した停止の登録結果は確認できていません。' : '');
		});
	}

	private async load(api: Client, signal: AbortSignal, facility: Facility) {
		this.wanted = facility.id;
		const since = currentMinute(Date.now());
		const [resources, page] = await Promise.all([
			api.resources(facility.id),
			api.stops(facility.id, since)
		]);
		await this.authorize(signal);
		this.since = since;
		this.facility = facility;
		this.resources = resources;
		this.stops = page.blocks;
		this.next = page.next;
		this.affected = null;
		this.releasing = null;
		if (!this.canChange && !this.uncertain) this.proposal = null;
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
				const status = error instanceof StopFailure ? error.status : 0;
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
			if (error instanceof StopFailure && [401, 403].includes(error.status)) throw error;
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
}
