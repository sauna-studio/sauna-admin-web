import { expect, test, type Page } from '@playwright/test';

// Synthetic replies only. The API's own checks are covered in sauna-api.
const id = (n: number) => `aaaaaaaa-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`;
const [north, south] = [1, 2].map(id);
const api = '/refunds/api/staff/facilities';
const start = new Date('2031-01-03T00:30:00Z');
const at = (minute: number) => `2031-01-02T00:${String(minute).padStart(2, '0')}:00.123456Z`;
type Refund = Record<string, unknown> & { reservationID: string; acceptedAt: string };

const known: Record<string, string[]> = {
	failed: ['failed'],
	dispute: ['dispute'],
	needs_review: ['conflict'],
	delayed: ['delayed']
};
const refund = (n: number, change: Record<string, unknown> = {}): Refund => ({
	reservationID: id(n),
	acceptedAt: at(n),
	acceptedBy: 'customer',
	firstUseAt: '2031-01-05T00:00:00.000000Z',
	paidAt: '2031-01-01T03:04:05.000000Z',
	currency: 'JPY',
	totalMinor: '12000',
	refundMinor: '12000',
	refundStatus: 'pending',
	problems: known[change.attention as string] ?? [],
	revision: 0,
	seats: 'held',
	...change
});

async function open(page: Page, refunds: Refund[], change: { two?: boolean; role?: string } = {}) {
	const state = {
		session: {
			userID: id(9),
			expiresAtUnixSeconds: start.getTime() / 1000 + 3600,
			csrfToken: 'c'.repeat(43)
		} as object | null,
		refunds,
		failures: [] as number[],
		/** Sent again at the start of the next page. */
		repeated: [] as Refund[]
	};
	const reads: string[] = [];
	const writes: Record<string, unknown>[] = [];
	const replies: (number | 'lost' | 'saved but lost')[] = [];
	await page.clock.install({ time: start });
	await page.route('**/auth/api/**', (route) =>
		state.session
			? route.fulfill({ json: state.session })
			: route.fulfill({ status: 401, json: {} })
	);
	await page.route('**' + api + '**', (route) => {
		const request = route.request();
		const url = new URL(request.url());
		const [, facility] = url.pathname.slice(api.length).split('/');
		if (!facility)
			return route.fulfill({
				json: {
					facilities: [
						{ id: north, name: '北の施設', role: change.role ?? 'staff' },
						...(change.two ? [{ id: south, name: '南の施設', role: 'owner' }] : [])
					]
				}
			});
		if (request.method() === 'POST') {
			const release = url.pathname.endsWith('/reservation-cancellations/seat-release');
			expect(release || url.pathname.endsWith('/reservation-cancellations/resolution')).toBe(true);
			expect(request.headers()['x-sauna-csrf'] === 'c'.repeat(43)).toBe(true);
			const body = request.postDataJSON();
			writes.push(body);
			const reply = replies.shift();
			if (typeof reply === 'number') return route.fulfill({ status: reply, json: {} });
			if (reply === 'lost') return route.abort();
			const item = state.refunds.find((other) => other.reservationID === body.reservationID)!;
			if (item.revision !== body.expectedRevision) return route.fulfill({ status: 409, json: {} });
			if (release) {
				item.seats = 'releasing';
				return reply ? route.abort() : route.fulfill({ json: { decidedAt: at(51) } });
			}
			item.revision = body.expectedRevision + 1;
			item.resolution =
				body.outcome === 'reopened'
					? undefined
					: {
							outcome: body.outcome,
							covered: true,
							recordedAt: at(50),
							recordedBy: id(9),
							recordedByName: '田中'
						};
			return reply
				? route.abort()
				: route.fulfill({ json: { revision: item.revision, recordedAt: at(50) } });
		}
		reads.push(url.search);
		const failure = state.failures.shift();
		if (failure) return route.fulfill({ status: failure, json: {} });
		const found = (facility === north ? state.refunds : [])
			.filter((item) => {
				const resolution = item.resolution as { covered: boolean } | undefined;
				return (
					url.searchParams.get('attention') === 'false' || (item.attention && !resolution?.covered)
				);
			})
			.sort((a, b) => (a.acceptedAt < b.acceptedAt ? 1 : -1));
		const from =
			found.findIndex((item) => item.reservationID === url.searchParams.get('after')) + 1;
		const cancellations = found.slice(from, from + 20);
		const last = cancellations.at(-1);
		return route.fulfill({
			json: {
				cancellations: from ? [...state.repeated, ...cancellations] : cancellations,
				...(found.length > from + 20
					? { next: { after: last!.reservationID, afterAcceptedAt: last!.acceptedAt } }
					: {})
			}
		});
	});
	await page.goto('/refunds');
	const list = page.getByRole('region', { name: '取消の一覧' });
	const button = (name: string) => page.getByRole('button', { name, exact: true });
	return { state, reads, writes, replies, list, items: list.locator('ul > li'), button };
}

