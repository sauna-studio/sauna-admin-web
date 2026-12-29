import { StaffFailure } from '#lib/staff/client.js';
import { guid, type Facility } from '#lib/staff/schemas.js';
import { StaffPage } from '#lib/staff/staff-page.svelte.js';
import { messagesClient, pageSize } from './client.js';
import {
	messageText,
	type Message,
	type MessagePage,
	type Position,
	type Reply,
	type StaffConversation
} from './schemas.js';

type Client = ReturnType<typeof messagesClient>;
type Attempt = { key: string; body: Reply };
type Open = {
	conversation: StaffConversation;
	/** Oldest first. */
	messages: Message[];
	hasEarlier: boolean;
	/** The last number that the person asked for. Messages that arrived by themselves come after it. */
	seen: number;
};

// The API shares one request limit among all staff.
const interval = 60_000;
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

export class MessagesView extends StaffPage<Client> {
	conversations = $state.raw<StaffConversation[]>([]);
	next = $state.raw<Position | null>(null);
	onlyWaiting = $state(true);
	opened = $state.raw<Open | null>(null);
	text = $state('');
	/** The reply as it was sent, until its result is known. Repeating it cannot save it twice. */
	attempt = $state.raw<Attempt | null>(null);
	/** What the last check in the background found. It never replaces the notice. */
	news = $state('');
	/** Unsent replies of the conversations that were left. */
	private drafts: { reservationID: string; text: string; seen: number }[] = [];
	private asked: boolean | null = null;
	private checking = new AbortController();

	protected connect = messagesClient;

	/** The signed-in person, to mark their own replies. */
	get self() {
		return this.userID;
	}

	protected clear() {
		this.checking.abort();
		this.conversations = [];
		this.next = null;
		this.opened = null;
		this.text = '';
		this.attempt = null;
		this.news = '';
		this.drafts = [];
	}

	override mount() {
		const stop = super.mount();
		const timer = setInterval(() => void this.check(), interval);
		return () => {
			clearInterval(timer);
			stop();
		};
	}

	/** An action of the person replaces a check in the background. */
	protected override run(...work: Parameters<StaffPage<Client>['run']>) {
		if (!this.busy) this.checking.abort();
		return super.run(...work);
	}

	protected async read(api: Client, facility: Facility) {
		const waiting = this.asked ?? this.onlyWaiting;
		const { opened } = this;
		const [page, current] = await Promise.all([
			api.conversations(facility.id, waiting),
			opened && api.messages(facility.id, opened.conversation.reservationID)
		]);
		return () => {
			this.onlyWaiting = waiting;
			this.conversations = page.conversations;
			this.next = page.next ?? null;
			this.news = '';
			// Reading again does not show that the writer of a draft noticed what is new.
			const seen = this.text.trim() ? this.opened?.seen : undefined;
			if (current) this.opened = shown(current, seen);
		};
	}

	filter(waiting: boolean) {
		const { facility } = this;
		if (!facility || this.busy) return Promise.resolve();
		return this.run(async (api, signal) => {
			this.asked = waiting;
			try {
				await this.load(api, signal, facility);
			} finally {
				this.asked = null;
			}
		});
	}

	more() {
		const { facility, next } = this;
		if (!facility || !next) return Promise.resolve();
		return this.run(async (api, signal) => {
			const page = await api.conversations(facility.id, this.onlyWaiting, next);
			await this.authorize(signal);
			// A conversation that got a message meanwhile has moved to the top.
			const known = (item: StaffConversation) =>
				this.conversations.some((other) => same(other.reservationID, item.reservationID));
			this.conversations = [
				...this.conversations,
				...page.conversations.filter((item) => !known(item))
			];
			this.next = page.next ?? null;
		});
	}

