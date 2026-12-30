import type { Refund, Resolution } from './schemas.js';

type State = Pick<Refund, 'refundStatus' | 'attention'>;

export const outcomeLabels: Record<Resolution['outcome'], string> = {
	refunded_in_stripe: 'Stripe で返金した、または返金済みと確認した',
	refunded_otherwise: '別の方法で返金する、または返金した',
	not_needed: '返金は不要だった',
	reopened: '対応済みの記録を取り消す'
};
export const problemLabels: Record<Refund['problems'][number], string> = {
	conflict: '記録の食い違い',
	delayed: '返金の遅れ',
	dispute: '支払いの申し立て',
	duplicate: '別の方法と自動の両方で返金',
	failed: '返金の失敗',
	other_payment: '別の入金',
	other_refund: '別の返金'
};

/** A refund that needs attention is never called finished, even if a success was recorded before. */
export function refundLabel({
	refundStatus,
	attention,
	resolution
}: State & Pick<Refund, 'resolution'>) {
	// What a person stated, not what the payment service confirmed.
	if (resolution?.covered && (attention || refundStatus === 'pending'))
		return `対応済み（${outcomeLabels[resolution.outcome]}）`;
	switch (refundStatus) {
		case 'not_required':
			return '返金なし';
		case 'pending':
			return attention ? '返金は未確認' : '返金手続き中';
		case 'succeeded':
			return attention ? '返金を記録した後に、確認が必要になりました' : '返金済み';
		case 'failed':
			return '返金できていません';
	}
}

/** For every problem, because the page cannot tell whether a colleague already refunded by hand. */
export const steps = [
	'決済の担当者が、Stripe の管理画面で支払いを探します。支払い日時と支払額が手がかりです。同じ額の別の支払いと取り違えないよう、利用者にも確かめてください。',
	'二重の返金を防ぐため、その支払いの返金と申し立ての履歴を先に確認します。手続き中の返金も含みます。',
	'返金が必要なら Stripe で返金し、その後にオーナーか管理者がこの画面に記録します。',
	'Stripe で返金できないと確かめたときだけ、別の方法で返金します。必ず先にこの画面に記録し、記録できたことを確かめてから返金してください。記録する前は、自動の返金が動くことがあります。'
];

export const seatLabels: Record<Refund['seats'], string> = {
	held: '残っています（ほかの人は予約できません）',
	releasing: '空ける処理をしています',
	released: '空いています'
};

// Seats of a settled refund become free by themselves within seconds.
const patience = 15 * 60_000;

/** Whether a person may give up the seats, and has a reason to. */
export function canReleaseSeats(item: Refund, now: number) {
	const settled =
		!item.problems.length &&
		(item.refundStatus === 'succeeded' || item.refundStatus === 'not_required') &&
		now - Date.parse(item.refundedAt ?? item.acceptedAt) > patience;
	return item.seats === 'held' && (!!item.resolution?.covered || settled);
}

/** The API refuses anything else. */
export function outcomesFor({ refundStatus, problems, resolution }: Refund) {
	const found: Resolution['outcome'][] = problems.length
		? ['refunded_in_stripe', 'refunded_otherwise', 'not_needed']
		: refundStatus === 'succeeded'
			? ['refunded_otherwise']
			: [];
	return resolution ? [...found, 'reopened' as const] : found;
}

const paidTwice =
	'別の方法で返金したという記録がありますが、自動の返金も成功しています。利用者に二重に返金している可能性があります。';

export function attentionText(item: State & Pick<Refund, 'problems' | 'seats'>) {
	const found = headline(item);
	if (found && item.attention === 'delayed' && item.seats !== 'held')
		return {
			...found,
			text: '返金の完了を確認できていません。予約枠を空けたため、自動の返金は新しく始まりません。待たずに Stripe の履歴を確認し、返金されていなければ手作業で返金してください。'
		};
	if (!found || !item.problems.includes('duplicate')) return found;
	return item.attention === 'needs_review'
		? { label: '二重の返金の可能性', text: paidTwice }
		: { ...found, text: found.text + paidTwice };
}

function headline({ refundStatus, attention }: State) {
	switch (attention) {
		case undefined:
			return null;
		case 'failed':
			return {
				label: '返金の失敗',
				text:
					(refundStatus === 'succeeded'
						? '返金済みと記録した後に、失敗に変わりました。'
						: '返金が失敗しました。') +
					'自動ではやり直しません。利用者には返金されていない可能性があります。'
			};
		case 'dispute':
			return {
				label: '支払いの申し立て',
				text: '利用者からカード会社などへの申し立て（紛争）が記録されています。回答に期限がある場合があります。'
			};
		case 'needs_review':
			return {
				label: '記録の確認',
				text: '別の返金や入金、または記録の食い違いがあります。返金は自動では進みません。'
			};
		case 'delayed':
			return {
				label: '返金の遅れ',
				text: '受付から24時間たっても、返金の完了を確認できていません。まだ送信されていない場合、送信が届かなかった場合、この後に自動で完了する場合があります。'
			};
	}
}
