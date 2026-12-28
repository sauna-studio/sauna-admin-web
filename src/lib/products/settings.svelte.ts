import { ProductPage } from '#lib/staff/product-page.svelte.js';
import type { Facility, Product } from '#lib/staff/schemas.js';
import { productsClient } from './client.js';
import type { Settings, SettingsChange, SettingsRequest, SettingsValues } from './schemas.js';
import {
	conditionText,
	parseConditions,
	parseName,
	sameConditions,
	type ConditionInput
} from './values.js';

type Client = ReturnType<typeof productsClient>;
type Shown = { product: Product; settings: Settings; changes: SettingsChange[]; next?: number };
/** `request` holds only what the person changed. `values` are the settings that would result. */
type Proposal = { request: SettingsRequest; values: SettingsValues };

/** Drafts are null until the person edits them, so that an old value never returns after someone else's change. */
export class ProductSettings extends ProductPage<Client, Shown, Proposal> {
	private nameDraft = $state.raw<string | null>(null);
	private conditionDraft = $state.raw<Partial<ConditionInput> | null>(null);
	private publicationDraft = $state.raw<boolean | null>(null);

	protected readonly subject = '商品の設定';
	protected connect = productsClient;

	protected clearDraft() {
		this.nameDraft = null;
		this.conditionDraft = null;
		this.publicationDraft = null;
	}

	/** Input that equals the current value is not a wish to keep it that way. */
	protected settleDraft() {
		const settings = this.shown?.settings;
		if (!settings) return;
		if (this.nameDraft === settings.name) this.nameDraft = null;
		if (!this.stray && this.publicationDraft === settings.published) this.publicationDraft = null;
		const current = conditionText(settings.conditions);
		const edited = Object.entries(this.conditionDraft ?? {}).filter(
			([name, value]) => value !== current[name as keyof ConditionInput]
		);
		this.conditionDraft = edited.length ? Object.fromEntries(edited) : null;
	}

	/** Forgets the input and any choice, also one that cannot be undone by another choice. */
	discard() {
		if (this.busy) return;
		this.clearDraft();
		this.notice = '';
	}

	protected describe() {
		return '';
	}

	protected async snapshot(api: Client, facility: Facility, product: Product) {
		const [settings, { changes, next }] = await this.consistent(
			() => api.settings(facility.id, product.id),
			() => api.changes(facility.id, product.id)
		);
		return { product: { ...product, name: settings.name }, settings, changes, next };
	}

	get name() {
		return this.nameDraft ?? this.shown?.settings.name ?? '';
	}
	set name(value: string) {
		this.nameDraft = value;
		this.settleDraft();
	}

	get conditions(): ConditionInput {
		return { ...conditionText(this.shown?.settings.conditions), ...this.conditionDraft };
	}
	editConditions(part: Partial<ConditionInput>) {
		this.conditionDraft = { ...this.conditionDraft, ...part };
		this.settleDraft();
	}

	/** Undefined while an older publication mark without conditions leaves the choice open. */
	get published(): boolean | undefined {
		return this.publicationDraft ?? (this.stray ? undefined : this.shown?.settings.published);
	}
	set published(value: boolean | undefined) {
		this.publicationDraft = value ?? null;
		this.settleDraft();
	}

	/** Marked as published, but customers do not see it because the conditions are missing. */
	get stray() {
		const settings = this.shown?.settings;
		return !!settings && settings.published && !settings.conditions;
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
		const { shown } = this;
		if (this.busy || this.uncertain || !this.canChange || !shown) return false;
		const result = this.compare(shown.settings);
		this.notice = typeof result === 'string' ? result : '';
		this.proposal = typeof result === 'string' ? null : result;
		return this.proposal !== null;
	}

	/** The change, or a sentence that says what to correct. */
	private compare(settings: Settings): Proposal | string {
		const request: SettingsRequest = { expectedRevision: settings.revision };
		if (this.nameDraft !== null && this.nameDraft !== settings.name) {
			const name = parseName(this.nameDraft);
			if (name === null)
				return '商品名は200文字以内で入力してください。改行や、見えない文字だけの名前は使えません。';
			if (name !== settings.name) request.name = name;
		}
		if (this.conditionDraft) {
			const conditions = parseConditions(settings.kind, this.conditions);
			if (typeof conditions === 'string') return conditions;
			if (!sameConditions(conditions, settings.conditions)) request.conditions = conditions;
		}
		const chosen = this.publicationDraft;
		if (chosen !== null && (this.stray || chosen !== settings.published))
			request.published = chosen;
		if (this.stray && request.conditions && chosen === null)
			return '利用条件を設定すると表示できる状態になります。公開するかどうかを選んでください。';
		if (request.published && !request.conditions && !settings.conditions)
			return '公開するには、利用条件を入力してください。';
		if (request.published) request.expectedSale = settings.sale;
		const values = {
			name: request.name ?? settings.name,
			published: request.published ?? settings.published,
			conditions: request.conditions ?? settings.conditions
		};
		const unchanged =
			values.name === settings.name &&
			values.published === settings.published &&
			sameConditions(values.conditions, settings.conditions);
		return unchanged
			? '現在の設定と同じです。変更する項目を入力してください。'
			: { request, values };
	}

	change() {
		const { proposal } = this;
		return this.submit(async (api, facility, shown) => {
			const settings = await api.change(facility.id, shown.product.id, proposal!.request);
			return {
				shown: { ...shown, product: { ...shown.product, name: settings.name }, settings },
				done:
					settings.revision === shown.settings.revision
						? '現在の設定と同じだったため、変更はありませんでした。'
						: '商品の設定を変更しました。'
			};
		});
	}
}
