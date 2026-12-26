import { StaffFailure } from '#lib/staff/client.js';
import type { Facility } from '#lib/staff/schemas.js';
import { StaffPage } from '#lib/staff/staff-page.svelte.js';
import { pricesClient } from './client.js';
import { amount, parseAmount } from './money.js';
import type { Price, PriceChange, Product } from './schemas.js';

type Client = ReturnType<typeof pricesClient>;
type Shown = { product: Product; price: Price; changes: PriceChange[]; next?: number };

/** `uncertain` means that the price must be read again before anything else can be sent. */
export class Prices extends StaffPage<Client> {
	products = $state.raw<Product[]>([]);
	/** The product whose price was requested last, even if that failed. */
	chosen = $state('');
	shown = $state.raw<Shown | null>(null);
	/** Belongs to one product. */
	draft = $state('');
	/** The new price, waiting for the person's confirmation. */
	proposal = $state.raw<string | null>(null);

	protected connect = pricesClient;

	protected clear() {
		this.products = [];
		this.close();
	}

	private close() {
		this.chosen = '';
		this.shown = null;
		this.draft = '';
		this.proposal = null;
	}

	protected async read(api: Client, facility: Facility) {
		const products = await api.products(facility.id);
		const open = products.find((item) => item.id === this.chosen);
		const show = open && (await this.readPrice(api, facility, open));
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
	private async snapshot(api: Client, facility: Facility, product: Product) {
		for (let attempt = 0; attempt < 3; attempt += 1) {
			const price = await api.price(facility.id, product.id);
			const page = await api.changes(facility.id, product.id);
			if ((page.changes[0]?.revision ?? 0) === price.revision) return { price, ...page };
		}
		throw new StaffFailure(503);
	}

	private async readPrice(api: Client, facility: Facility, product: Product) {
		const { price, changes, next } = await this.snapshot(api, facility, product);
		return () => {
			this.shown = { product, price, changes, next };
			this.proposal = null;
			if (!this.uncertain) return;
			this.uncertain = false;
			this.notice = `単価を読み直しました。現在は${amount(price.unitPriceMinor, price.currency)}です。変更が反映されたかを、履歴とあわせて確認してください。反映されていなくても、処理が遅れて後から変わる場合があります。`;
		};
	}

	/** The result of the change is already known. A failed read must not hide it. */
	private async reread(api: Client, signal: AbortSignal, facility: Facility, product: Product) {
		try {
			const show = await this.readPrice(api, facility, product);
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
			const show = await this.readPrice(api, facility, product);
			await this.authorize(signal);
			show();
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

	propose() {
		if (this.busy || this.uncertain || !this.canChange || !this.shown) return false;
		const price = parseAmount(this.draft);
		this.notice = '';
		if (price === null) this.notice = '新しい単価は、0以上10億以下の整数で入力してください。';
		else if (price === this.shown.price.unitPriceMinor)
			this.notice = '現在の単価と同じです。変更する単価を入力してください。';
		else this.proposal = price;
		return this.proposal !== null;
	}

	withdraw() {
		if (this.busy) return;
		this.proposal = null;
		this.notice = '';
	}

	change() {
		const { facility, shown, proposal } = this;
		if (!facility || !shown || proposal === null || !this.canChange) return Promise.resolve();
		const { product, price: from } = shown;
		return this.run(async (api, signal) => {
			let price: Price;
			this.sent = true;
			try {
				price = await api.change(facility.id, product.id, from, proposal);
			} catch (error) {
				signal.throwIfAborted();
				const status = error instanceof StaffFailure ? error.status : 0;
				if (status === 400) {
					this.sent = false;
					this.proposal = null;
					this.notice = '単価は変更していません。新しい単価を確認してください。';
					return;
				}
				if (status === 409) {
					this.sent = false;
					this.proposal = null;
					const kept = '単価は変更していません。表示していた間に、別の変更がありました。';
					// The typed amount stays, but it needs a new look at the current price.
					this.notice = (await this.reread(api, signal, facility, product))
						? kept + '現在の単価と履歴を確認してから、もう一度変更してください。'
						: kept + '最新の単価を取得できなかったため、一覧を更新してください。';
					return;
				}
				if (![401, 403, 404, 429].includes(status)) {
					this.uncertain = true;
					this.proposal = null;
				}
				throw error;
			}
			this.sent = false;
			this.saved = '単価は変更されました。';
			this.proposal = null;
			this.draft = '';
			this.shown = { ...shown, price };
			const done = `単価を${amount(from.unitPriceMinor, from.currency)}から${amount(price.unitPriceMinor, price.currency)}に変更しました。`;
			this.notice = (await this.reread(api, signal, facility, product))
				? done
				: done + '履歴を取得できなかったため、一覧を更新してください。';
		}, '単価を変更できたか確認できていません。もう一度送らずに、単価を読み直してください。');
	}
}
