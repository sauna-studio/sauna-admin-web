import { expect, test, type Page } from '@playwright/test';

// Synthetic replies only. The API's own checks are covered in sauna-api.
const id = (n: number) => `aaaaaaaa-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`;
const [north, south] = [1, 2].map(id);
const api = '/refunds/api/staff/facilities';
const start = new Date('2031-01-03T00:30:00Z');
const at = (minute: number) => `2031-01-02T00:${String(minute).padStart(2, '0')}:00.123456Z`;
type Refund = Record<string, string>;

const refund = (n: number, change: Refund = {}): Refund => ({
	reservationID: id(n),
	acceptedAt: at(n),
	acceptedBy: 'customer',
	firstUseAt: '2031-01-05T00:00:00.000000Z',
	paidAt: '2031-01-01T03:04:05.000000Z',
	currency: 'JPY',
	totalMinor: '12000',
	refundMinor: '12000',
	refundStatus: 'pending',
	...change
});

async function open(page: Page, refunds: Refund[], change: { two?: boolean } = {}) {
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
	await page.clock.install({ time: start });
	await page.route('**/auth/api/**', (route) =>
		state.session
			? route.fulfill({ json: state.session })
			: route.fulfill({ status: 401, json: {} })
	);
	await page.route('**' + api + '**', (route) => {
		const request = route.request();
		expect(request.method()).toBe('GET');
		const url = new URL(request.url());
		const [, facility] = url.pathname.slice(api.length).split('/');
		if (!facility)
			return route.fulfill({
				json: {
					facilities: [
						{ id: north, name: '北の施設', role: 'staff' },
						...(change.two ? [{ id: south, name: '南の施設', role: 'owner' }] : [])
					]
				}
			});
		reads.push(url.search);
		const failure = state.failures.shift();
		if (failure) return route.fulfill({ status: failure, json: {} });
		const found = (facility === north ? state.refunds : [])
			.filter((item) => url.searchParams.get('attention') === 'false' || item.attention)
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
	return { state, reads, list, items: list.getByRole('listitem'), button };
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
		await expect(items.nth(index).getByText(badge, { exact: true })).toBeVisible();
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
