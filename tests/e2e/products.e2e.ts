import { expect, test, type Page } from '@playwright/test';

// Synthetic replies only. The API's own checks are covered in sauna-api.
const id = (n: number) => `aaaaaaaa-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`;
const [north, sauna, tent] = [1, 2, 3].map(id);
const api = '/products/api/staff/facilities';
const start = new Date('2031-01-01T00:30:00Z');
const usual = {
	capacity: 6,
	minimumDurationMinutes: 60,
	maximumDurationMinutes: 240,
	minimumNights: 0,
	maximumNights: 0
};
type Conditions = typeof usual;
type Values = { name: string; published: boolean; conditions?: Conditions };
type Request = Partial<Values> & {
	expectedRevision: number;
	expectedSale?: { unitPriceMinor: string; priceRevision: number; scheduleRevision: number };
};

const other = {
	name: 'テント',
	published: true,
	conditions: { ...usual, capacity: 2 },
	kind: 'day_tent',
	revision: 0
};

async function open(
	page: Page,
	{
		role = 'manager',
		kind = 'private_sauna',
		values = { name: '貸切サウナ', published: true, conditions: usual } as Values
	} = {}
) {
	const state = {
		facilities: [{ id: north, name: '北の施設', role }],
		values,
		sale: { unitPriceMinor: '1200', priceRevision: 2, scheduleRevision: 1 },
		matches: true,
		history: [] as { revision: number }[],
		failures: [] as number[]
	};
	const sent: Request[] = [];
	const replies: (number | 'lost' | 'applied-but-lost')[] = [];
	function record({ name, published, conditions }: Partial<Values>) {
		const previous = state.values;
		state.values = {
			...previous,
			...(name !== undefined && { name }),
			...(published !== undefined && { published }),
			...(conditions && { conditions })
		};
		state.history.unshift({
			revision: state.history.length + 1,
			...{
				recordedAt: '2031-01-01T00:30:00.000000Z',
				previous,
				current: state.values,
				followsPrevious: true
			}
		});
	}
	const settings = () => ({
		...state.values,
		kind,
		revision: state.history.length,
		...(state.history.length ? { matchesHistory: state.matches } : {}),
		currency: 'JPY',
		sale: state.sale
	});
	await page.clock.install({ time: start });
	await page.route('**/auth/api/**', (route) =>
		route.fulfill({
			json: {
				userID: id(90),
				expiresAtUnixSeconds: start.getTime() / 1000 + 3600,
				csrfToken: 'c'.repeat(43)
			}
		})
	);
	await page.route('**' + api + '**', (route) => {
		const request = route.request();
		const url = new URL(request.url());
		const [, facility, , item, action] = url.pathname.slice(api.length).split('/');
		if (request.method() === 'POST') {
			// Every change in these tests is about this product.
			expect([facility, item, action]).toEqual([north, sauna, 'settings-changes']);
			expect(request.headers()['x-sauna-csrf'] === 'c'.repeat(43)).toBe(true);
			const body = request.postDataJSON() as Request;
			sent.push(body);
			const reply = replies.shift();
			if (reply === 'lost') return route.abort();
			if (typeof reply === 'number') return route.fulfill({ status: reply, json: {} });
			const stale =
				body.expectedSale && JSON.stringify(body.expectedSale) !== JSON.stringify(state.sale);
			if (body.expectedRevision !== state.history.length || stale)
				return route.fulfill({ status: 409, json: {} });
			record(body);
			return reply ? route.abort() : route.fulfill({ json: settings() });
		}
		if (!facility) return route.fulfill({ json: { facilities: state.facilities } });
		const failure = state.failures.shift();
		if (failure) return route.fulfill({ status: failure, json: {} });
		if (!item)
			return route.fulfill({
				json: {
					products: [
						{ id: sauna, name: state.values.name },
						{ id: tent, name: 'テント' }
					]
				}
			});
		if (item !== sauna)
			return route.fulfill({
				json:
					action === 'settings' ? { ...other, currency: 'JPY', sale: state.sale } : { changes: [] }
			});
		if (action === 'settings') return route.fulfill({ json: settings() });
		const before = Number(url.searchParams.get('before') ?? 1e9);
		const older = state.history.filter((change) => change.revision < before);
		const next = older.length > 2 ? { next: older[1].revision } : {};
		return route.fulfill({ json: { changes: older.slice(0, 2), ...next } });
	});
	await page.goto('/products');
	const button = (name: string) => page.getByRole('button', { name, exact: true });
	const field = (name: string) => page.getByLabel(name, { exact: true });
	const view = {
		state,
		sent,
		replies,
		record,
		button,
		field,
		notice: page.getByRole('status'),
		main: page.getByRole('main'),
		product: page.getByRole('combobox', { name: '商品', exact: true }),
		proposal: page.getByRole('region', { name: 'この内容に変更しますか？' }),
		history: page.getByRole('region', { name: '変更の履歴' })
	};
	await view.product.selectOption(sauna);
	await expect(view.history).toBeVisible();
	return {
		...view,
		review: () => button('内容を確認').click(),
		apply: () => button('商品の設定を変更').click()
	};
}

