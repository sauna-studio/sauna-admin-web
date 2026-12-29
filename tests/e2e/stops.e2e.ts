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

const acceptedAt = '2031-01-01T00:30:00.000001Z';
const available = {
	state: 'available',
	currency: 'JPY',
	totalMinor: '3200',
	refundMinor: '3200',
	firstUseAt: '2031-01-01T01:00:00.000000Z',
	uncoveredAllocations: 0
};
const cancelled = {
	state: 'accepted',
	currency: 'JPY',
	totalMinor: '3200',
	refundMinor: '3200',
	acceptedAt,
	acceptedBy: 'facility'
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
		preview: available as Json,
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
			if (resource === 'reservation-cancellations') {
				if (block === 'preview') return route.fulfill({ json: state.preview });
				const { reason, currency, refundMinor } = body as Record<string, string>;
				return route.fulfill({ json: { reason, currency, refundMinor, acceptedAt } });
			}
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
	for (const path of [
		'/',
		'/auth',
		'/stops',
		'/prices',
		'/schedule',
		'/products',
		'/shifts',
		'/messages',
		'/refunds'
	]) {
		const headers = (await request.get(path)).headers();
		expect(headers['x-frame-options']).toBe('DENY');
		expect(headers['content-security-policy']).toContain("frame-ancestors 'none'");
	}
});

async function openBooking(page: Page, change: { role?: string; preview?: Json } = {}) {
	const view = await open(page, { one: true, role: change.role, stops: [stopFor(north)] });
	if (change.preview) view.state.preview = change.preview;
	await view.button('影響する予約を見る').click();
	await view.button('予約の状態を確認').click();
	const panel = page.getByRole('region', {
		name: /予約の状態|施設都合で取り消しますか|取消の結果が未確認/
	});
	await expect(panel).toBeVisible();
	return {
		...view,
		panel,
		submit: view.button('予約を取り消して全額を返金'),
		reason: page.getByRole('combobox', { name: '取消の理由' }),
		cancellations: () =>
			view.changes.filter((item) => item.path.endsWith('/reservation-cancellations'))
	};
}

test('a manager cancels a booking for the facility after seeing the full refund', async ({
	page
}) => {
	const { panel, submit, reason, notice, cancellations } = await openBooking(page);
	const heading = page.getByRole('heading', { name: 'この予約を施設都合で取り消しますか？' });
	await expect(heading).toBeFocused();
	await expect(panel).toContainText(id(21));
	await expect(panel).toContainText('2031-01-01 10:00（日本時間）');
	await expect(panel).toContainText('返金予定額');
	await expect(panel).toContainText('3,200円');
	await expect(panel).toContainText('元に戻せません');
	await expect(panel).toContainText('自動で連絡されません');
	await expect(panel).not.toContainText('再び予約できるようになります');
	// The reason of the stop is only a suggestion.
	await expect(reason).toHaveValue('maintenance');
	await reason.selectOption('flood');
	expect(cancellations()).toEqual([]);
	await submit.click();
	await expect(notice).toContainText('予約の取消を受け付けました');
	await expect(notice).toBeFocused();
	await expect(notice).not.toContainText('返金しました');
	await expect(panel).toContainText('取消を受付済み');
	await expect(panel).toContainText('施設都合');
	await expect(panel).toContainText('施設から連絡してください');
	await expect(submit).toHaveCount(0);
	expect(cancellations()).toHaveLength(1);
	expect(cancellations()[0].body).toEqual({
		reservationID: id(21),
		reason: 'flood',
		currency: 'JPY',
		refundMinor: '3200'
	});
	expect(cancellations()[0].key).toMatch(/^[0-9a-f-]{36}$/);
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
	expect(page.url().includes(id(21))).toBe(false);
});

