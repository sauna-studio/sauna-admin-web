import { expect, test, type Page } from '@playwright/test';

// Synthetic replies only. The API's own checks are covered in sauna-api.
const id = (n: number) => `aaaaaaaa-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`;
const [north, south, hut, pitch, cabin] = [1, 2, 3, 4, 5].map(id);
const api = '/stops/api/staff/facilities';
const start = new Date('2031-01-01T00:30:00Z');
type Json = Record<string, unknown>;
type Reply = { status?: number; json?: unknown } | 'lost';

const stopFor = (facilityID: string, change: Json = {}): Json => ({
	id: id(10),
	facilityID,
	scope: 'resource',
	resourceID: hut,
	startsAt: '2031-01-01T00:00:00.000000Z',
	endsAt: '2031-01-02T00:00:00.000000Z',
	registration: { reason: 'maintenance', recordedAt: '2030-12-31T00:00:00.000000Z' },
	...change
});
const booking = {
	id: id(20),
	hold: { id: id(20), state: 'confirmed' },
	reservation: { id: id(21), status: 'confirmed' },
	expired: false,
	allocations: [
		{
			productID: id(22),
			productKind: 'shared_sauna',
			resourceID: hut,
			startsAt: '2031-01-01T01:00:00.000000Z',
			endsAt: '2031-01-01T02:00:00.000000Z',
			count: 3
		}
	]
};

async function open(
	page: Page,
	change: { stops?: Json[]; role?: string; one?: boolean; southRole?: string } = {}
) {
	const state = {
		session: {
			userID: id(90),
			expiresAtUnixSeconds: start.getTime() / 1000 + 3600,
			csrfToken: 'c'.repeat(43)
		} as Json | null,
		facilities: [
			{ id: north, name: '北の施設', role: change.role ?? 'manager' },
			...(change.one ? [] : [{ id: south, name: '南の施設', role: change.southRole ?? 'staff' }])
		],
		stops: { [north]: change.stops ?? [], [south]: [] } as Record<string, Json[]>,
		bookings: [booking] as unknown[],
		// Reads fail in this order before they succeed again.
		failures: [] as number[],
		pages: false
	};
	const changes: { path: string; key?: string; body: unknown }[] = [];
	const replies: Reply[] = [];
	await page.clock.install({ time: start });
	await page.route('**/auth/api/**', (route) =>
		state.session
			? route.fulfill({ json: state.session })
			: route.fulfill({ status: 401, json: {} })
	);
	await page.route('**' + api + '**', (route) => {
		const request = route.request();
		const path = new URL(request.url()).pathname.slice(api.length);
		const [, facility, resource, block, action] = path.split('/');
		if (request.method() === 'POST') {
			expect(request.headers()['x-sauna-csrf'] === 'c'.repeat(43)).toBe(true);
			const body = request.postDataJSON() as Json | null;
			changes.push({ path, key: request.headers()['idempotency-key'], body });
			const reply = replies.shift();
			if (reply === 'lost') return route.abort();
			if (reply) return route.fulfill({ json: {}, ...reply });
			const list = state.stops[facility];
			if (action === 'release') {
				const released = {
					...list.find((stop) => stop.id === block),
					release: {
						releasedAt: '2031-01-01T00:30:00.000000Z',
						recordedAt: '2031-01-01T00:30:00.000001Z'
					}
				};
				state.stops[facility] = list.map((stop) => (stop.id === block ? released : stop));
				return route.fulfill({ json: released });
			}
			const { reason, startsAt, endsAt, ...rest } = body as Record<string, string>;
			const stop = {
				id: id(11),
				facilityID: facility,
				...rest,
				startsAt: startsAt.replace('Z', '.000000Z'),
				endsAt: endsAt.replace('Z', '.000000Z'),
				registration: { reason, recordedAt: '2031-01-01T00:30:00.000000Z' }
			};
			if (!list.some((item) => item.id === stop.id)) list.push(stop);
			return route.fulfill({ json: stop });
		}
		if (!facility) return route.fulfill({ json: { facilities: state.facilities } });
		const failure = state.failures.shift();
		if (failure) return route.fulfill({ status: failure, json: {} });
		if (!state.facilities.some((item) => item.id === facility))
			return route.fulfill({ status: 404, json: {} });
		if (resource === 'inventory-resources')
			return route.fulfill({
				json: {
					resources:
						facility === north
							? [
									{ id: hut, kind: 'sauna', name: '北の小屋', capacity: 4, enabled: true },
									{ id: pitch, kind: 'tent', name: '川辺', capacity: 1, enabled: false }
								]
							: [
									{ id: cabin, kind: 'sauna', name: '小屋', capacity: 4, enabled: true },
									{ id: pitch, kind: 'sauna', name: '小屋', capacity: 4, enabled: true }
								]
				}
			});
		if (action === 'affected-bookings')
			return route.fulfill({ json: { bookings: state.bookings } });
		const query = new URL(request.url()).searchParams;
		expect(query.get('startsAt')).toBe('2031-01-01T00:30:00Z');
		expect(query.get('endsAt')).toBe('9999-12-31T23:59:00Z');
		const all = state.stops[facility];
		if (!state.pages) return route.fulfill({ json: { blocks: all } });
		const from = all.findIndex((stop) => stop.id === query.get('after')) + 1;
		const rest = from + 1 < all.length ? { next: all[from].id } : {};
		return route.fulfill({ json: { blocks: all.slice(from, from + 1), ...rest } });
	});
	await page.goto('/stops');
	const button = (name: string) => page.getByRole('button', { name, exact: true });
	return {
		state,
		changes,
		replies,
		button,
		notice: page.getByRole('status'),
		facility: page.getByRole('combobox', { name: '施設', exact: true }),
		list: page.getByRole('region', { name: '現在と今後の停止' }),
		proposal: page.getByRole('region', { name: /この内容で停止しますか？|結果が未確認/ }),
		affected: page.getByRole('region', { name: '影響する予約' })
	};
}
type View = Awaited<ReturnType<typeof open>>;

