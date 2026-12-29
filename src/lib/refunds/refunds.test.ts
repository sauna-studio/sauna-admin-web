import { describe, expect, it } from 'vitest';
import { attentionText, caution, refundLabel } from './labels.js';
import { refundSchema } from './schemas.js';

const moment = '2031-01-01T00:00:00.000001Z';
const pending = {
	reservationID: 'aaaaaaaa-0000-4000-8000-000000000001',
	acceptedAt: moment,
	acceptedBy: 'facility',
	firstUseAt: moment,
	paidAt: moment,
	currency: 'JPY',
	totalMinor: '1000',
	refundMinor: '1000',
	refundStatus: 'pending'
} as const;
const succeeded = { ...pending, refundStatus: 'succeeded', refundedAt: moment } as const;
const failed = { ...pending, refundStatus: 'failed', attention: 'failed' } as const;
const none = { ...pending, refundMinor: '0', refundStatus: 'not_required' } as const;

describe('refund states', () => {
	it('accepts what the API can record', () => {
		for (const item of [
			pending,
			succeeded,
			failed,
			none,
			{ ...pending, attention: 'delayed' },
			{ ...pending, attention: 'needs_review' },
			{ ...succeeded, attention: 'failed' },
			{ ...none, attention: 'dispute' }
		])
			expect(refundSchema.safeParse(item).success).toBe(true);
	});

	it('refuses contradictions and details about people or payments', () => {
		for (const item of [
			{ ...pending, refundedAt: moment },
			{ ...succeeded, refundedAt: undefined },
			{ ...failed, attention: undefined },
			{ ...failed, attention: 'dispute' },
			{ ...none, refundMinor: '1000' },
			{ ...pending, refundMinor: '0' },
			{ ...pending, refundMinor: '1001' },
			{ ...succeeded, attention: 'delayed' },
			{ ...none, attention: 'delayed' },
			{ ...pending, attention: 'other' },
			{ ...pending, userID: pending.reservationID },
			{ ...pending, paymentID: 'pi_test' }
		])
			expect(refundSchema.safeParse(item).success).toBe(false);
	});

	it('calls a refund finished only when nobody has to look at it', () => {
		expect(refundLabel(succeeded)).toBe('返金済み');
		for (const attention of ['failed', 'dispute', 'needs_review'] as const) {
			const label = refundLabel({ ...succeeded, attention });
			expect(label).toContain('確認が必要');
			expect(label).not.toBe('返金済み');
		}
		expect(refundLabel(pending)).toBe('返金手続き中');
		expect(refundLabel({ ...pending, attention: 'delayed' })).toBe('返金は未確認');
		expect(attentionText(succeeded)).toBeNull();
		expect(attentionText({ ...succeeded, attention: 'failed' })?.text).toContain(
			'失敗に変わりました'
		);
		expect(attentionText(failed)?.text).not.toContain('返金済みと記録');
		expect(caution).toContain('二重の返金');
	});
});
