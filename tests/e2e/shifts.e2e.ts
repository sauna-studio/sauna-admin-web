import { expect, test, type Page } from '@playwright/test';

// Synthetic replies only. The API's own checks are covered in sauna-api.
const id = (n: number) => `aaaaaaaa-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`;
const [north, south, manager, sato, noname] = [1, 2, 11, 12, 13].map(id);
const api = '/shifts/api/staff/facilities';
// Wednesday, 09:30 in Japan.
const start = new Date('2031-01-01T00:30:00Z');
type Json = Record<string, unknown>;
type Reply = { status?: number; json?: unknown } | 'lost';

const entry = (n: number, change: Json = {}): Json => ({
	id: id(n),
	personID: sato,
	name: '佐藤',
	currentMember: true,
	kind: 'work',
	startsAt: '2031-01-02T00:00:00Z',
	endsAt: '2031-01-02T08:00:00Z',
	cancelled: false,
	revision: 1,
	...change
});
const people = [
	{ personID: manager, role: 'manager', name: '田中', nameRevision: 1 },
	{ personID: sato, role: 'staff', name: '佐藤', nameRevision: 2 },
	{ personID: noname, role: 'staff', nameRevision: 0 }
];

async function open(
	page: Page,
	change: { role?: string; shifts?: Json[]; two?: boolean; user?: string } = {}
) {
	const role = change.role ?? 'manager';
	const state = {
		session: {
			userID: change.user ?? manager,
			expiresAtUnixSeconds: start.getTime() / 1000 + 3600,
			csrfToken: 'c'.repeat(43)
		} as Json | null,
		facilities: [
			{ id: north, name: '北の施設', role },
			...(change.two ? [{ id: south, name: '南の施設', role: 'staff' }] : [])
		],
		shifts: change.shifts ?? [],
		people: people as Json[],
		changes: [] as Json[],
		// Reads fail in this order before they succeed again.
		failures: [] as number[],
		membersRefused: false,
		// Holds the entries back until the test releases them.
		gate: null as Promise<void> | null
	};
	const writes: { method: string; path: string; key?: string; body: Json }[] = [];
	const replies: Reply[] = [];
	const periods: string[] = [];
	await page.clock.install({ time: start });
	await page.route('**/auth/api/**', (route) =>
		state.session
			? route.fulfill({ json: state.session })
			: route.fulfill({ status: 401, json: {} })
	);
	await page.route('**' + api + '**', async (route) => {
		const request = route.request();
		const url = new URL(request.url());
		const path = url.pathname.slice(api.length);
		const [, , resource, target, action] = path.split('/');
		if (request.method() !== 'GET') {
			expect(request.headers()['x-sauna-csrf'] === 'c'.repeat(43)).toBe(true);
			const body = request.postDataJSON() as Json;
			writes.push({
				method: request.method(),
				path: path.replace('/' + north, ''),
				key: request.headers()['idempotency-key'],
				body
			});
			const reply = replies.shift();
			if (reply === 'lost') return route.abort();
			if (reply) return route.fulfill({ json: {}, ...reply });
			if (resource === 'members') {
				const person = {
					...state.people.find((item) => item.personID === target),
					name: body.name,
					nameRevision: Number(body.expectedRevision) + 1
				};
				state.people = state.people.map((item) => (item.personID === target ? person : item));
				return route.fulfill({ json: person });
			}
			if (!target) {
				const { personID, ...rest } = body;
				const name = state.people.find((item) => item.personID === personID)?.name;
				const added = { ...entry(40), name, personID, ...rest };
				state.shifts = [...state.shifts, added];
				return route.fulfill({ json: added });
			}
			const { expectedRevision, ...rest } = body;
			const current = state.shifts.find((item) => item.id === target);
			const written = {
				...current,
				...rest,
				revision: Number(expectedRevision) + 1,
				cancelled: action === 'cancel'
			};
			state.shifts = state.shifts
				.map((item) => (item.id === target ? written : item))
				.filter((item) => !item.cancelled);
			return route.fulfill({ json: written });
		}
		if (!resource) return route.fulfill({ json: { facilities: state.facilities } });
		const failure = state.failures.shift();
		if (failure) return route.fulfill({ status: failure, json: {} });
		if (action === 'changes') return route.fulfill({ json: { changes: state.changes } });
		if (resource === 'members') {
			if (state.membersRefused) return route.fulfill({ status: 404, json: {} });
			expect(state.facilities[0].role).not.toBe('staff');
			return route.fulfill({ json: { members: state.people } });
		}
		const [from, through] = ['startsAt', 'endsAt'].map((name) => url.searchParams.get(name) ?? '');
		periods.push(from);
		await state.gate;
		return route.fulfill({
			json: {
				shifts: state.shifts.filter(
					(item) => String(item.startsAt) < through && String(item.endsAt) > from
				)
			}
		});
	});
	await page.goto('/shifts');
	const button = (name: string) => page.getByRole('button', { name, exact: true });
	return {
		state,
		writes,
		replies,
		periods,
		button,
		notice: page.getByRole('status'),
		week: page.getByRole('region', { name: /から1週間$/ }),
		day: (name: string) => page.getByRole('listitem', { name }),
		panel: page.getByRole('region', { name: /予定の変更|取り消しますか|変更の履歴/ }),
		proposal: page.getByRole('region', { name: /登録しますか|登録の結果が未確認/ })
	};
}

