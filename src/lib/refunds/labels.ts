import type { Refund } from './schemas.js';

type State = Pick<Refund, 'refundStatus' | 'attention'>;

/** A refund that needs attention is never called finished, even if a success was recorded before. */
export function refundLabel({ refundStatus, attention }: State) {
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
export const caution =
	'決済の担当者が、Stripe の管理画面で支払いを確認してください。支払い日時と支払額から探せますが、同じ額の別の支払いと取り違えないよう、利用者にも確かめてください。二重の返金を防ぐため、先に Stripe の返金と申し立ての履歴を確認し、別の方法では返金しないでください。手作業で返金しても、この表示は変わりません。';

export function attentionText({ refundStatus, attention }: State) {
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
				text: '受付から24時間たっても、返金の完了を確認できていません。まだ送信されていない場合と、この後に自動で完了する場合があります。'
			};
	}
}