async function fill(page: Page, { button }: View, scope: '設備1件' | '施設全体' = '設備1件') {
	await page.getByRole('radio', { name: scope }).check();
	if (scope === '設備1件')
		await page.getByRole('combobox', { name: '停止する設備' }).selectOption(hut);
	await page.getByLabel('終了（日本時間）').fill('2031-01-02T18:00');
	await page.getByRole('combobox', { name: '理由' }).selectOption('flood');
	await button('内容を確認').click();
}

test('a manager confirms the target, Japan time and reason before new bookings stop', async ({
	page
}) => {
	const view = await open(page, { one: true });
	const { button, changes, notice, proposal, list, affected } = view;
	// Neither scope is chosen in advance, so nobody closes a facility by accident.
	await expect(page.getByRole('radio', { name: '設備1件' })).not.toBeChecked();
	await expect(page.getByRole('radio', { name: '施設全体' })).not.toBeChecked();
	await expect(page.getByLabel('開始（日本時間）')).toHaveValue('2031-01-01T09:30');
	await expect(page.getByText('登録されている停止はありません。')).toBeVisible();
	await fill(page, view);
	await expect(page.getByRole('heading', { name: 'この内容で停止しますか？' })).toBeFocused();
	await expect(proposal).toContainText('北の施設');
	await expect(proposal).toContainText('北の小屋（サウナ）');
	await expect(proposal).toContainText('2031-01-01 09:30 〜 2031-01-02 18:00（日本時間）');
	await expect(proposal).toContainText('洪水');
	expect(changes).toEqual([]);
	await button('停止を登録').click();
	await expect(notice).toContainText('停止を登録しました');
	await expect(notice).toContainText('既存の予約は取り消されていません');
	await expect(notice).toBeFocused();
	expect(changes).toHaveLength(1);
	expect(changes[0].body).toEqual({
		scope: 'resource',
		resourceID: hut,
		startsAt: '2031-01-01T00:30:00Z',
		endsAt: '2031-01-02T09:00:00Z',
		reason: 'flood'
	});
	await expect(list.getByRole('listitem')).toContainText(['停止中']);
	await expect(affected).toContainText('確定した予約');
	await expect(affected).toContainText('北の小屋（サウナ）（共用サウナ、3名）');
	await expect(affected).toContainText('利用者への連絡や返金をしないでください');
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
	expect(page.url().includes(north)).toBe(false);
});