async function fill(page: Page, kind: '勤務' | '休暇' = '勤務', day = '2031-01-03') {
	await page.getByRole('combobox', { name: '対象の人' }).selectOption(sato);
	await page.getByRole('radio', { name: kind }).check();
	if (kind === '休暇')
		await page.getByRole('combobox', { name: '休暇の区分' }).selectOption('paid');
	await page.getByLabel('開始（日本時間）', { exact: true }).fill(day + 'T09:00');
	await page.getByLabel('終了（日本時間）', { exact: true }).fill(day + 'T17:00');
	await page.getByRole('button', { name: '内容を確認' }).click();
}

test('a manager confirms the person and Japan time before an entry is registered', async ({
	page
}) => {
	const { writes, button, notice, proposal, day } = await open(page);
	await expect(page.getByRole('radio', { name: '勤務' })).not.toBeChecked();
	await expect(page.getByRole('option', { name: '名前が未登録（ID末尾 0013）' })).toBeAttached();
	await fill(page);
	await expect(page.getByRole('heading', { name: 'この予定を登録しますか？' })).toBeFocused();
	await expect(proposal).toContainText('佐藤');
	await expect(proposal).toContainText('2031-01-03 09:00 〜 2031-01-03 17:00（日本時間）');
	expect(writes).toEqual([]);
	await button('予定を登録').click();
	await expect(notice).toContainText('予定を登録しました');
	await expect(notice).toBeFocused();
	expect(writes).toHaveLength(1);
	expect(writes[0]).toMatchObject({
		method: 'POST',
		path: '/shifts',
		body: {
			personID: sato,
			kind: 'work',
			startsAt: '2031-01-03T00:00:00Z',
			endsAt: '2031-01-03T08:00:00Z'
		}
	});
	expect(writes[0].key).toMatch(/^[0-9a-f-]{36}$/);
	await expect(day('2031-01-03（金）')).toContainText('勤務 9:00〜17:00');
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
	expect(page.url().includes(sato)).toBe(false);
});

test('leave needs a category, and an entry of another week is announced as such', async ({
	page
}) => {
	const { writes, button, notice } = await open(page);
	await page.getByRole('radio', { name: '休暇' }).check();
	await expect(page.getByText('本人とオーナー・管理者だけに表示します')).toBeVisible();
	await fill(page, '休暇', '2031-02-03');
	await button('予定を登録').click();
	await expect(notice).toContainText('表示している週の外の予定です');
	expect(writes[0].body).toMatchObject({ kind: 'leave', leaveCategory: 'paid' });
});