	open(reservationID: string) {
		const { facility } = this;
		if (!facility || this.busy || this.uncertain) return Promise.resolve();
		const id = reservationID.trim();
		if (!guid.safeParse(id).success) {
			this.notice = '予約IDを確認してください。利用者の予約の明細に表示されています。';
			return Promise.resolve();
		}
		return this.run(async (api, signal) => {
			let page: MessagePage;
			try {
				page = await api.messages(facility.id, id);
			} catch (error) {
				signal.throwIfAborted();
				if (!(error instanceof StaffFailure) || error.status !== 404) throw error;
				// The rest of the facility may still be readable, so keep it open.
				this.notice =
					'この予約の会話を開けません。予約IDが違うか、この施設の予約ではない可能性があります。';
				return;
			}
			await this.authorize(signal);
			this.leave();
			const kept = this.drafts.find((draft) => same(draft.reservationID, id));
			this.opened = shown(page, kept?.seen);
			this.text = kept?.text ?? '';
			this.drafts = this.drafts.filter((draft) => !same(draft.reservationID, id));
			this.news = '';
		});
	}

	private leave() {
		const { opened, text } = this;
		if (opened && text.trim())
			this.drafts.push({
				reservationID: opened.conversation.reservationID,
				text,
				seen: opened.seen
			});
		this.opened = null;
		this.text = '';
	}

	close() {
		if (this.busy || this.uncertain) return Promise.resolve();
		this.leave();
		// The list may be older than the conversation that was just read.
		return this.refresh();
	}

	earlier() {
		const { facility, opened } = this;
		const before = opened?.messages[0]?.number;
		if (!facility || !opened || !before) return Promise.resolve();
		return this.run(async (api, signal) => {
			const page = await api.messages(facility.id, opened.conversation.reservationID, { before });
			await this.authorize(signal);
			this.opened = {
				...opened,
				messages: [...page.messages.toReversed(), ...opened.messages],
				hasEarlier: page.more
			};
		});
	}

	reply() {
		const { facility, opened } = this;
		if (!facility || !opened || this.busy) return Promise.resolve();
		let { attempt } = this;
		if (!attempt) {
			const checked = messageText(this.text);
			if ('problem' in checked) {
				this.notice = checked.problem;
				return Promise.resolve();
			}
			attempt = {
				key: crypto.randomUUID(),
				body: { seenNumber: opened.seen, text: checked.text }
			};
		}
		const { key, body } = attempt;
		const id = opened.conversation.reservationID;
		return this.run(async (api, signal) => {
			this.sent = true;
			try {
				await api.reply(facility.id, id, key, body);
			} catch (error) {
				signal.throwIfAborted();
				const status = error instanceof StaffFailure ? error.status : 0;
				if (status === 400 || status === 409) {
					// Nothing is stored under this key.
					this.sent = false;
					this.uncertain = false;
					this.attempt = null;
					this.notice = '返信していません。内容を見直して、もう一度お試しください。';
					return;
				}
				if (![401, 403, 404, 429].includes(status)) {
					this.attempt = attempt;
					this.uncertain = true;
				}
				throw error;
			}
			this.saved = '返信は送信されました。';
			this.attempt = null;
			this.uncertain = false;
			this.text = '';
			await this.finish(api, signal, facility, (current) =>
				current.waiting
					? '返信しました。新しいメッセージが届いているため、返信待ちのままです。'
					: '返信しました。'
			);
		}, '返信できたか確認できていません。同じ内容で送り直しても、二重には届きません。');
	}

	/** Gives up on a reply with an unknown result once the conversation was read again. */
	abandon() {
		const { facility } = this;
		if (!facility || !this.uncertain) return Promise.resolve();
		return this.run(async (api, signal) => {
			await this.load(api, signal, facility);
			this.uncertain = false;
			this.attempt = null;
			this.text = '';
			this.notice = '送り直しをやめました。先ほどの返信が届いているかを、会話で確認してください。';
		});
	}