test('closing the whole facility is stated before it is registered', async ({ page }) => {
	const view = await open(page, { one: true });
	await fill(page, view, '施設全体');
	await expect(view.proposal).toContainText(
		'施設のすべての設備で、新しい予約を受け付けなくなります'
	);
	await view.button('入力に戻る').click();
	await expect(page.getByRole('radio', { name: '施設全体' })).toBeChecked();
	expect(view.changes).toEqual([]);
	await view.button('内容を確認').click();
	await view.button('停止を登録').click();
	await expect(view.list).toContainText('施設全体');
	expect(view.changes[0].body).not.toHaveProperty('resourceID');
});

test('a lost reply is only resent on request with the same key and conditions', async ({
	page
}) => {
	const view = await open(page);
	const { button, changes, replies, notice, facility, proposal } = view;
	await facility.selectOption(north);
	await fill(page, view);
	replies.push('lost');
	await button('停止を登録').click();
	await expect(notice).toContainText('登録できたか確認できていません');
	await expect(proposal).toContainText('登録の結果が未確認です');
	await expect(facility).toBeDisabled();
	await button('一覧を更新').click();
	await expect(notice).toBeEmpty();
	await expect(proposal).toBeVisible();
	expect(changes).toHaveLength(1);
	await button('同じ内容で送り直す').click();
	await expect(notice).toContainText('停止を登録しました');
	expect(changes).toHaveLength(2);
	expect(changes[1]).toEqual(changes[0]);
	expect(changes[0].key).toMatch(/^[0-9a-f-]{36}$/);

	await fill(page, view);
	replies.push('lost');
	await button('停止を登録').click();
	await button('送り直さずに閉じる').click();
	await expect(notice).toContainText('登録されている可能性があります');
	expect(changes).toHaveLength(3);
	expect(changes[2].key).not.toBe(changes[0].key);
});

for (const [status, text] of [
	[400, '期間と対象を確認'],
	[404, '操作する権限がありません'],
	[409, '最初からやり直してください']
] as const)
	test(`a refused registration with ${status} is not reported as a stop`, async ({ page }) => {
		const view = await open(page, { one: true });
		await fill(page, view);
		view.replies.push({ status });
		await view.button('停止を登録').click();
		await expect(view.notice).toContainText(text);
		await expect(view.notice).not.toContainText('登録しました');
		expect(view.changes).toHaveLength(1);
		if (status === 404) return;
		// The form keeps its input so that only the wrong part needs a correction.
		await expect(page.getByLabel('終了（日本時間）')).toHaveValue('2031-01-02T18:00');
		await expect(view.list).toContainText('登録されている停止はありません');
	});

test('an end in the past or before the start is refused before sending', async ({ page }) => {
	const view = await open(page, { one: true });
	await page.getByRole('radio', { name: '施設全体' }).check();
	await page.getByRole('combobox', { name: '理由' }).selectOption('other');
	await page.getByLabel('終了（日本時間）').fill('2031-01-01T09:30');
	await view.button('内容を確認').click();
	await expect(view.notice).toContainText('終了は開始より後');
	await page.getByLabel('開始（日本時間）').fill('2030-12-31T09:30');
	await page.getByLabel('終了（日本時間）').fill('2030-12-31T10:30');
	await view.button('内容を確認').click();
	await expect(view.notice).toContainText('現在より後');
	expect(view.changes).toEqual([]);
});

test('a release needs a second step and says that other stops remain', async ({ page }) => {
	const view = await open(page, { one: true, stops: [stopFor(north)] });
	const { button, changes, replies, notice, list } = view;
	await button('解除する').press('Enter');
	await expect(button('停止を続ける')).toBeFocused();
	await expect(list).toContainText('同じ期間に別の停止があれば、その停止は続きます');
	await page.keyboard.press('Enter');
	await expect(button('解除する')).toBeFocused();
	expect(changes).toEqual([]);
	await button('解除する').click();
	replies.push('lost');
	await button('停止を解除').click();
	await expect(notice).toContainText('解除できたか確認できていません');
	await expect(list).toContainText('停止中');
	await button('停止を解除').click();
	await expect(notice).toContainText('停止を解除しました');
	await expect(list).toContainText('解除済み');
	await expect(button('解除する')).toHaveCount(0);
	expect(changes.map(({ path, key }) => [path, key])).toEqual([
		[`/${north}/inventory-blocks/${id(10)}/release`, undefined],
		[`/${north}/inventory-blocks/${id(10)}/release`, undefined]
	]);
});