test('a lost registration keeps one key, and an overlap names no other facility', async ({
	page
}) => {
	const { writes, replies, button, notice, proposal } = await open(page);
	await fill(page);
	replies.push('lost');
	await button('予定を登録').click();
	await expect(notice).toContainText('確認できていません');
	await expect(proposal).toContainText('登録の結果が未確認です');
	await expect(button('次の週')).toBeDisabled();
	await button('同じ内容で送り直す').click();
	await expect(notice).toContainText('予定を登録しました');
	expect(writes[1]).toEqual(writes[0]);

	await fill(page);
	replies.push({ status: 409 });
	await button('予定を登録').click();
	await expect(notice).toContainText('別の予定と重なるため、登録できませんでした');
	await expect(proposal).toHaveCount(0);
	expect(writes[2].key).not.toBe(writes[0].key);
});

test('staff see everybody without controls, categories or departed people', async ({ page }) => {
	const own = entry(21, {
		personID: sato,
		kind: 'leave',
		leaveCategory: 'paid',
		revision: undefined
	});
	const colleague = entry(22, {
		personID: manager,
		name: '田中',
		kind: 'leave',
		startsAt: '2031-01-02T13:00:00Z',
		endsAt: '2031-01-02T21:00:00Z',
		revision: undefined
	});
	const { day, button } = await open(page, { role: 'staff', user: sato, shifts: [own, colleague] });
	const thursday = day('2031-01-02（木）');
	await expect(thursday).toContainText('佐藤 自分');
	await expect(thursday).toContainText('有給休暇 9:00〜17:00');
	await expect(thursday).toContainText('休み 22:00〜24:00 （翌日へ続く）');
	await expect(day('2031-01-03（金）')).toContainText('休み 0:00〜6:00 （前日から続く）');
	await expect(day('2031-01-01（水）')).toContainText('今日');
	for (const name of ['変更', '取り消す', '変更の履歴', '内容を確認', '表示名を変更'])
		await expect(button(name)).toHaveCount(0);
	await expect(page.getByText('オーナーと管理者だけが行えます')).toBeVisible();
});

test('weeks start at Japanese midnight and a failed week keeps the shown one', async ({ page }) => {
	const { state, periods, button, week, notice, day } = await open(page, { shifts: [entry(21)] });
	await expect(week).toContainText('2031-01-01（水） から1週間');
	await button('次の週').click();
	await expect(week).toContainText('2031-01-08（水） から1週間');
	await expect(page.getByRole('heading', { name: /から1週間/ })).toBeFocused();
	await button('前の週').click();
	await expect(day('2031-01-02（木）')).toContainText('佐藤');
	expect(periods).toEqual(['2030-12-31T15:00:00Z', '2031-01-07T15:00:00Z', '2030-12-31T15:00:00Z']);
	state.failures.push(503);
	await button('次の週').click();
	await expect(notice).toContainText('取得できませんでした');
	await expect(week).toContainText('2031-01-01（水） から1週間');
	await expect(day('2031-01-02（木）')).toContainText('佐藤');
});

test('a change sends the revision that was shown and a conflict shows the newest entries', async ({
	page
}) => {
	const { state, writes, replies, button, panel, notice, day } = await open(page, {
		shifts: [entry(21, { revision: 4 })]
	});
	await button('変更').click();
	await expect(page.getByRole('heading', { name: '予定の変更' })).toBeFocused();
	const from = page.getByLabel('新しい開始（日本時間）');
	await expect(from).toHaveValue('2031-01-02T09:00');
	await from.fill('2031-01-02T10:00');
	await button('変更を保存').click();
	await expect(notice).toContainText('予定を変更しました');
	expect(writes[0]).toMatchObject({
		method: 'PUT',
		body: {
			expectedRevision: 4,
			startsAt: '2031-01-02T01:00:00Z',
			endsAt: '2031-01-02T08:00:00Z'
		}
	});
	await expect(day('2031-01-02（木）')).toContainText('勤務 10:00〜17:00');

	await button('変更').click();
	replies.push({ status: 409 });
	state.shifts = [entry(21, { startsAt: '2031-01-02T03:00:00Z', revision: 6 })];
	await button('変更を保存').click();
	await expect(notice).toContainText('保存していません');
	await expect(panel).toHaveCount(0);
	await expect(day('2031-01-02（木）')).toContainText('勤務 12:00〜17:00');
});

