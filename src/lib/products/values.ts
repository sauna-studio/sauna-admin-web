import type { ProductKind } from '#lib/staff/schemas.js';
import type { Conditions, SettingsValues } from './schemas.js';

export type ConditionInput = Record<keyof Conditions, string>;
export const conditionLabels: Record<keyof Conditions, string> = {
	capacity: '定員（人）',
	minimumDurationMinutes: '最短の利用時間（分）',
	maximumDurationMinutes: '最長の利用時間（分）',
	minimumNights: '最短の泊数',
	maximumNights: '最長の泊数'
};
export function conditionText(conditions?: Conditions): ConditionInput {
	const text = (name: keyof Conditions) => (conditions ? String(conditions[name]) : '');
	return {
		capacity: text('capacity'),
		minimumDurationMinutes: text('minimumDurationMinutes'),
		maximumDurationMinutes: text('maximumDurationMinutes'),
		minimumNights: text('minimumNights'),
		maximumNights: text('maximumNights')
	};
}
/** Only overnight tents have nights. */
export const conditionFields = (kind: ProductKind) =>
	(Object.keys(conditionLabels) as (keyof Conditions)[]).filter(
		(name) => kind === 'overnight_tent' || !name.endsWith('Nights')
	);

/** The API decides. This check only explains the common mistakes before a request. */
export function parseName(input: string): string | null {
	const name = input.trim().normalize('NFC');
	const visible = /[^\p{White_Space}\p{Default_Ignorable_Code_Point}\p{Cf}\u2800]/u.test(name);
	const forbidden = /[\p{Cc}\p{Zl}\p{Zp}\p{Bidi_Control}]/u.test(name);
	return visible && !forbidden && Array.from(name).length <= 200 ? name : null;
}

/** The conditions, or a sentence that says what to correct. */
export function parseConditions(kind: ProductKind, input: ConditionInput): Conditions | string {
	const read = (name: keyof Conditions) => {
		const text = input[name].normalize('NFKC').trim();
		return /^\d{1,10}$/.test(text) && Number(text) <= 2_147_483_647 ? Number(text) : 0;
	};
	const fields = conditionFields(kind);
	if (fields.some((name) => read(name) < 1))
		return '利用条件は、すべての項目を1以上の整数で入力してください。';
	const overnight = kind === 'overnight_tent';
	const conditions = {
		capacity: read('capacity'),
		minimumDurationMinutes: read('minimumDurationMinutes'),
		maximumDurationMinutes: read('maximumDurationMinutes'),
		minimumNights: overnight ? read('minimumNights') : 0,
		maximumNights: overnight ? read('maximumNights') : 0
	};
	if (
		conditions.minimumDurationMinutes > conditions.maximumDurationMinutes ||
		conditions.minimumNights > conditions.maximumNights
	)
		return '最短の値は、最長の値以下にしてください。';
	return conditions;
}

export const sameConditions = (left?: Conditions, right?: Conditions) =>
	(Object.keys(conditionLabels) as (keyof Conditions)[]).every(
		(name) => left?.[name] === right?.[name]
	);

export function displayConditions(conditions?: Conditions) {
	if (!conditions) return '未設定';
	const {
		capacity,
		minimumDurationMinutes: shortest,
		maximumDurationMinutes: longest,
		minimumNights,
		maximumNights
	} = conditions;
	const nights = maximumNights ? `、${minimumNights}〜${maximumNights}泊` : '';
	return `定員${capacity}人、${shortest}〜${longest}分${nights}`;
}

/** Customers need both the mark and the conditions. */
export function displayPublication({ published, conditions }: SettingsValues) {
	if (!published) return '非公開';
	return conditions ? '公開' : '公開の指定あり（利用条件が未設定のため表示されません）';
}

const looksEqual = (left: string, right: string) => {
	const plain = (name: string) =>
		name
			.normalize('NFC')
			.replace(/\p{Default_Ignorable_Code_Point}/gu, '')
			.replace(/\s+/g, ' ')
			.trim();
	return plain(left) === plain(right);
};

/** One line for each item that differs. */
export function differences(previous: SettingsValues, current: SettingsValues) {
	const lines: { item: string; before: string; after: string }[] = [];
	if (previous.name !== current.name)
		lines.push({
			item: looksEqual(previous.name, current.name)
				? '商品名（空白や文字の表し方だけの違い）'
				: '商品名',
			before: previous.name,
			after: current.name
		});
	if (!sameConditions(previous.conditions, current.conditions))
		lines.push({
			item: '利用条件',
			before: displayConditions(previous.conditions),
			after: displayConditions(current.conditions)
		});
	const [before, after] = [previous, current].map(displayPublication);
	if (before !== after) lines.push({ item: '公開状態', before, after });
	return lines;
}