test('switching facilities changes the data and the allowed operations', async ({ page }) => {
	const view = await open(page, { stops: [stopFor(north)] });
	const { facility, button, list, state, notice } = view;
	await expect(list).toHaveCount(0);
	await facility.selectOption(north);
	await expect(list).toContainText('北の小屋');
	await expect(button('解除する')).toBeVisible();
	await facility.selectOption(south);
	await expect(list).toContainText('登録されている停止はありません');
	await expect(list).not.toContainText('北の小屋');
	await expect(page.getByText('施設のオーナーと管理者だけが行えます')).toBeVisible();
	await expect(button('内容を確認')).toHaveCount(0);

	await facility.selectOption(north);
	await expect(button('解除する')).toBeVisible();
	state.facilities = [{ id: north, name: '北の施設', role: 'staff' }];
	await button('一覧を更新').click();
	await expect(button('解除する')).toHaveCount(0);
	await expect(button('影響する予約を見る')).toBeVisible();
	state.facilities = [];
	await button('一覧を更新').click();
	await expect(notice).toContainText('操作する権限がありません');
	await expect(list).toHaveCount(0);
	await expect(page.getByText('所属している施設がありません')).toBeVisible();
});

test('missing records and other bookings are described as they are', async ({ page }) => {
	const view = await open(page, {
		one: true,
		stops: [
			stopFor(north, { scope: 'facility', resourceID: undefined, registration: undefined }),
			stopFor(north, { id: id(12), release: { releasedAt: '2031-01-01T00:10:00.000000Z' } })
		]
	});
	view.state.bookings = [
		{ ...booking, id: id(30), hold: undefined, reservation: undefined },
		{
			...booking,
			id: id(31),
			hold: { id: id(31), state: 'held' },
			reservation: undefined,
			expiresAt: '2031-01-01T00:20:00.000000Z',
			expired: true
		}
	];
	await expect(view.list).toContainText('登録者と理由は不明です');
	await expect(view.list).toContainText('解除の記録がありません');
	await view.button('影響する予約を見る').first().click();
	await expect(page.getByRole('heading', { name: '影響する予約' })).toBeFocused();
	await expect(view.affected).toContainText('スタッフの個別割当');
	await expect(view.affected).toContainText('期限切れの仮押さえ');
	await expect(view.affected).toContainText('期限 2031-01-01 09:20');
});

test('a missing, changed or expired session removes the data', async ({ page }) => {
	const view = await open(page, { one: true, stops: [stopFor(north)] });
	const { state, button, notice, list } = view;
	const login = page.getByRole('link', { name: 'Passkeyでログイン' });
	const session = state.session;
	await expect(list).toContainText('北の小屋');
	state.session = { ...session, userID: id(91) };
	await button('影響する予約を見る').click();
	await expect(notice).toContainText('ログインが必要です');
	await expect(list).toHaveCount(0);
	await expect(login).toHaveAttribute('href', '/auth');

	state.session = session;
	await page.reload();
	await fill(page, view);
	state.session = null;
	await button('停止を登録').click();
	await expect(notice).toContainText('ログインが必要です');
	await expect(notice).not.toContainText('結果は確認できていません');
	expect(view.changes).toEqual([]);

	state.session = session;
	await page.reload();
	await fill(page, view);
	view.replies.push({ status: 401 });
	await button('停止を登録').click();
	await expect(notice).toContainText('結果は確認できていません');
	expect(view.changes).toHaveLength(1);

	state.session = session;
	await page.reload();
	await expect(list).toBeVisible();
	await page.clock.runFor(3_601_000);
	await expect(notice).toContainText('ログインが必要です');
	await expect(list).toHaveCount(0);
});

test('the form never carries over to another facility', async ({ page }) => {
	const view = await open(page, { southRole: 'owner' });
	await view.facility.selectOption(north);
	await fill(page, view, '施設全体');
	await expect(view.proposal).toContainText('北の施設');
	await view.facility.selectOption(south);
	await expect(view.facility).toBeFocused();
	await expect(view.proposal).toHaveCount(0);
	await expect(page.getByRole('radio', { name: '施設全体' })).not.toBeChecked();
	await expect(page.getByLabel('終了（日本時間）')).toHaveValue('');
	// Equal names need a way to tell the equipment apart.
	await page.getByRole('radio', { name: '設備1件' }).check();
	await expect(page.getByRole('combobox', { name: '停止する設備' })).toContainText('ID末尾 0005');
	expect(view.changes).toEqual([]);
});