	/** Messages that arrived by themselves since the person last looked. */
	get unseen() {
		return this.opened?.messages.filter(({ number }) => number > this.opened!.seen).length ?? 0;
	}

	acknowledge() {
		const { opened } = this;
		if (opened) this.opened = { ...opened, seen: opened.messages.at(-1)?.number ?? 0 };
	}

	/** Whoever starts to write has the current messages in view. Later ones may stay unnoticed. */
	write(text: string) {
		if (!this.text.trim() && text.trim()) this.acknowledge();
		this.text = text;
	}

	dismiss() {
		const { facility, opened } = this;
		if (!facility || !opened?.seen || this.uncertain) return Promise.resolve();
		const { seen } = opened;
		return this.run(async (api, signal) => {
			this.sent = true;
			await api.dismiss(facility.id, opened.conversation.reservationID, seen);
			this.saved = '返信不要にしました。';
			await this.finish(api, signal, facility, (current) =>
				current.waiting
					? '新しいメッセージが届いたため、返信待ちのままです。'
					: '返信不要にしました。利用者には表示されません。'
			);
		}, '返信不要にできたか確認できていません。もう一度押しても問題ありません。');
	}

	/** The result is already known. A failed read must not look like a failed change. */
	private async finish(
		api: Client,
		signal: AbortSignal,
		facility: Facility,
		notice: (current: StaffConversation) => string
	) {
		this.sent = false;
		const { saved } = this;
		try {
			await this.load(api, signal, facility);
			if (this.opened) this.notice = notice(this.opened.conversation);
		} catch (error) {
			signal.throwIfAborted();
			if (error instanceof StaffFailure && [401, 403].includes(error.status)) throw error;
			this.notice = saved + '表示を更新できなかったため、一覧を更新してください。';
		}
	}

	/** Whether the list shows this conversation with its latest message. */
	private lists(item: StaffConversation) {
		return this.conversations.some(
			(other) =>
				same(other.reservationID, item.reservationID) && other.lastMessageAt === item.lastMessageAt
		);
	}

	/** Looks for new messages without disturbing what the person is doing. */
	private async check() {
		const { facility, opened } = this;
		if (!facility || this.busy || document.hidden) return;
		this.checking.abort();
		this.checking = new AbortController();
		const { signal } = this.checking;
		// Reads need no CSRF token.
		const api = messagesClient('', AbortSignal.any([signal, AbortSignal.timeout(15_000)]));
		const after = opened?.messages.at(-1)?.number ?? 0;
		try {
			const [page, newer] = await Promise.all([
				api.conversations(facility.id, this.onlyWaiting),
				opened && api.messages(facility.id, opened.conversation.reservationID, { after })
			]);
			signal.throwIfAborted();
			this.news = '';
			if (this.conversations.length <= pageSize) {
				this.conversations = page.conversations;
				this.next = page.next ?? null;
			} else if (!opened && page.conversations.some((item) => !this.lists(item)))
				// Replacing the list would drop the further pages that the person asked for.
				this.news = '新しいメッセージがあります。「一覧を更新」を押すと表示します。';
			// The person may have confirmed or begun to write meanwhile, so keep the current state.
			if (this.opened && newer) {
				this.opened = {
					...this.opened,
					conversation: newer.conversation,
					messages: [...this.opened.messages, ...newer.messages]
				};
				if (newer.messages.length) this.news = '新しいメッセージが届きました。';
			}
		} catch (error) {
			if (signal.aborted) return;
			// Let the ordinary path decide what the person may still see.
			if (error instanceof StaffFailure && [401, 403, 404].includes(error.status))
				void this.refresh();
			else this.news = '最新の状態を確認できていません。通信状況をご確認ください。';
		}
	}
}

function shown({ conversation, messages, more }: MessagePage, seen?: number): Open {
	return {
		conversation,
		messages: messages.toReversed(),
		hasEarlier: more,
		seen: seen ?? messages[0]?.number ?? 0
	};
}