test('staff first see the refunds that need somebody, with the reason', async ({ page }) => {
	const { items, list, button } = await open(page, [
		refund(1, { refundStatus: 'failed', attention: 'failed' }),
		refund(2, { attention: 'dispute', acceptedBy: 'facility' }),
		refund(3, { attention: 'needs_review' }),
		refund(4, { attention: 'delayed' }),
		refund(5, { refundStatus: 'succeeded', refundedAt: at(6), attention: 'dispute' }),
		refund(7),
		refund(8, { refundStatus: 'succeeded', refundedAt: at(9) }),
		refund(10, { refundMinor: '0', refundStatus: 'not_required' })
	]);
	await expect(items).toHaveCount(5);
	await expect(button('確認が必要')).toHaveAttribute('aria-pressed', 'true');
	for (const [index, badge, status] of [
		[0, '支払いの申し立て', '返金を記録した後に、確認が必要になりました'],
		[1, '返金の遅れ', '返金は未確認'],
		[2, '記録の確認', '返金は未確認'],
		[3, '支払いの申し立て', '返金は未確認'],
		[4, '返金の失敗', '返金できていません']
	] as const) {
		await expect(items.nth(index).getByText(badge, { exact: true }).first()).toBeVisible();
		await expect(items.nth(index).getByText(status, { exact: true })).toBeVisible();
		// Somebody may already have refunded by hand, whatever the reason is.
		await expect(items.nth(index)).toContainText('二重の返金を防ぐため');
	}
	await expect(items.nth(3)).toContainText('2031-01-02 09:02 取消（施設都合）');
	await expect(items.nth(3)).toContainText('12,000円');
	await expect(items.nth(3)).toContainText('2031-01-01 12:04');
	await expect(list.getByText('返金済み', { exact: true })).toHaveCount(0);

	await button('すべて').click();
	await expect(items).toHaveCount(8);
	await expect(page.locator('#list-title')).toBeFocused();
	await expect(items.nth(0)).toContainText('返金なし');
	await expect(items.nth(1).getByText('返金済み', { exact: true })).toBeVisible();
	await expect(items.nth(1)).toContainText('2031-01-02 09:09');
	await expect(items.nth(2).getByText('返金手続き中', { exact: true })).toBeVisible();
	await expect(items.nth(2)).not.toContainText('Stripe');
});

test('further pages continue after the last one without repeating a cancellation', async ({
	page
}) => {
	const { state, reads, items, button } = await open(
		page,
		Array.from({ length: 23 }, (_, index) => refund(index + 1))
	);
	await expect(page.getByText('確認が必要な取消はありません。')).toBeVisible();
	await button('すべて').click();
	await expect(items).toHaveCount(20);
	state.refunds = [...state.refunds, refund(30)];
	state.repeated = [refund(4)];
	await button('続きを表示').click();
	await expect(items).toHaveCount(23);
	expect(reads.at(-1)).toBe(
		`?attention=false&limit=20&after=${id(4)}&afterAcceptedAt=${encodeURIComponent(at(4))}`
	);
	await expect(button('続きを表示')).toHaveCount(0);
	await button('一覧を更新').click();
	await expect(items.first()).toContainText(id(30));
});

test('a failed read keeps the filter, and lost access removes the list', async ({ page }) => {
	const { state, items, button } = await open(page, [refund(1, { attention: 'delayed' })], {
		two: true
	});
	const facility = page.getByRole('combobox', { name: '施設' });
	await facility.selectOption(south);
	await expect(page.getByText('確認が必要な取消はありません。')).toBeVisible();
	await facility.selectOption(north);
	await expect(items).toHaveCount(1);

	state.failures = [503];
	await button('すべて').click();
	await expect(page.getByRole('status')).toContainText('情報を取得できませんでした');
	await expect(button('確認が必要')).toHaveAttribute('aria-pressed', 'true');
	await expect(items).toHaveCount(1);

	state.failures = [404];
	await button('一覧を更新').click();
	await expect(page.getByRole('status')).toContainText('操作する権限がありません');
	await expect(items).toHaveCount(0);

	await facility.selectOption(north);
	await expect(items).toHaveCount(1);
	state.session = null;
	await button('一覧を更新').click();
	await expect(page.getByRole('link', { name: 'Passkeyでログイン' })).toBeVisible();
	await expect(items).toHaveCount(0);
});

