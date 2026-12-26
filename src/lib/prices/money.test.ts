import { describe, expect, it } from 'vitest';
import { amount, parseAmount } from './money.js';

describe('prices', () => {
	it('reads whole amounts as people type them', () => {
		for (const [text, value] of [
			['0', '0'],
			['1200', '1200'],
			[' 1,200円 ', '1200'],
			['１，２００', '1200'],
			['0012', '12'],
			['1,000,000,000', '1000000000']
		])
			expect(parseAmount(text)).toBe(value);
		for (const text of [
			'',
			'-1',
			'+1',
			'1.5',
			'1e3',
			'12,00',
			'1,2000',
			'1000000001',
			'千円',
			'1 200'
		])
			expect(parseAmount(text), text).toBeNull();
	});
	it('shows large amounts exactly', () => {
		expect(amount('9223372036854775807', 'JPY')).toBe('9,223,372,036,854,775,807円');
		expect(amount('1250', 'USD')).toBe('1,250 USD（最小単位）');
	});
});