test('seats that would return to sale are pointed out before the cancellation', async ({
	page
}) => {
	const { panel, button, cancellations } = await openBooking(page, {
		preview: { ...available, uncoveredAllocations: 2 }
	});
	await expect(panel).toContainText('2件の割当');
	await expect(panel).toContainText('先に停止を登録してください');
	await button('取り消さずに閉じる').click();
	await expect(panel).toHaveCount(0);
	expect(cancellations()).toEqual([]);
});

for (const [state, text] of [
	['unpaid', '支払いが確認されていない'],
	['inactive', '返金はありません'],
	['started', '最初の利用時刻を過ぎている'],
	['own_booking', '別のオーナーか管理者'],
	['needs_review', '個別の対応が必要']
])
	test(`a booking in the state ${state} explains why it cannot be cancelled here`, async ({
		page
	}) => {
		const { panel, submit } = await openBooking(page, {
			preview: { state, currency: 'JPY', totalMinor: '3200' }
		});
		await expect(panel).toContainText(text);
		await expect(panel).not.toContainText('返金予定額');
		await expect(submit).toHaveCount(0);
	});

test("a customer's own cancellation is not shown as the facility's", async ({ page }) => {
	const { panel, submit } = await openBooking(page, {
		preview: { ...cancelled, refundMinor: '0', acceptedBy: 'customer' }
	});
	await expect(panel).toContainText('利用者都合');
	await expect(panel).toContainText('返金なし');
	await expect(submit).toHaveCount(0);
});

test('staff can read the state of a booking but not cancel it', async ({ page }) => {
	const { panel, submit } = await openBooking(page, { role: 'staff' });
	await expect(panel).toContainText('支払い済み');
	await expect(panel).toContainText('オーナーと管理者だけ');
	await expect(submit).toHaveCount(0);
});

test('a lost reply keeps the same request until the booking settles it', async ({ page }) => {
	const view = await openBooking(page);
	const { panel, submit, button, notice, replies, state, cancellations, facility } = view;
	replies.push('lost');
	await view.reason.selectOption('weather');
	await submit.click();
	await expect(notice).toContainText('確認できていません');
	await expect(panel).toContainText('取消の結果が未確認です');
	await expect(view.reason).toBeDisabled();
	await expect(button('予約の状態を確認')).toBeDisabled();
	await expect(facility).toBeDisabled();

	await button('予約の状態を確認し直す').click();
	await expect(notice).toContainText('まだ取り消されていません');
	await expect(notice).toContainText('処理中の可能性');
	await expect(panel).toContainText('取消の結果が未確認です');
	expect(cancellations()).toHaveLength(1);

	replies.push('lost');
	await button('同じ内容で送り直す').click();
	await expect(notice).toContainText('確認できていません');
	expect(cancellations()[1]).toEqual(cancellations()[0]);
	expect(cancellations()[1].body).toMatchObject({ reason: 'weather' });

	state.preview = cancelled;
	await button('予約の状態を確認し直す').click();
	await expect(notice).toContainText('取消は受け付けられています');
	await expect(panel).toContainText('取消を受付済み');
	await expect(panel).toContainText('施設から連絡してください');
	await expect(button('同じ内容で送り直す')).toHaveCount(0);
	expect(cancellations()).toHaveLength(2);
});

test('closing an unconfirmed cancellation does not claim that nothing happened', async ({
	page
}) => {
	const { panel, submit, button, notice, replies } = await openBooking(page);
	replies.push({ status: 503 });
	await submit.click();
	await expect(panel).toContainText('取消の結果が未確認です');
	await button('確認せずに閉じる').click();
	await expect(notice).toContainText('受け付けられている可能性があります');
	await expect(notice).toBeFocused();
});

test('a refused cancellation shows what happened to the booking instead', async ({ page }) => {
	const { panel, submit, notice, replies, state } = await openBooking(page);
	replies.push({ status: 409 });
	state.preview = { ...cancelled, refundMinor: '0', acceptedBy: 'customer' };
	await submit.click();
	await expect(notice).toContainText('すでに受け付けられています');
	await expect(panel).toContainText('利用者都合');
	await expect(submit).toHaveCount(0);
});