test('a manager records what they did, and it can be taken back', async ({ page }) => {
	const { state, writes, items, button } = await open(
		page,
		[
			refund(1, { refundStatus: 'failed', attention: 'failed', problems: ['dispute', 'failed'] }),
			refund(2, { attention: 'delayed' })
		],
		{ role: 'manager' }
	);
	await expect(items).toHaveCount(2);
	await expect(items.nth(0)).toContainText('必ず先にこの画面に記録し');
	await expect(items.nth(0).getByRole('button', { name: /対応を記録/ })).toBeVisible();
	await expect(items.nth(1)).toContainText('支払いの申し立て、返金の失敗');

	await items
		.nth(1)
		.getByRole('button', { name: /の取消の対応を記録する/ })
		.click();
	const choice = page.getByRole('combobox', { name: '対応の内容' });
	await expect(choice).toBeFocused();
	await expect(choice.getByRole('option', { name: '対応済みの記録を取り消す' })).toHaveCount(0);
	await button('記録せずに閉じる').click();
	await expect(items.nth(1).getByRole('button')).toBeFocused();
	expect(writes).toHaveLength(0);

	await items.nth(1).getByRole('button').click();
	await choice.selectOption('refunded_in_stripe');
	await button('記録する').click();
	await expect(page.getByRole('status')).toContainText('対応を記録しました。');
	expect(writes).toEqual([
		{
			reservationID: id(1),
			expectedRevision: 0,
			problems: ['dispute', 'failed'],
			outcome: 'refunded_in_stripe'
		}
	]);
	await expect(items).toHaveCount(1);
	await button('すべて').click();
	await expect(items.nth(1)).toContainText('対応済み（Stripe で返金した');
	await expect(items.nth(1)).toContainText('田中');
	await expect(items.nth(1)).not.toContainText('二重の返金を防ぐため');

	// Something new was found, so the earlier record no longer covers everything.
	const [first] = state.refunds;
	first.resolution = { ...(first.resolution as object), covered: false };
	await button('確認が必要').click();
	await expect(items.nth(1)).toContainText('別の問題が見つかりました');
	await expect(items.nth(1)).toContainText('二重の返金を防ぐため');
	await items
		.nth(1)
		.getByRole('button', { name: /記録し直す/ })
		.click();
	await choice.selectOption('reopened');
	await button('記録する').click();
	await expect(page.getByRole('status')).toContainText('対応済みの記録を取り消しました。');
	expect(writes.at(-1)).toMatchObject({ expectedRevision: 1, outcome: 'reopened' });
});

test('staff can read the records but not write them', async ({ page }) => {
	const { items } = await open(page, [refund(1, { refundStatus: 'failed', attention: 'failed' })]);
	await expect(items).toHaveCount(1);
	await expect(items.first()).toContainText('オーナーか管理者がこの画面に記録');
	await expect(items.first().getByRole('button')).toHaveCount(0);
});

test('a record by somebody else wins, and a lost reply claims nothing', async ({ page }) => {
	const { state, writes, replies, items, button } = await open(
		page,
		[refund(1, { refundStatus: 'failed', attention: 'failed' })],
		{ role: 'owner' }
	);
	const status = page.getByRole('status');
	const choice = page.getByRole('combobox', { name: '対応の内容' });
	const start = () =>
		items
			.first()
			.getByRole('button', { name: /対応を記録/ })
			.click();
	await start();
	await choice.selectOption('not_needed');
	replies.push('saved but lost');
	await button('記録する').click();
	await expect(status).toContainText('記録できたか確認できていません');
	await expect(status).not.toContainText('記録しました');
	// The same revision cannot be recorded twice, so repeating it only shows what happened.
	await button('記録する').click();
	await expect(status).toContainText('今回の内容は記録していません。すでに対応が記録されているか');
	expect(writes).toHaveLength(2);
	expect(state.refunds[0].revision).toBe(1);
	await expect(items).toHaveCount(0);

	state.refunds = [refund(2, { refundStatus: 'failed', attention: 'failed' })];
	await button('一覧を更新').click();
	await start();
	await choice.selectOption('refunded_otherwise');
	state.failures = [503];
	await button('記録する').click();
	await expect(status).toContainText(/対応を記録しました。.*表示を更新できなかったため/);
	await button('一覧を更新').click();
	await expect(items).toHaveCount(0);
});

