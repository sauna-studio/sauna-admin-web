import { StaffFailure } from './client.js';
import type { Facility, Product } from './schemas.js';
import { StaffPage } from './staff-page.svelte.js';

type ProductClient = {
	facilities: () => Promise<Facility[]>;
	products: (facilityID: string) => Promise<Product[]>;
};
type Versioned = { changes: { revision: number }[] };

/**
 * One product of a facility, whose changes name the version that the person saw.
 * `uncertain` means that it must be read again before anything else can be sent.
 */
export abstract class ProductPage<
	Client extends ProductClient,
	Shown extends { product: Product },
	Proposal
> extends StaffPage<Client> {
	products = $state.raw<Product[]>([]);
	/** The product that was requested last, even if that failed. */
	chosen = $state('');
	shown = $state.raw<Shown | null>(null);
	/** A change that waits for the person's confirmation. */
	proposal = $state.raw<Proposal | null>(null);

	/** What this screen changes, as used in its messages. */
	protected abstract readonly subject: string;
	/** What to look at when the API refuses the content of a change. */
	protected readonly advice: string = '入力した内容を確認してください。';
	protected abstract snapshot(api: Client, facility: Facility, product: Product): Promise<Shown>;
	/** Forgets unsent input, which belongs to one product. */
	protected abstract clearDraft(): void;
	/** A sentence about the current state after an unknown result. */
	protected abstract describe(shown: Shown): string;

	protected clear() {
		this.products = [];
		this.close();
	}

	private close() {
		this.chosen = '';
		this.shown = null;
		this.proposal = null;
		this.clearDraft();
	}

	protected async read(api: Client, facility: Facility) {
		const products = await api.products(facility.id);
		const open = products.find((item) => item.id === this.chosen);
		const show = open && (await this.readProduct(api, facility, open));
		return () => {
			this.products = products;
			if (show) return show();
			this.close();
			if (!this.uncertain) return;
			this.uncertain = false;
			this.notice = '商品が見つからないため、変更の結果を確認できませんでした。';
		};
	}

	/** Two reads. A change in between would leave the newest entry out of one of them. */
	protected async consistent<Current extends { revision: number }, History extends Versioned>(
		current: () => Promise<Current>,
		history: () => Promise<History>
	) {
		for (let attempt = 0; attempt < 3; attempt += 1) {
			const value = await current();
			const page = await history();
			if ((page.changes[0]?.revision ?? 0) === value.revision) return [value, page] as const;
		}
		throw new StaffFailure(503);
	}

	/** Drops input that the new state already contains. It could undo a later change by someone else. */
	protected settleDraft() {}

	private show(shown: Shown) {
		this.shown = shown;
		// The name may have changed since the list was read.
		this.products = this.products.map((item) =>
			item.id === shown.product.id ? shown.product : item
		);
		this.settleDraft();
	}

	private async readProduct(api: Client, facility: Facility, product: Product) {
		const shown = await this.snapshot(api, facility, product);
		return () => {
			this.show(shown);
			this.proposal = null;
			if (!this.uncertain) return;
			this.uncertain = false;
			this.notice = `${this.subject}を読み直しました。${this.describe(shown)}変更が反映されたかを、履歴とあわせて確認してください。反映されていなくても、処理が遅れて後から変わる場合があります。`;
		};
	}

	/** The result of the change is already known. A failed read must not hide it. */
	protected async reread(
		api: Client,
		signal: AbortSignal,
		facility: Facility,
		product: Product
	): Promise<boolean> {
		try {
			const show = await this.readProduct(api, facility, product);
			await this.authorize(signal);
			show();
			return true;
		} catch (error) {
			signal.throwIfAborted();
			if (error instanceof StaffFailure && [401, 403].includes(error.status)) throw error;
			return false;
		}
	}

	open(id: string) {
		const { facility } = this;
		const product = this.products.find((item) => item.id === id);
		if (this.busy || this.uncertain || !facility || !product) return Promise.resolve();
		this.close();
		this.chosen = id;
		return this.run(async (api, signal) => {
			const show = await this.readProduct(api, facility, product);
			await this.authorize(signal);
			show();
		});
	}

	withdraw() {
		if (this.busy) return;
		this.proposal = null;
		this.notice = '';
	}

	/** The typed input stays, but it needs a new look at the current state. */
	protected async explainConflict(
		api: Client,
		signal: AbortSignal,
		facility: Facility,
		product: Product
	) {
		this.proposal = null;
		const kept = `${this.subject}は変更していません。表示していた間に、別の変更がありました。`;
		this.notice = (await this.reread(api, signal, facility, product))
			? kept + `現在の${this.subject}と履歴を確認してから、もう一度変更してください。`
			: kept + `最新の${this.subject}を取得できなかったため、一覧を更新してください。`;
	}

	/** Sends one change. `send` returns the new state and a sentence that says what was done. */
	protected submit(
		send: (api: Client, facility: Facility, shown: Shown) => Promise<{ shown: Shown; done: string }>
	) {
		const { facility, shown } = this;
		if (!facility || !shown || this.proposal === null || !this.canChange) return Promise.resolve();
		const { product } = shown;
		return this.run(async (api, signal) => {
			let result: Awaited<ReturnType<typeof send>>;
			this.sent = true;
			try {
				result = await send(api, facility, shown);
			} catch (error) {
				signal.throwIfAborted();
				const status = error instanceof StaffFailure ? error.status : 0;
				if (status === 400) {
					this.sent = false;
					this.proposal = null;
					// The refusal may come from something that changed, such as the date.
					await this.reread(api, signal, facility, product);
					this.notice = `${this.subject}は変更していません。${this.advice}`;
					return;
				}
				if (status === 409) {
					this.sent = false;
					return this.explainConflict(api, signal, facility, product);
				}
				if (![401, 403, 404, 429].includes(status)) {
					this.uncertain = true;
					this.proposal = null;
				}
				throw error;
			}
			this.sent = false;
			this.saved = `${this.subject}は変更されました。`;
			this.proposal = null;
			this.clearDraft();
			this.show(result.shown);
			this.notice = (await this.reread(api, signal, facility, product))
				? result.done
				: result.done + '履歴を取得できなかったため、一覧を更新してください。';
		}, `${this.subject}を変更できたか確認できていません。もう一度送らずに、${this.subject}を読み直してください。`);
	}
}
