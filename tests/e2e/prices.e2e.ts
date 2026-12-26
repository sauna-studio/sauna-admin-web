import { expect, test, type Page } from '@playwright/test';

// Synthetic replies only. The API's own checks are covered in sauna-api.
const id = (n: number) => `aaaaaaaa-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`;
const [north, south, hut, tent] = [1, 2, 3, 4].map(id);
const api = '/prices/api/staff/facilities';
const start = new Date('2031-01-01T00:30:00Z');
type Change = {
	revision: number;
	currency: string;
	previousMinor: string;
	priceMinor: string;
	recordedAt: string;
	followsPrevious: boolean;
};

async function open(page: Page, { role = 'manager' } = {}) {
	const state = {
		session: {
			userID: id(90),
			expiresAtUnixSeconds: start.getTime() / 1000 + 3600,
			csrfToken: 'c'.repeat(43)
		} as object | null,
		facilities: [
			{ id: north, name: '北の施設', role },
			{ id: south, name: '南の施設', role: 'staff' }
		],
		products: [
			{ id: hut, name: '貸切サウナ' },
			{ id: tent, name: 'テント' }
		],
		current: '1200',
		matches: true,
		history: [] as Change[],
		failures: [] as number[]
	};
	const sent: unknown[] = [];
	const replies: (number | 'lost' | 'applied-but-lost')[] = [];
	function record(price: string) {
		const revision = state.history.length + 1;
		state.history.unshift({
			revision,
			currency: 'JPY',
			previousMinor: state.current,
			priceMinor: price,
			recordedAt: '2031-01-01T00:30:00.000000Z',
			followsPrevious: true
		});
		state.current = price;
	}
	await page.clock.install({ time: start });
	await page.route('**/auth/api/**', (route) =>
		state.session
			? route.fulfill({ json: state.session })
			: route.fulfill({ status: 401, json: {} })
	);
	await page.route('**' + api + '**', (route) => {
		const request = route.request();
		const url = new URL(request.url());
		const [, facility, , product, action] = url.pathname.slice(api.length).split('/');
		const price = () => ({
			currency: 'JPY',
			unitPriceMinor: state.current,
			revision: state.history.length,
			...(state.history.length ? { matchesHistory: state.matches } : {})
		});
		if (request.method() === 'PUT') {
			expect(request.headers()['x-sauna-csrf'] === 'c'.repeat(43)).toBe(true);
			const body = request.postDataJSON() as Record<string, unknown>;
			sent.push(body);
			const reply = replies.shift();
			if (reply === 'lost') return route.abort();
			if (typeof reply === 'number') return route.fulfill({ status: reply, json: {} });
			if (
				body.expectedUnitPriceMinor !== state.current ||
				body.expectedRevision !== state.history.length
			)
				return route.fulfill({ status: 409, json: {} });
			record(body.unitPriceMinor as string);
			return reply ? route.abort() : route.fulfill({ json: price() });
		}
		if (!facility) return route.fulfill({ json: { facilities: state.facilities } });
		const failure = state.failures.shift();
		if (failure) return route.fulfill({ status: failure, json: {} });
		if (!product)
			return route.fulfill({
				json: { products: facility === north ? state.products : [{ id: tent, name: '南のテント' }] }
			});
		if (action === 'price') return route.fulfill({ json: price() });
		const before = Number(url.searchParams.get('before') ?? 1e9);
		const older = state.history.filter((change) => change.revision < before);
		const next = older.length > 2 ? { next: older[1].revision } : {};
		return route.fulfill({ json: { changes: older.slice(0, 2), ...next } });
	});
	await page.goto('/prices');
	const button = (name: string) => page.getByRole('button', { name, exact: true });
	const view = {
		state,
		sent,
		replies,
		record,
		button,
		notice: page.getByRole('status'),
		facility: page.getByRole('combobox', { name: '施設', exact: true }),
		product: page.getByRole('combobox', { name: '商品', exact: true }),
		input: page.getByRole('textbox', { name: /新しい単価/ }),
		main: page.getByRole('main'),
		history: page.getByRole('region', { name: '変更の履歴' })
	};
	return {
		...view,
		choose: async () => {
			await view.facility.selectOption(north);
			await view.product.selectOption(hut);
			await expect(view.main).toContainText(/現在の単価\s*[\d,]+円/);
		},
		propose: async (price: string) => {
			await view.input.fill(price);
			await button('内容を確認').click();
		}
	};
}