test('a refused cancellation stays unconfirmed when the booking cannot be read', async ({
	page
}) => {
	const { panel, submit, notice, replies } = await openBooking(page);
	replies.push({ status: 409 }, { status: 503 });
	await submit.click();
	await expect(notice).toContainText('確認できていません');
	await expect(panel).toContainText('取消の結果が未確認です');
});

test('losing the session during a cancellation asks to check the result after signing in', async ({
	page
}) => {
	const { panel, submit, notice, replies } = await openBooking(page);
	replies.push({ status: 401 });
	await submit.click();
	await expect(notice).toContainText('ログインが必要です');
	await expect(notice).toContainText('結果は確認できていません');
	await expect(panel).toHaveCount(0);
});

test('a failed look at another booking closes the one that could be cancelled', async ({
	page
}) => {
	const view = await open(page, { one: true, stops: [stopFor(north)] });
	view.state.bookings = [
		booking,
		{ ...booking, id: id(30), reservation: { id: id(31), status: 'confirmed' } }
	];
	await view.button('影響する予約を見る').click();
	const look = view.button('予約の状態を確認');
	await look.first().click();
	await expect(view.button('予約を取り消して全額を返金')).toBeVisible();
	view.replies.push({ status: 503 });
	await look.last().click();
	await expect(view.notice).toContainText('取得できませんでした');
	await expect(view.button('予約を取り消して全額を返金')).toHaveCount(0);
});

test('a role that ends during an unconfirmed cancellation leaves only the lookup', async ({
	page
}) => {
	const { panel, submit, button, notice, replies, state } = await openBooking(page);
	replies.push('lost');
	await submit.click();
	await expect(panel).toContainText('取消の結果が未確認です');
	state.facilities[0].role = 'staff';
	await button('一覧を更新').click();
	await expect(panel).toContainText('オーナーと管理者だけ');
	await expect(button('同じ内容で送り直す')).toHaveCount(0);
	await button('予約の状態を確認し直す').click();
	await expect(notice).toContainText('まだ取り消されていません');
	await expect(notice).not.toContainText('送り直しても');
});

test('a refusal says that nothing was cancelled, and a crowded service keeps an open question', async ({
	page
}) => {
	const { panel, submit, button, notice, replies, state, cancellations } = await openBooking(page);
	replies.push({ status: 429 });
	await submit.click();
	await expect(notice).toContainText('操作が集中しています');
	await expect(submit).toBeEnabled();
	replies.push({ status: 404 });
	await submit.click();
	await expect(notice).toContainText('権限がありません');
	replies.push('lost');
	await submit.click();
	await expect(panel).toContainText('取消の結果が未確認です');
	replies.push({ status: 429 });
	await button('同じ内容で送り直す').click();
	await expect(notice).toContainText('操作が集中しています');
	await expect(panel).toContainText('取消の結果が未確認です');
	// The visit began before the request could be accepted.
	replies.push({ status: 409 });
	state.preview = { state: 'started', currency: 'JPY', totalMinor: '3200' };
	await button('同じ内容で送り直す').click();
	await expect(notice).toContainText('予約を取り消せませんでした');
	await expect(panel).toContainText('利用開始後');
	expect(new Set(cancellations().map((item) => item.key)).size).toBe(1);
});

test('an invalid request and a receipt for other terms are not reported as a cancellation', async ({
	page
}) => {
	const { panel, submit, notice, replies } = await openBooking(page);
	replies.push({ status: 400 });
	await submit.click();
	await expect(notice).toContainText('予約を取り消せませんでした');
	replies.push({
		json: { currency: 'JPY', refundMinor: '1000', reason: 'maintenance', acceptedAt }
	});
	await submit.click();
	await expect(notice).toContainText('確認できていません');
	await expect(panel).toContainText('取消の結果が未確認です');
});