test('an unresolved registration stays reachable after the role changed', async ({ page }) => {
	const view = await open(page);
	const { button, state, replies, proposal, notice, facility } = view;
	await facility.selectOption(north);
	await fill(page, view);
	replies.push('lost');
	await button('停止を登録').click();
	await expect(proposal).toContainText('登録の結果が未確認です');
	state.facilities = state.facilities.map((item) => ({ ...item, role: 'staff' }));
	await button('一覧を更新').click();
	await expect(proposal).toContainText('登録の結果が未確認です');
	await expect(button('同じ内容で送り直す')).toHaveCount(0);
	await button('送り直さずに閉じる').click();
	await expect(notice).toContainText('登録されている可能性があります');
	await expect(facility).toBeEnabled();
	expect(view.changes).toHaveLength(1);
});

test('a facility that failed to load can be read again', async ({ page }) => {
	const view = await open(page, { stops: [stopFor(north)] });
	view.state.failures.push(503, 503);
	await view.facility.selectOption(north);
	await expect(view.notice).toContainText('情報を取得できませんでした');
	await expect(view.facility).toHaveValue(north);
	await expect(view.list).toHaveCount(0);
	await view.button('一覧を更新').click();
	await expect(view.list).toContainText('北の小屋');
	view.state.failures.push(404);
	await view.button('影響する予約を見る').click();
	await expect(view.notice).toContainText('操作する権限がありません');
	await expect(view.list).toHaveCount(0);
});

test('a stored change is reported even when the following read fails', async ({ page }) => {
	const view = await open(page, { one: true });
	await fill(page, view);
	view.state.failures.push(503, 503);
	await view.button('停止を登録').click();
	await expect(view.notice).toContainText('停止を登録しました。表示を更新できなかった');
	await expect(view.notice).not.toContainText('影響する予約');

	await fill(page, view);
	const released = stopFor(north, {
		id: id(11),
		startsAt: '2031-01-01T00:30:00.000000Z',
		endsAt: '2031-01-02T09:00:00.000000Z',
		registration: { reason: 'flood', recordedAt: '2031-01-01T00:30:00.000000Z' },
		release: {
			releasedAt: '2031-01-01T00:30:00.000000Z',
			recordedAt: '2031-01-01T00:30:00.000001Z'
		}
	});
	view.replies.push({ json: released });
	await view.button('停止を登録').click();
	await expect(view.notice).toContainText('その後に解除されています');
});

test('a sign-out elsewhere clears the page when it is shown again', async ({ page }) => {
	const view = await open(page, { one: true, stops: [stopFor(north)] });
	await expect(view.list).toContainText('北の小屋');
	view.state.session = null;
	await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
	await expect(view.notice).toContainText('ログインが必要です');
	await expect(view.notice).not.toContainText('確認できていません');
	await expect(view.list).toHaveCount(0);
});

test('further stops are appended and a double click registers once', async ({ page }) => {
	const view = await open(page, { one: true });
	view.state.pages = true;
	view.state.stops[north] = [stopFor(north), stopFor(north, { id: id(12) })];
	await view.button('一覧を更新').click();
	await expect(view.button('影響する予約を見る')).toHaveCount(1);
	await view.button('停止の続きを表示').click();
	await expect(view.button('影響する予約を見る')).toHaveCount(2);
	await expect(page.getByRole('heading', { name: '現在と今後の停止' })).toBeFocused();
	await expect(view.button('停止の続きを表示')).toHaveCount(0);
	await fill(page, view);
	await view.button('停止を登録').evaluate((button: HTMLButtonElement) => {
		button.click();
		button.click();
	});
	await expect(view.notice).toContainText('停止を登録しました');
	expect(view.changes).toHaveLength(1);
});

test('no page can be framed', async ({ request }) => {
	for (const path of ['/', '/auth', '/stops', '/prices', '/schedule', '/products']) {
		const headers = (await request.get(path)).headers();
		expect(headers['x-frame-options']).toBe('DENY');
		expect(headers['content-security-policy']).toContain("frame-ancestors 'none'");
	}
});