test('a lost change is settled by the history instead of being sent again', async ({ page }) => {
	const { state, writes, replies, button, panel, notice } = await open(page, {
		shifts: [entry(21)]
	});
	await button('取り消す').click();
	await expect(panel).toContainText('元に戻せません');
	replies.push('lost');
	await button('予定を取り消す').click();
	await expect(notice).toContainText('変更の履歴で確認してください');
	await expect(button('予定を取り消す')).toHaveCount(0);
	// The entry leaves the list, but the way to its history stays.
	state.shifts = [];
	await button('次の週').click();
	const unsettled = page.getByRole('region', { name: '変更か取消の結果が未確認の予定' });
	await expect(unsettled).toContainText('佐藤（2031-01-02 09:00 〜）');
	await expect(unsettled).toContainText('証明になりません');
	state.changes = [
		{ revision: 2, changedBy: manager, changedByName: '田中', cancelled: true },
		{ revision: 1, changedBy: noname, cancelled: false }
	].map((change) => ({
		...change,
		startsAt: '2031-01-02T00:00:00Z',
		endsAt: '2031-01-02T08:00:00Z',
		recordedAt: '2031-01-01T00:30:00.000000Z'
	}));
	await button('この予定の履歴を確認').click();
	await expect(page.getByRole('heading', { name: '変更の履歴' })).toBeFocused();
	await expect(unsettled).toHaveCount(0);
	await expect(panel.getByRole('listitem')).toContainText(['取消：勤務', '登録：勤務']);
	await expect(panel).toContainText('田中');
	await expect(panel).toContainText('名前が未登録（ID末尾 0013）');
	expect(writes).toHaveLength(1);
});

test('entries that began, are over or belong to a former member offer only what works', async ({
	page
}) => {
	const { day, panel } = await open(page, {
		shifts: [
			entry(21, { startsAt: '2030-12-31T23:00:00Z', endsAt: '2031-01-01T00:00:00Z' }),
			entry(22, { startsAt: '2031-01-01T00:00:00Z', endsAt: '2031-01-01T08:00:00Z' }),
			entry(23, { currentMember: false })
		]
	});
	const [over, running] = [0, 1].map((index) =>
		day('2031-01-01（水）').locator('ul > li').nth(index)
	);
	await expect(over.getByRole('button')).toHaveText(['変更の履歴']);
	await expect(running.getByRole('button')).toHaveText(['変更', '取り消す', '変更の履歴']);
	const former = day('2031-01-02（木）');
	await expect(former).toContainText('所属が終了');
	await expect(former.getByRole('button')).toHaveText(['取り消す', '変更の履歴']);
	await running.getByRole('button', { name: '変更', exact: true }).click();
	await expect(panel.getByLabel('新しい開始（日本時間）')).toBeDisabled();
	await expect(panel).toContainText('始まった予定は、開始を変えられません');
});

test('a work name is saved for the revision that was shown', async ({ page }) => {
	const { state, writes, replies, button, notice } = await open(page);
	const members = page.getByRole('region', { name: 'スタッフの表示名' });
	await expect(members).toContainText('利用者には表示されません');
	await members.getByRole('button', { name: '表示名を変更' }).last().click();
	const field = page.getByLabel('表示名（40文字まで）');
	await expect(field).toBeFocused();
	await field.fill('川'.repeat(41));
	await button('表示名を保存').click();
	await expect(notice).toContainText('1〜40文字');
	expect(writes).toEqual([]);
	await field.fill('佐藤');
	await button('表示名を保存').click();
	await expect(notice).toContainText('表示名を保存しました');
	expect(writes[0]).toMatchObject({
		method: 'PUT',
		path: `/members/${noname}/name`,
		body: { expectedRevision: 0, name: '佐藤' }
	});
	// Two people now share a name, so the IDs tell them apart.
	await expect(members).toContainText('佐藤（ID末尾 0012）');
	await expect(members).toContainText('佐藤（ID末尾 0013）');

	await members.getByRole('button', { name: '表示名を変更' }).first().click();
	await field.fill('鈴木');
	replies.push({ status: 409 });
	state.people = people.map((item) =>
		item.personID === manager ? { ...item, name: '高橋', nameRevision: 2 } : item
	);
	await button('表示名を保存').click();
	await expect(notice).toContainText('先に別の人が表示名を変更しています');
	await expect(members).toContainText('高橋');
});

