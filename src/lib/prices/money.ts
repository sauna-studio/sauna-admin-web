import { maximumMinor } from './schemas.js';

/** Yen have no smaller unit. Other currencies show their stored minor unit. */
export function amount(minor: string, currency: string) {
	const digits = BigInt(minor).toLocaleString('ja-JP');
	return currency === 'JPY' ? `${digits}円` : `${digits} ${currency}（最小単位）`;
}

/** Whole numbers only. Full-width digits and separators are common in Japanese input. */
export function parseAmount(input: string): string | null {
	const text = input.normalize('NFKC').trim().replace(/円$/, '').trim();
	if (!/^(?:\d{1,10}|\d{1,3}(?:,\d{3}){1,3})$/.test(text)) return null;
	const value = BigInt(text.replaceAll(',', ''));
	return value <= maximumMinor ? value.toString() : null;
}
