import { describe, expect, it } from 'vitest';
import { attentionText, canReleaseSeats, outcomesFor, refundLabel, steps } from './labels.js';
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
	refundStatus: 'pending',
	problems: [] as string[],
	revision: 0,
	seats: 'held'
} as const;
const resolution = {
	outcome: 'refunded_in_stripe',
	covered: true,
	recordedAt: moment,
	recordedBy: pending.reservationID
} as const;
const succeeded = { ...pending, refundStatus: 'succeeded', refundedAt: moment } as const;
const failed = {
	...pending,
	refundStatus: 'failed',
	attention: 'failed',
	problems: ['failed']
} as const;
const none = { ...pending, refundMinor: '0', refundStatus: 'not_required' } as const;

describe('refund states', () => {
	it('accepts what the API can record', () => {
		for (const item of [
			pending,
			succeeded,
			failed,
			none,
			{ ...pending, attention: 'delayed', problems: ['delayed'] },
			{ ...pending, revision: 1, resolution },
			{ ...succeeded, revision: 1, resolution },
			{ ...succeeded, attention: 'needs_review', problems: ['duplicate'] },
			{ ...pending, attention: 'needs_review', problems: ['conflict'] },
			{ ...succeeded, attention: 'failed', problems: ['dispute', 'failed'] },
			{ ...none, attention: 'dispute', problems: ['dispute'] },
			{ ...failed, revision: 1, resolution },
			{ ...failed, revision: 2 },
			{ ...failed, revision: 1, resolution: { ...resolution, covered: false } }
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
			{ ...pending, attention: 'needs_review' },
			{ ...pending, attention: 'delayed' },
			{ ...pending, attention: 'delayed', problems: ['failed'] },
			{ ...pending, attention: 'needs_review', problems: ['conflict', 'delayed'] },
			{ ...pending, problems: ['dispute'] },
			{ ...failed, problems: ['failed', 'failed'] },
			{ ...failed, resolution },
			{ ...failed, revision: 1, resolution: { ...resolution, outcome: 'reopened' } },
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
		expect(attentionText({ ...succeeded, problems: [] })).toBeNull();
		expect(
			attentionText({ ...succeeded, attention: 'failed', problems: ['failed'] })?.text
		).toContain('失敗に変わりました');
		expect(attentionText({ ...failed, problems: ['failed'] })?.text).not.toContain(
			'返金済みと記録'
		);
		expect(steps.join()).toContain('二重の返金');
		const delayed = { ...pending, attention: 'delayed', problems: ['delayed'] } as const;
		expect(attentionText({ ...delayed, problems: ['delayed'] })?.text).toContain(
			'この後に自動で完了する場合'
		);
		for (const seats of ['releasing', 'released'] as const) {
			const text = attentionText({ ...delayed, problems: ['delayed'], seats })?.text;
			expect(text).toContain('自動の返金は新しく始まりません');
			expect(text).not.toContain('自動で完了する場合');
		}
		expect(steps.at(-1)).toContain('必ず先にこの画面に記録し');
		for (const attention of ['needs_review', 'dispute'] as const)
			expect(attentionText({ ...succeeded, attention, problems: ['duplicate'] })?.text).toContain(
				'二重に返金している可能性'
			);
	});

	it('names a covered resolution as handled, and an outdated one as open', () => {
		expect(refundLabel({ ...failed, resolution })).toContain('対応済み');
		// A confirmed refund says more than an earlier statement.
		expect(refundLabel({ ...succeeded, resolution })).toBe('返金済み');
		expect(refundLabel({ ...failed, resolution: { ...resolution, covered: false } })).toBe(
			'返金できていません'
		);
	});

	it('lets a person give up seats only for a handled or an overdue settled refund', () => {
		const now = Date.parse(moment) + 16 * 60_000;
		const open = { ...failed, problems: ['failed'] as const, revision: 1 };
		const item = (change: object) => refundSchema.parse({ ...open, ...change });
		expect(canReleaseSeats(item({}), now)).toBe(false);
		expect(canReleaseSeats(item({ resolution }), now)).toBe(true);
		expect(canReleaseSeats(item({ resolution: { ...resolution, covered: false } }), now)).toBe(
			false
		);
		expect(canReleaseSeats(item({ resolution, seats: 'releasing' }), now)).toBe(false);
		expect(canReleaseSeats(item({ resolution, seats: 'released' }), now)).toBe(false);
		for (const settled of [succeeded, none]) {
			expect(canReleaseSeats(refundSchema.parse(settled), now)).toBe(true);
			// They normally become free by themselves.
			expect(canReleaseSeats(refundSchema.parse(settled), Date.parse(moment) + 60_000)).toBe(false);
		}
		expect(canReleaseSeats(refundSchema.parse(pending), now)).toBe(false);
	});

	it('offers only the outcomes that the API accepts', () => {
		const item = { ...pending, problems: [] };
		const current = { ...resolution };
		expect(outcomesFor(item)).toEqual([]);
		expect(outcomesFor({ ...item, resolution: current })).toEqual(['reopened']);
		expect(outcomesFor({ ...succeeded, problems: [] })).toEqual(['refunded_otherwise']);
		expect(outcomesFor({ ...item, problems: ['delayed'], attention: 'delayed' })).toEqual([
			'refunded_in_stripe',
			'refunded_otherwise',
			'not_needed'
		]);
		// The automatic refund stays blocked, so it must not look as if it were on its way.
		expect(refundLabel({ ...item, resolution: current })).toContain('対応済み');
	});
});