test('leaving a facility or the session clears the personal data', async ({ page }) => {
	const { state, button, notice, week } = await open(page, { two: true, shifts: [entry(21)] });
	const facility = page.getByRole('combobox', { name: '施設', exact: true });
	await facility.selectOption(north);
	await expect(week).toContainText('佐藤');
	await page.getByLabel('開始（日本時間）', { exact: true }).fill('2031-01-05T09:00');
	state.shifts = [];
	await facility.selectOption(south);
	await expect(week).not.toContainText('佐藤');
	await expect(button('内容を確認')).toHaveCount(0);
	await facility.selectOption(north);
	await expect(page.getByLabel('開始（日本時間）', { exact: true })).toHaveValue('');
	state.session = null;
	await button('一覧を更新').click();
	await expect(notice).toContainText('ログインが必要です');
	await expect(page.locator('main')).not.toContainText('田中');
});

test('the shown week keeps its heading until the next one has arrived', async ({ page }) => {
	const { state, button, week, day } = await open(page, { shifts: [entry(21)] });
	await expect(day('2031-01-02（木）')).toContainText('佐藤');
	let release = () => {};
	state.gate = new Promise((resolve) => (release = resolve));
	await button('次の週').click();
	await expect(page.getByText('確認しています…')).toBeVisible();
	await expect(week).toContainText('2031-01-01（水） から1週間');
	await expect(day('2031-01-02（木）')).toContainText('佐藤');
	release();
	await expect(week).toContainText('2031-01-08（水） から1週間');
});

test('people with the same name stay apart even when only one has entries', async ({ page }) => {
	const { state, button, panel, day } = await open(page, { shifts: [entry(21)] });
	state.people = people.map((item) =>
		item.personID === noname ? { ...item, name: '佐藤', nameRevision: 1 } : item
	);
	await button('一覧を更新').click();
	await expect(day('2031-01-02（木）')).toContainText('佐藤（ID末尾 0012）');
	await button('取り消す').click();
	await expect(panel).toContainText('佐藤（ID末尾 0012）');
});

test('a manager who became staff can still read the entries', async ({ page }) => {
	const { state, button, day } = await open(page, { shifts: [entry(21)] });
	state.membersRefused = true;
	await button('次の週').click();
	await button('前の週').click();
	await expect(day('2031-01-02（木）')).toContainText('佐藤');
	await expect(button('変更')).toHaveCount(0);
	await expect(page.getByRole('region', { name: 'スタッフの表示名' })).toHaveCount(0);
	await expect(page.getByText('オーナーと管理者だけが行えます')).toBeVisible();
});

test('a start that passed while the form was open is sent unchanged', async ({ page }) => {
	const { writes, button, panel, notice } = await open(page, {
		shifts: [entry(21, { startsAt: '2031-01-01T00:40:00Z', endsAt: '2031-01-01T08:00:00Z' })]
	});
	await button('変更').click();
	const from = panel.getByLabel('新しい開始（日本時間）');
	await from.fill('2031-01-01T12:00');
	await page.clock.runFor(11 * 60_000);
	await expect(from).toBeDisabled();
	await expect(from).toHaveValue('2031-01-01T09:40');
	await panel.getByLabel('新しい終了（日本時間）').fill('2031-01-01T18:00');
	await button('変更を保存').click();
	await expect(notice).toContainText('予定を変更しました');
	expect(writes[0].body).toMatchObject({
		startsAt: '2031-01-01T00:40:00Z',
		endsAt: '2031-01-01T09:00:00Z'
	});
});

test('an entry that ends while its panel is open says why nothing was sent', async ({ page }) => {
	const { writes, button, notice, panel } = await open(page, {
		shifts: [entry(21, { startsAt: '2031-01-01T00:00:00Z', endsAt: '2031-01-01T00:40:00Z' })]
	});
	await button('取り消す').click();
	await page.clock.runFor(11 * 60_000);
	await button('予定を取り消す').click();
	await expect(notice).toContainText('予定が終わったか');
	await expect(panel).toHaveCount(0);
	expect(writes).toEqual([]);
});

