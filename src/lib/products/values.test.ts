import { describe, expect, it } from 'vitest';
import {
	conditionFields,
	differences,
	displayConditions,
	displayPublication,
	parseConditions,
	parseName
} from './values.js';

const input = {
	capacity: '６',
	minimumDurationMinutes: ' 60 ',
	maximumDurationMinutes: '240',
	minimumNights: '1',
	maximumNights: '3'
};
const conditions = {
	capacity: 6,
	minimumDurationMinutes: 60,
	maximumDurationMinutes: 240,
	minimumNights: 0,
	maximumNights: 0
};

describe('product settings', () => {
	it('trims and composes names and refuses unreadable ones', () => {
		expect(parseName(' 川辺のサウナ\n')).toBe('川辺のサウナ');
		expect(parseName('e\u0301')).toBe('\u00e9');
		expect(parseName('👨‍👩‍👧')).toBe('👨‍👩‍👧');
		expect(parseName('🌊'.repeat(200))).toHaveLength(400);
		for (const name of [
			'',
			'　',
			'a\nb',
			'a\u2028b',
			'\u202eabc',
			'\u200b',
			'\u2800',
			'🌊'.repeat(201)
		])
			expect(parseName(name), JSON.stringify(name)).toBeNull();
	});
	it('sends nights only for overnight tents', () => {
		expect(parseConditions('shared_sauna', input)).toEqual(conditions);
		expect(parseConditions('overnight_tent', input)).toEqual({
			...conditions,
			minimumNights: 1,
			maximumNights: 3
		});
		expect(conditionFields('day_tent')).toHaveLength(3);
		expect(conditionFields('overnight_tent')).toHaveLength(5);
		for (const capacity of ['', '0', '-1', '1.5', '2147483648', '6人'])
			expect(parseConditions('shared_sauna', { ...input, capacity }), capacity).toContain('1以上');
		expect(parseConditions('shared_sauna', { ...input, minimumDurationMinutes: '241' })).toContain(
			'最短'
		);
		expect(parseConditions('overnight_tent', { ...input, minimumNights: '4' })).toContain('最短');
	});
	it('says when two names only look the same', () => {
		const values = (name: string) => ({ name, published: false });
		for (const [before, after] of [
			['Cafe\u0301', 'Caf\u00e9'],
			['A ', 'A'],
			['A\u200b', 'A']
		])
			expect(differences(values(before), values(after))[0].item).toContain('表し方だけ');
		expect(differences(values('A'), values('B'))[0].item).toBe('商品名');
	});
	it('shows only what differs, and never calls a hidden product published', () => {
		const hidden = { name: 'A', published: true };
		expect(displayPublication(hidden)).toContain('表示されません');
		expect(differences(hidden, hidden)).toEqual([]);
		expect(differences(hidden, { name: 'B', published: true, conditions })).toEqual([
			{ item: '商品名', before: 'A', after: 'B' },
			{ item: '利用条件', before: '未設定', after: '定員6人、60〜240分' },
			{ item: '公開状態', before: displayPublication(hidden), after: '公開' }
		]);
		expect(displayConditions({ ...conditions, minimumNights: 1, maximumNights: 3 })).toContain(
			'1〜3泊'
		);
	});
});