test('a manager confirms the old and new price before the change', async ({ page }) => {
	const view = await open(page);
	const { choose, propose, button, notice, sent, history } = view;
	await choose();
	await expect(view.product).toBeFocused();
	await expect(history).toContainText('記録を始める前の変更は分かりません');
	await propose('１，５００円');
	await expect(page.getByRole('heading', { name: 'この単価に変更しますか？' })).toBeFocused();
	await expect(button('単価を変更')).toHaveAccessibleDescription(
		/北の施設.*貸切サウナ.*1,200円.*1,500円.*予約、決済の価格は変わりません.*見積もりは作り直し/
	);
	expect(sent).toEqual([]);
	await button('入力に戻る').click();
	await expect(view.input).toBeFocused();
	await button('内容を確認').click();
	await button('単価を変更').click();
	await expect(notice).toHaveText('単価を1,200円から1,500円に変更しました。');
	await expect(notice).toBeFocused();
	expect(sent).toEqual([
		{ unitPriceMinor: '1500', expectedUnitPriceMinor: '1200', expectedRevision: 0 }
	]);
	await expect(history).toContainText('1,200円 → 1,500円');
	await expect(history).toContainText('2031-01-01 09:30（日本時間）');
	await expect(view.input).toHaveValue('');
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
	expect(page.url()).not.toContain(hut);
});

test('invalid, unchanged and free prices are explained before anything is sent', async ({
	page
}) => {
	const { choose, propose, button, notice, main, sent } = await open(page);
	await choose();
	for (const price of ['-1', '12.5', '1000000001', '千円']) {
		await propose(price);
		await expect(notice).toContainText('0以上10億以下の整数');
	}
	await propose('1200');
	await expect(notice).toContainText('現在の単価と同じ');
	await propose('0');
	await expect(main).toContainText('合計が0円の予約は決済を始められないため、確定できません');
	await expect(button('単価を変更')).toHaveAccessibleDescription(/予約を完了できなくなります/);
	expect(sent).toEqual([]);
});

test('a change by someone else is never overwritten', async ({ page }) => {
	const { choose, propose, button, notice, main, sent, record, input } = await open(page);
	await choose();
	await propose('1500');
	record('1300');
	await button('単価を変更').click();
	await expect(notice).toContainText('単価は変更していません');
	await expect(main).toContainText(/現在の単価\s*1,300円/);
	await expect(button('単価を変更')).toHaveCount(0);
	await expect(input).toHaveValue('1500');
	expect(sent).toHaveLength(1);
	await button('内容を確認').click();
	await button('単価を変更').click();
	await expect(notice).toContainText('1,300円から1,500円に変更しました');
	expect(sent[1]).toEqual({
		unitPriceMinor: '1500',
		expectedUnitPriceMinor: '1300',
		expectedRevision: 1
	});
});

for (const [reply, now] of [
	['lost', '1,200円'],
	['applied-but-lost', '1,500円']
] as const)
	test(`a reply that was ${reply} is resolved only by reading again`, async ({ page }) => {
		const view = await open(page);
		const { choose, propose, button, notice, main, sent, replies, product, facility } = view;
		await choose();
		await propose('1500');
		replies.push(reply);
		await button('単価を変更').click();
		await expect(notice).toContainText('変更できたか確認できていません');
		await expect(main).toContainText('変更の結果が未確認です');
		await expect(product).toBeDisabled();
		await expect(facility).toBeDisabled();
		await expect(button('内容を確認')).toHaveCount(0);
		await button('単価を読み直す').click();
		await expect(notice).toContainText(`現在は${now}です`);
		await expect(main).not.toContainText('変更の結果が未確認です');
		await expect(product).toBeEnabled();
		expect(sent).toHaveLength(1);
	});

test('an unresolved change does not lock the page when the product disappears', async ({
	page
}) => {
	const { choose, propose, button, notice, replies, product, state } = await open(page);
	await choose();
	await propose('1500');
	replies.push('lost');
	await button('単価を変更').click();
	state.products = [{ id: tent, name: 'テント' }];
	await button('単価を読み直す').click();
	await expect(notice).toContainText('変更の結果を確認できませんでした');
	await expect(product).toBeEnabled();
	await expect(product).toHaveValue('');
});