test('history opens over an unsent registration, and a refused cancellation gives its own reason', async ({
	page
}) => {
	const { state, replies, button, notice, panel, proposal } = await open(page, {
		shifts: [entry(21)]
	});
	await fill(page);
	await expect(proposal).toBeVisible();
	await button('変更の履歴').click();
	await expect(panel).toBeVisible();
	await expect(proposal).toHaveCount(0);
	await panel.getByRole('button', { name: '閉じる' }).click();
	await button('取り消す').click();
	replies.push({ status: 409 });
	state.shifts = [entry(21, { revision: 2 })];
	await button('予定を取り消す').click();
	await expect(notice).toContainText('取り消していません');
	await expect(notice).not.toContainText('重なって');
});

test('a retry reports what became of the entry, and a failed reload claims nothing more', async ({
	page
}) => {
	const { state, replies, button, notice, proposal } = await open(page);
	await fill(page);
	replies.push('lost');
	await button('予定を登録').click();
	await expect(notice).toContainText('確認できていません');
	// The person leaves meanwhile. The proposal still names them.
	state.people = [people[0]];
	await button('一覧を更新').click();
	await expect(proposal).toContainText('佐藤');
	await expect(proposal).not.toContainText('名前が未登録');
	replies.push({
		json: entry(40, { startsAt: '2031-01-03T02:00:00Z', endsAt: '2031-01-03T08:00:00Z' })
	});
	await button('同じ内容で送り直す').click();
	await expect(notice).toContainText('その後に期間が変更されています');

	state.people = people;
	await button('一覧を更新').click();
	await fill(page);
	state.failures.push(503);
	await button('予定を登録').click();
	await expect(notice).toContainText('予定を登録しました');
	await expect(notice).toContainText('表示を更新できなかった');
	await expect(notice).not.toContainText('週の外');
});

test('a refused or crowded change keeps the form, and a lost session clears it', async ({
	page
}) => {
	const { state, replies, button, notice, panel } = await open(page, { shifts: [entry(21)] });
	await button('変更').click();
	replies.push({ status: 429 }, { status: 404 }, { status: 401 });
	await button('変更を保存').click();
	await expect(notice).toContainText('操作が集中しています');
	await expect(panel).toBeVisible();
	await button('変更を保存').click();
	await expect(notice).toContainText('権限がありません');
	await expect(panel).toBeVisible();
	state.session = { ...state.session };
	await button('変更を保存').click();
	await expect(notice).toContainText('ログインが必要です');
	await expect(notice).toContainText('結果は確認できていません');
	await expect(panel).toHaveCount(0);
});

test('every change without a reply stays listed until its own history was read', async ({
	page
}) => {
	const { state, replies, button, notice } = await open(page, {
		shifts: [
			entry(21),
			entry(22, { startsAt: '2031-01-03T00:00:00Z', endsAt: '2031-01-03T08:00:00Z' })
		]
	});
	const unsettled = page.getByRole('region', { name: '変更か取消の結果が未確認の予定' });
	const cancel = page.getByRole('button', { name: '取り消す', exact: true });
	// The first entry is tried twice and still appears once.
	for (const index of [0, 1, 0]) {
		await cancel.nth(index).click();
		replies.push('lost');
		await button('予定を取り消す').click();
		await expect(notice).toContainText('取り消せたか確認できていません');
	}
	// A lost work name is not about an entry and must not push one out.
	await button('表示名を変更').first().click();
	await page.getByLabel('表示名（40文字まで）').fill('鈴木');
	replies.push('lost');
	await button('表示名を保存').click();
	await expect(notice).toContainText('表示名を保存できたか確認できていません');
	state.shifts = [];
	await button('一覧を更新').click();
	const items = unsettled.getByRole('listitem');
	await expect(items).toContainText(['2031-01-02 09:00', '2031-01-03 09:00']);
	await items.first().getByRole('button').click();
	await expect(items).toContainText(['2031-01-03 09:00']);
	await items.first().getByRole('button').click();
	await expect(unsettled).toHaveCount(0);
});
