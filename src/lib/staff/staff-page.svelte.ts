import { readSession, type AuthSession } from '#lib/auth/client.js';
import { StaffFailure } from './client.js';
import type { Facility } from './schemas.js';

export const denied =
	'この施設か対象が見つからないか、操作する権限がありません。所属や役割が変わった可能性があります。';
const unread = '情報を取得できませんでした。時間をおいてもう一度お試しください。';

/** Session, facility and one operation at a time. Each screen adds its own data. */
export abstract class StaffPage<Client extends { facilities: () => Promise<Facility[]> }> {
	facilities = $state.raw<Facility[] | null>(null);
	facility = $state.raw<Facility | null>(null);
	/** The facility whose data was requested last, even if that failed. */
	wanted = $state('');
	/** A change was sent, but no answer arrived. */
	uncertain = $state(false);
	busy = $state(false);
	login = $state(false);
	notice = $state('');
	now = $state(0);
	/** A change is on its way and its result is unknown. */
	protected sent = false;
	/** A change that the API confirmed during the current operation. */
	protected saved = '';
	private owner: AuthSession | null = null;
	private request = new AbortController();

	protected abstract connect(csrfToken: string, signal: AbortSignal): Client;
	/** Reads a facility's data. The returned function shows it once the session is checked again. */
	protected abstract read(api: Client, facility: Facility): Promise<() => void>;
	/** Forgets everything that belongs to a facility, including unsent input. */
	protected abstract clear(): void;

	get canChange() {
		return this.facility?.role === 'owner' || this.facility?.role === 'manager';
	}

	/** The signed-in person. */
	protected get userID() {
		return this.owner?.userID ?? '';
	}

	private closeFacility() {
		this.facility = null;
		this.wanted = '';
		this.uncertain = false;
		this.clear();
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
				(unresolved ? '送信した操作の結果は確認できていません。ログイン後に確認してください。' : '')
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

	protected async authorize(signal: AbortSignal) {
		const session = await readSession(AbortSignal.any([signal, AbortSignal.timeout(12_000)]));
		signal.throwIfAborted();
		if (
			!session ||
			Date.now() >= session.expiresAtUnixSeconds * 1000 ||
			(this.owner &&
				(this.owner.userID !== session.userID || this.owner.csrfToken !== session.csrfToken))
		)
			throw new StaffFailure(401);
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
			if (!signal.aborted && error instanceof StaffFailure) this.lost();
		}
	}

	protected async run(work: (api: Client, signal: AbortSignal) => Promise<void>, unknown = unread) {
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
				this.connect(csrfToken, AbortSignal.any([signal, AbortSignal.timeout(15_000)])),
				signal
			);
		} catch (error) {
			if (signal.aborted) return;
			const status = error instanceof StaffFailure ? error.status : 0;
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
			this.notice = denied + (uncertain ? '送信した操作の結果は確認できていません。' : '');
		});
	}

	protected async load(api: Client, signal: AbortSignal, facility: Facility) {
		this.wanted = facility.id;
		const show = await this.read(api, facility);
		await this.authorize(signal);
		this.facility = facility;
		show();
	}
}