test('staff can read prices and unrecorded changes but not change them', async ({ page }) => {
	const { choose, state, record, main, history, button, input } = await open(page, {
		role: 'staff'
	});
	for (const price of ['1300', '1400', '1500']) record(price);
	state.history[1].followsPrevious = false;
	state.matches = false;
	await choose();
	await expect(main).toContainText('単価の変更は、施設のオーナーと管理者だけが行えます');
	await expect(main).toContainText('最後の履歴の後に、記録のない変更があります');
	await expect(input).toHaveCount(0);
	await expect(history.getByRole('listitem')).toHaveCount(2);
	await expect(history).toContainText('この変更の前に、記録のない変更があります');
	await button('以前の履歴を表示').click();
	await expect(history.getByRole('listitem')).toHaveCount(3);
	await expect(page.getByRole('heading', { name: '変更の履歴' })).toBeFocused();
});

test('input and results never carry over to another product or facility', async ({ page }) => {
	const { choose, input, product, facility, main, state, button, notice } = await open(page);
	await choose();
	await input.fill('9999');
	await product.selectOption(tent);
	await expect(input).toHaveValue('');
	await expect(page.getByRole('heading', { name: 'テント' })).toBeVisible();
	state.products = [
		{ id: hut, name: '同じ名前' },
		{ id: tent, name: '同じ名前' }
	];
	await button('一覧を更新').click();
	await expect(product).toContainText('同じ名前（ID末尾 0003）');
	await facility.selectOption(south);
	await expect(product).toHaveValue('');
	await expect(main).not.toContainText('現在の単価');
	await expect(product).toContainText('南のテント');
	state.failures.push(404);
	await product.selectOption(tent);
	await expect(notice).toContainText('操作する権限がありません');
	await expect(product).toHaveCount(0);
});

test('a session that ends during the change is reported as unresolved', async ({ page }) => {
	const { choose, propose, button, notice, main, replies } = await open(page);
	await choose();
	await propose('1500');
	replies.push(401);
	await button('単価を変更').click();
	await expect(notice).toContainText('ログインが必要です');
	await expect(notice).toContainText('結果は確認できていません');
	await expect(main).not.toContainText('現在の単価');
});

test('a price that failed to load can be read again', async ({ page }) => {
	const { facility, product, state, notice, button, main } = await open(page);
	await facility.selectOption(north);
	await expect(product).toBeVisible();
	state.failures.push(503);
	await product.selectOption(hut);
	await expect(notice).toContainText('情報を取得できませんでした');
	await expect(product).toHaveValue(hut);
	await expect(main).not.toContainText('現在の単価');
	await button('一覧を更新').click();
	await expect(main).toContainText(/現在の単価\s*1,200円/);
});

for (const [status, text] of [
	[400, '単価は変更していません'],
	[404, '操作する権限がありません'],
	[429, '操作が集中しています']
] as const)
	test(`a refusal with ${status} is not reported as unconfirmed`, async ({ page }) => {
		const { choose, propose, button, notice, main, replies, sent } = await open(page);
		await choose();
		await propose('1500');
		replies.push(status);
		await button('単価を変更').click();
		await expect(notice).toContainText(text);
		await expect(notice).not.toContainText('確認できていません');
		await expect(main).not.toContainText('変更の結果が未確認です');
		expect(sent).toHaveLength(1);
	});

test('the outcome stays visible when the following read fails', async ({ page }) => {
	const { choose, propose, button, notice, state, record } = await open(page);
	await choose();
	await propose('1500');
	state.failures.push(503);
	await button('単価を変更').click();
	await expect(notice).toContainText('1,200円から1,500円に変更しました。履歴を取得できなかった');
	await propose('1600');
	record('1700');
	state.failures.push(503);
	await button('単価を変更').click();
	await expect(notice).toContainText('単価は変更していません');
	await expect(notice).toContainText('最新の単価を取得できなかった');
});

test('a lost role withdraws the confirmation and a late entry is not missed', async ({ page }) => {
	const { choose, propose, button, main, state, record, history } = await open(page);
	await choose();
	await propose('1500');
	state.facilities = [{ id: north, name: '北の施設', role: 'staff' }];
	// The price changes between the two reads of one refresh.
	let reads = 0;
	await page.route('**/price-changes**', async (route) => {
		reads += 1;
		if (reads === 1) record('1300');
		await route.fallback();
	});
	await button('一覧を更新').click();
	await expect(main).toContainText(/現在の単価\s*1,300円/);
	await expect(history).toContainText('1,200円 → 1,300円');
	expect(reads).toBe(2);
	await expect(button('単価を変更')).toHaveCount(0);
	await expect(main).toContainText('オーナーと管理者だけが行えます');
});
