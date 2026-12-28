import { ProductPage } from '#lib/staff/product-page.svelte.js';
import type { Facility, Product } from '#lib/staff/schemas.js';
import { pricesClient } from './client.js';
import { amount, parseAmount } from './money.js';
import type { Price, PriceChange } from './schemas.js';

type Client = ReturnType<typeof pricesClient>;
type Shown = { product: Product; price: Price; changes: PriceChange[]; next?: number };

/** The proposal is the new price in minor units. */
export class Prices extends ProductPage<Client, Shown, string> {
	/** Belongs to one product. */
	draft = $state('');

	protected readonly subject = '単価';
	protected connect = pricesClient;

	protected clearDraft() {
		this.draft = '';
	}

	protected describe({ price }: Shown) {
		return `現在は${amount(price.unitPriceMinor, price.currency)}です。`;
	}

	protected async snapshot(api: Client, facility: Facility, product: Product) {
		const [price, { changes, next }] = await this.consistent(
			() => api.price(facility.id, product.id),
			() => api.changes(facility.id, product.id)
		);
		return { product, price, changes, next };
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

	change() {
		const { proposal } = this;
		return this.submit(async (api, facility, shown) => {
			const { price: from, product } = shown;
			const price = await api.change(facility.id, product.id, from, proposal!);
			return {
				shown: { ...shown, price },
				done: `単価を${amount(from.unitPriceMinor, from.currency)}から${amount(price.unitPriceMinor, price.currency)}に変更しました。`
			};
		});
	}
}