/** The publication of the product as last read, not the radio buttons. */
const status = (page: Page) => page.getByRole('definition').nth(1);

test('a manager reviews only what differs and sends only that', async ({ page }) => {
	const view = await open(page);
	const { field, review, apply, proposal, button, sent, notice, history, product } = view;
	await expect(field('公開')).toBeChecked();
	await field('商品名').fill(' 川辺の貸切サウナ ');
	await field('定員（人）').fill('８');
	await review();
	await expect(page.getByRole('heading', { name: 'この内容に変更しますか？' })).toBeFocused();
	await expect(button('商品の設定を変更')).toHaveAccessibleDescription(
		/北の施設.*貸切サウナ.*貸切サウナ → 川辺の貸切サウナ.*定員6人、60〜240分 → 定員8人、60〜240分.*席数を超えていない.*予約、決済は変わらず/
	);
	await expect(proposal).not.toContainText('公開状態');
	await button('入力に戻る').click();
	await expect(page.getByRole('heading', { name: '商品の設定の変更' })).toBeFocused();
	await expect(field('定員（人）')).toHaveValue('８');
	expect(sent).toEqual([]);
	await review();
	await apply();
	await expect(notice).toHaveText('商品の設定を変更しました。');
	await expect(notice).toBeFocused();
	expect(sent).toEqual([
		{ expectedRevision: 0, name: '川辺の貸切サウナ', conditions: { ...usual, capacity: 8 } }
	]);
	await expect(product).toContainText('川辺の貸切サウナ');
	await expect(history).toContainText('貸切サウナ → 川辺の貸切サウナ');
	await expect(history).toContainText('2031-01-01 09:30（日本時間）');
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('publishing shows the price and stops if it changed meanwhile', async ({ page }) => {
	const values = { name: '貸切サウナ', published: false, conditions: usual };
	const view = await open(page, { values });
	const { field, review, apply, proposal, sent, notice, main, state } = view;
	await field('公開').check();
	await review();
	await expect(proposal).toContainText('現在の単価は1,200円です');
	await expect(proposal).not.toContainText('0円の予約');
	state.sale = { unitPriceMinor: '0', priceRevision: 3, scheduleRevision: 1 };
	await apply();
	await expect(notice).toContainText('商品の設定は変更していません');
	await expect(status(page)).toHaveText('非公開');
	await expect(main).toContainText('0円');
	await expect(field('公開')).toBeChecked();
	await review();
	await expect(proposal).toContainText('合計が0円の予約は決済を始められない');
	await apply();
	await expect(notice).toHaveText('商品の設定を変更しました。');
	expect(sent).toEqual([
		{
			expectedRevision: 0,
			published: true,
			expectedSale: { unitPriceMinor: '1200', priceRevision: 2, scheduleRevision: 1 }
		},
		{ expectedRevision: 0, published: true, expectedSale: state.sale }
	]);
	await field('非公開').check();
	await review();
	await expect(proposal).toContainText('公開 → 非公開');
	await expect(proposal).toContainText('自動で取り消されることもありません');
	await apply();
	await expect(notice).toHaveText('商品の設定を変更しました。');
	expect(sent[2]).toEqual({ expectedRevision: 1, published: false });
});

test('a product without conditions is never published by accident', async ({ page }) => {
	const view = await open(page, { kind: 'day_tent', values: { name: '日帰り', published: true } });
	const { field, review, notice, main, proposal, apply, sent } = view;
	await expect(main).toContainText('利用条件が未設定のため表示されません');
	await expect(field('公開')).not.toBeChecked();
	await expect(field('非公開')).not.toBeChecked();
	await expect(field('最短の泊数')).toHaveCount(0);
	await field('公開').check();
	await review();
	await expect(notice).toContainText('公開するには、利用条件を入力');
	await field('定員（人）').fill('4');
	await review();
	await expect(notice).toContainText('すべての項目');
	await field('最短の利用時間（分）').fill('60');
	await field('最長の利用時間（分）').fill('600');
	await field('非公開').check();
	await review();
	await expect(proposal).toContainText('未設定 → 定員4人、60〜600分');
	await apply();
	await expect(notice).toHaveText('商品の設定を変更しました。');
	expect(sent).toEqual([
		{
			expectedRevision: 0,
			published: false,
			conditions: { ...usual, capacity: 4, maximumDurationMinutes: 600 }
		}
	]);
});

test('setting conditions asks whether an older publication mark still holds', async ({ page }) => {
	const view = await open(page, { kind: 'day_tent', values: { name: '日帰り', published: true } });
	const { field, review, notice, sent, proposal } = view;
	await field('定員（人）').fill('4');
	await field('最短の利用時間（分）').fill('60');
	await field('最長の利用時間（分）').fill('600');
	await review();
	await expect(notice).toContainText('公開するかどうかを選んでください');
	await expect(proposal).toHaveCount(0);
	expect(sent).toEqual([]);
});

test('unusable input is explained before anything is sent', async ({ page }) => {
	const { field, review, notice, proposal, sent } = await open(page);
	await review();
	await expect(notice).toContainText('現在の設定と同じ');
	for (const name of [' ', '\u202eabc', '🌊'.repeat(201)]) {
		await field('商品名').fill(name);
		await review();
		await expect(notice).toContainText('商品名は200文字以内');
	}
	await field('商品名').fill('貸切サウナ');
	await field('定員（人）').fill('0');
	await review();
	await expect(notice).toContainText('1以上の整数');
	await field('定員（人）').fill('6');
	await field('最短の利用時間（分）').fill('300');
	await review();
	await expect(notice).toContainText('最長の値以下');
	await expect(proposal).toHaveCount(0);
	expect(sent).toEqual([]);
});

test('a change by someone else is never overwritten or undone', async ({ page }) => {
	const view = await open(page);
	const { field, review, apply, record, notice, proposal, sent } = view;
	await field('定員（人）').fill('8');
	await review();
	record({ name: '新しい名前', conditions: { ...usual, maximumDurationMinutes: 300 } });
	await apply();
	await expect(notice).toContainText('別の変更がありました');
	// Only the edited field keeps its input.
	await expect(field('商品名')).toHaveValue('新しい名前');
	await expect(field('最長の利用時間（分）')).toHaveValue('300');
	await expect(field('定員（人）')).toHaveValue('8');
	await review();
	await expect(proposal).toContainText('定員6人、60〜300分 → 定員8人、60〜300分');
	await apply();
	await expect(notice).toHaveText('商品の設定を変更しました。');
	expect(sent[1]).toEqual({
		expectedRevision: 1,
		conditions: { ...usual, capacity: 8, maximumDurationMinutes: 300 }
	});
});

for (const reply of ['lost', 'applied-but-lost'] as const)
	test(`a reply that was ${reply} is resolved only by reading again`, async ({ page }) => {
		const view = await open(page);
		const { field, review, apply, notice, main, replies, product, button, sent } = view;
		await field('非公開').check();
		await review();
		replies.push(reply);
		await apply();
		await expect(notice).toContainText('変更できたか確認できていません');
		await expect(product).toBeDisabled();
		await expect(button('内容を確認')).toHaveCount(0);
		await button('商品の設定を読み直す').click();
		await expect(notice).toContainText('商品の設定を読み直しました');
		await expect(main).not.toContainText('変更の結果が未確認です');
		// The current state, not the choice that was sent.
		await expect(status(page)).toHaveText(reply === 'lost' ? '公開' : '非公開');
		expect(sent).toHaveLength(1);
	});

test('refusals and failed reads are reported as what they are', async ({ page }) => {
	const { field, review, apply, notice, replies, state } = await open(page);
	await field('非公開').check();
	for (const [status, text] of [
		[429, '操作が集中しています'],
		[400, '商品の設定は変更していません']
	] as const) {
		await review();
		replies.push(status);
		await apply();
		await expect(notice).toContainText(text);
		await expect(notice).not.toContainText('確認できていません');
		if (status === 429) await page.getByRole('button', { name: '入力に戻る' }).click();
	}
	await review();
	state.failures.push(503);
	await apply();
	await expect(notice).toContainText('商品の設定を変更しました。履歴を取得できなかった');
});

test('staff see the settings and unrecorded changes but cannot change them', async ({ page }) => {
	const view = await open(page, { role: 'staff' });
	const { state, record, button, main, history } = view;
	for (const name of ['A', 'B', 'C']) record({ name });
	state.matches = false;
	await button('一覧を更新').click();
	await expect(main).toContainText('最後の履歴の後に、記録のない変更があります');
	await expect(main).toContainText('オーナーと管理者だけが行えます');
	await expect(button('内容を確認')).toHaveCount(0);
	await expect(history.getByRole('listitem')).toHaveCount(2);
	await button('以前の履歴を表示').click();
	await expect(history.getByRole('listitem')).toHaveCount(3);
	await expect(page.getByRole('heading', { name: '変更の履歴' })).toBeFocused();
});

test('input never carries over to another product, and a lost role withdraws it', async ({
	page
}) => {
	const { field, product, state, button, review, proposal, main } = await open(page);
	await field('商品名').fill('Carried');
	await field('非公開').check();
	await product.selectOption(tent);
	await expect(field('商品名')).toHaveValue('テント');
	await expect(field('定員（人）')).toHaveValue('2');
	await expect(field('公開')).toBeChecked();
	await field('非公開').check();
	await review();
	await expect(proposal).toBeVisible();
	state.facilities = [{ id: north, name: '北の施設', role: 'staff' }];
	await button('一覧を更新').click();
	await expect(main).toContainText('オーナーと管理者だけが行えます');
	await expect(proposal).toHaveCount(0);
});

test('a value that was put back does not undo a later change by someone else', async ({ page }) => {
	const view = await open(page);
	const { field, review, apply, record, notice, proposal, sent } = view;
	await field('非公開').check();
	await field('公開').check();
	await field('商品名').fill('x');
	await field('商品名').fill('貸切サウナ');
	await field('最長の利用時間（分）').fill('1');
	await field('最長の利用時間（分）').fill('240');
	await field('定員（人）').fill('8');
	await review();
	record({
		name: '新しい名前',
		published: false,
		conditions: { ...usual, maximumDurationMinutes: 300 }
	});
	await apply();
	await expect(notice).toContainText('別の変更がありました');
	await expect(field('非公開')).toBeChecked();
	await review();
	await expect(proposal).not.toContainText('公開状態');
	await expect(proposal).not.toContainText('商品名');
	await apply();
	await expect(notice).toHaveText('商品の設定を変更しました。');
	expect(sent[1]).toEqual({
		expectedRevision: 1,
		conditions: { ...usual, capacity: 8, maximumDurationMinutes: 300 }
	});
});

test('input can be withdrawn so that it does not block another change', async ({ page }) => {
	const view = await open(page, { kind: 'day_tent', values: { name: '日帰り', published: true } });
	const { field, review, apply, button, notice, sent } = view;
	await field('公開').check();
	await field('定員（人）').fill('4');
	await button('入力を取り消す').click();
	await expect(page.getByRole('heading', { name: '商品の設定の変更' })).toBeFocused();
	await expect(field('公開')).not.toBeChecked();
	await field('定員（人）').fill('4');
	await field('定員（人）').fill('');
	await field('商品名').fill('日帰りサイト');
	await review();
	await apply();
	await expect(notice).toHaveText('商品の設定を変更しました。');
	expect(sent).toEqual([{ expectedRevision: 0, name: '日帰りサイト' }]);
});

test('a marked product is published only with conditions and the price that was seen', async ({
	page
}) => {
	const values = { name: '宿泊サイト', published: true };
	const view = await open(page, { kind: 'overnight_tent', values });
	const { field, review, apply, notice, sent, proposal, state } = view;
	await field('公開').check();
	for (const [label, value] of [
		['定員（人）', '4'],
		['最短の利用時間（分）', '720'],
		['最長の利用時間（分）', '4320'],
		['最短の泊数', '1'],
		['最長の泊数', '3']
	])
		await field(label).fill(value);
	await review();
	await expect(proposal).toContainText('未設定 → 定員4人、720〜4320分、1〜3泊');
	await apply();
	await expect(notice).toHaveText('商品の設定を変更しました。');
	expect(sent).toEqual([
		{
			expectedRevision: 0,
			published: true,
			expectedSale: state.sale,
			conditions: {
				capacity: 4,
				minimumDurationMinutes: 720,
				maximumDurationMinutes: 4320,
				minimumNights: 1,
				maximumNights: 3
			}
		}
	]);
});

test('an older name stays as it is until someone edits it', async ({ page }) => {
	const name = 'Cafe\u0301 ' + 'a'.repeat(200);
	const values = { name, published: true, conditions: usual };
	const { field, review, apply, notice, proposal, sent } = await open(page, { values });
	await field('非公開').check();
	await review();
	await expect(proposal).toBeVisible();
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
	await apply();
	await expect(notice).toHaveText('商品の設定を変更しました。');
	expect(sent).toEqual([{ expectedRevision: 0, published: false }]);
	await field('商品名').fill('Cafe\u0301');
	await review();
	await apply();
	await expect(notice).toHaveText('商品の設定を変更しました。');
	expect(sent[1]).toEqual({ expectedRevision: 1, name: 'Caf\u00e9' });
});

for (const [reply, text] of [
	[404, '操作する権限がありません'],
	[401, 'ログインが必要です']
] as const)
	test(`a refusal with ${reply} is explained`, async ({ page }) => {
		const { field, review, apply, notice, replies, main } = await open(page);
		await field('非公開').check();
		await review();
		replies.push(reply);
		await apply();
		await expect(notice).toContainText(text);
		await expect(main).not.toContainText('変更の結果が未確認です');
		if (reply === 401) await expect(main).not.toContainText('貸切サウナ');
	});