test('a manager who also paid by hand reports it after the automatic refund', async ({ page }) => {
	const { state, writes, items, button } = await open(
		page,
		[refund(1, { refundStatus: 'succeeded', refundedAt: at(9) }), refund(2)],
		{ role: 'manager' }
	);
	await button('すべて').click();
	await expect(items).toHaveCount(2);
	// Its automatic refund is still on the way.
	await expect(items.nth(0).getByRole('button')).toHaveCount(0);
	await items
		.nth(1)
		.getByRole('button', { name: /対応を記録/ })
		.click();
	const choice = page.getByRole('combobox', { name: '対応の内容' });
	await expect(choice.getByRole('option')).toHaveText([
		'内容を選んでください',
		'別の方法で返金する、または返金した'
	]);
	await choice.selectOption('refunded_otherwise');
	await button('記録する').click();
	await expect(page.getByRole('status')).toContainText('対応を記録しました。');
	expect(writes.at(-1)).toMatchObject({ problems: [], outcome: 'refunded_otherwise' });

	Object.assign(
		state.refunds.find(({ reservationID }) => reservationID === id(1))!,
		{
			attention: 'needs_review',
			problems: ['duplicate'],
			resolution: {
				outcome: 'refunded_otherwise',
				covered: false,
				recordedAt: at(50),
				recordedBy: id(9)
			}
		}
	);
	await button('確認が必要').click();
	await expect(items).toHaveCount(1);
	await expect(items.first()).toContainText('二重に返金している可能性があります');
	await expect(items.first().getByText('返金済み', { exact: true })).toHaveCount(0);
});

test('seats are given up in a second step that cannot be undone', async ({ page }) => {
	const { state, writes, items, button } = await open(
		page,
		[refund(1, { refundStatus: 'failed', attention: 'failed' }), refund(2)],
		{ role: 'owner' }
	);
	const status = page.getByRole('status');
	const release = items.nth(1).getByRole('button', { name: /の予約枠を空ける/ });
	await button('すべて').click();
	await expect(items.nth(1)).toContainText('残っています');
	await expect(page.getByRole('button', { name: /の予約枠を空ける/ })).toHaveCount(0);

	await items
		.nth(1)
		.getByRole('button', { name: /対応を記録/ })
		.click();
	await page.getByRole('combobox', { name: '対応の内容' }).selectOption('refunded_in_stripe');
	await button('記録する').click();
	await expect(status).toContainText('予約枠はまだ残っています');

	await release.click();
	const question = page.getByRole('group', { name: 'この取消の予約枠を空けますか？' });
	await expect(question).toContainText('元に戻せません');
	await expect(question).toContainText('自動の返金は始まりません');
	await expect(page.locator('#release-question')).toBeFocused();
	await button('空けずに閉じる').click();
	await expect(release).toBeFocused();
	expect(writes).toHaveLength(1);

	await release.click();
	await button('予約枠を空ける').click();
	await expect(status).toContainText('数秒後に空きます');
	expect(writes.at(-1)).toEqual({ reservationID: id(1), expectedRevision: 1 });
	await expect(items.nth(1)).toContainText('空ける処理をしています');
	await expect(release).toHaveCount(0);

	state.refunds.find(({ reservationID }) => reservationID === id(1))!.seats = 'released';
	await button('一覧を更新').click();
	await expect(items.nth(1)).toContainText('空いています');
	await items
		.nth(1)
		.getByRole('button', { name: /記録し直す/ })
		.click();
	await expect(items.nth(1)).toContainText('記録を取り消しても自動の返金は始まりません');

	Object.assign(
		state.refunds.find(({ reservationID }) => reservationID === id(1))!,
		{
			refundStatus: 'pending',
			attention: 'delayed',
			problems: ['delayed'],
			resolution: undefined
		}
	);
	await button('一覧を更新').click();
	await expect(items.nth(1)).toContainText('待たずに Stripe の履歴を確認し');
	await expect(items.nth(1)).not.toContainText('自動で完了する場合');
});

test('a refused or lost decision about seats claims nothing', async ({ page }) => {
	const resolution = {
		outcome: 'not_needed',
		covered: true,
		recordedAt: at(50),
		recordedBy: id(9)
	};
	const { replies, items, button } = await open(
		page,
		[refund(1, { refundStatus: 'failed', attention: 'failed', revision: 1, resolution })],
		{ role: 'manager' }
	);
	await button('すべて').click();
	const status = page.getByRole('status');
	const release = items.first().getByRole('button', { name: /の予約枠を空ける/ });
	for (const [reply, text] of [
		[409, '今回の操作では予約枠を空けていません'],
		['lost', '予約枠を空けられたか確認できていません']
	] as const) {
		replies.push(reply);
		await release.click();
		await button('予約枠を空ける').click();
		await expect(status).toContainText(text);
		await expect(status).not.toContainText('数秒後に空きます');
	}
});
