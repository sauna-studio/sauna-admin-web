import { expect, test, type Page } from '@playwright/test';

// Synthetic replies only. The API's own checks are covered in sauna-api.
const id = (n: number) => `aaaaaaaa-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`;
const [north, sauna, stay, dayTent] = [1, 2, 3, 4].map(id);
const api = '/schedule/api/staff/facilities';
// 2031-01-01 is a Wednesday. It is already that day in Japan.
const start = new Date('2030-12-31T15:30:00Z');
type Hours = { opensMinute: number; closesMinute: number };
type Rule = { slotMinutes?: number; checkInMinute?: number; checkOutMinute?: number };
type Request = {
	expectedRevision: number;
	rule?: Rule;
	days?: ({ day: string; status: string } & Partial<Hours>)[];
};
const usual = { opensMinute: 540, closesMinute: 1080 };

async function open(page: Page, { role = 'manager', product = sauna, rule = true } = {}) {
	const kinds = { [sauna]: 'shared_sauna', [stay]: 'overnight_tent', [dayTent]: 'day_tent' };
	const rules: Record<string, Rule> = {
		[sauna]: { slotMinutes: 60 },
		[stay]: { checkInMinute: 900, checkOutMinute: 600 },
		[dayTent]: {}
	};
	const state = {
		facilities: [{ id: north, name: '北の施設', role }],
		rule: (rule ? rules[product] : undefined) as Rule | undefined,
		days: { '2031-01-02': usual, '2031-01-04': usual } as Record<string, Hours>,
		history: [] as object[],
		remaining: 0,
		today: '2031-01-01',
		failures: [] as number[]
	};
	const sent: Request[] = [];
	const replies: (number | 'lost' | 'applied-but-lost')[] = [];
	function record({ rule, days = [] }: Omit<Request, 'expectedRevision'>) {
		const changes = days.map(({ day, status, opensMinute, closesMinute }) => ({
			day,
			previous: state.days[day],
			current: status === 'open' ? { opensMinute, closesMinute } : undefined
		}));
		state.history.unshift({
			revision: state.history.length + 1,
			recordedAt: '2030-12-31T15:30:00.000000Z',
			...(rule && { rule: { previous: state.rule, current: rule } }),
			days: changes
		});
		if (rule) state.rule = rule;
		for (const { day, current } of changes) {
			if (current) state.days[day] = current as Hours;
			else delete state.days[day];
		}
	}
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
			expect(request.headers()['x-sauna-csrf'] === 'c'.repeat(43)).toBe(true);
			const body = request.postDataJSON() as Request;
			sent.push(body);
			const reply = replies.shift();
			if (reply === 'lost') return route.abort();
			if (typeof reply === 'number') return route.fulfill({ status: reply, json: {} });
			if (body.expectedRevision !== state.history.length)
				return route.fulfill({ status: 409, json: {} });
			record(body);
			return reply
				? route.abort()
				: route.fulfill({
						json: { revision: state.history.length, remainingAllocations: state.remaining }
					});
		}
		if (!facility) return route.fulfill({ json: { facilities: state.facilities } });
		const failure = state.failures.shift();
		if (failure) return route.fulfill({ status: failure, json: {} });
		if (!item)
			return route.fulfill({
				json: {
					products: [
						{ id: sauna, name: '共用サウナ棟' },
						{ id: stay, name: '宿泊サイト' },
						{ id: dayTent, name: '日帰りサイト' }
					]
				}
			});
		if (action === 'schedule') {
			const [from, through] = ['from', 'through'].map((name) => url.searchParams.get(name)!);
			return route.fulfill({
				json: {
					kind: kinds[item],
					revision: state.history.length,
					today: state.today,
					rule: item === product ? state.rule : rules[item],
					openDays: Object.entries(state.days)
						.filter(([day]) => from <= day && day <= through)
						.sort()
						.map(([day, hours]) => ({ day, ...hours }))
				}
			});
		}
		const before = Number(url.searchParams.get('before') ?? 1e9);
		const older = (state.history as { revision: number }[]).filter((c) => c.revision < before);
		const next = older.length > 2 ? { next: older[1].revision } : {};
		return route.fulfill({ json: { changes: older.slice(0, 2), ...next } });
	});
	await page.goto('/schedule');
	const button = (name: string) => page.getByRole('button', { name, exact: true });
	const field = (name: string) => page.getByLabel(name, { exact: true });
	const month = page.getByRole('region', { name: /の営業日$/ });
	const view = {
		state,
		sent,
		replies,
		record,
		button,
		field,
		month,
		notice: page.getByRole('status'),
		main: page.getByRole('main'),
		product: page.getByRole('combobox', { name: '商品', exact: true }),
		proposal: page.getByRole('region', { name: 'この内容に変更しますか？' }),
		history: page.getByRole('region', { name: '変更の履歴' }),
		day: (text: string) => month.getByRole('listitem').filter({ hasText: text })
	};
	await view.product.selectOption(product);
	await expect(month).toBeVisible();
	return {
		...view,
		period: async (from: string, through: string) => {
			await field('最初の日').fill(from);
			await field('最後の日').fill(through);
		},
		hours: async (opens: string, closes: string) => {
			await field('開店').fill(opens);
			await field('閉店').fill(closes);
		},
		review: () => button('内容を確認').click(),
		apply: () => button('営業設定を変更').click()
	};
}

test('a manager sets weekends and the rule at once after reviewing the difference', async ({
	page
}) => {
	const view = await open(page);
	const { field, button, proposal, sent, notice, state, history, day } = view;
	await expect(day('2031-01-01（水） 今日')).toContainText('休業');
	await expect(day('2031-01-02（木）')).toContainText('9:00〜18:00');
	await view.period('2031-01-01', '2031-01-12');
	for (const name of ['月', '火', '水', '木', '金']) await field(name).uncheck();
	await view.hours('09:00', '18:00');
	await field('1枠の長さ（分）').fill('９０');
	await view.review();
	await expect(page.getByRole('heading', { name: 'この内容に変更しますか？' })).toBeFocused();
	await expect(button('営業設定を変更')).toHaveAccessibleDescription(
		/北の施設.*共用サウナ棟.*1枠 60分 → 1枠 90分.*3日を変更.*予約、決済は変わりません/
	);
	// Saturday the 4th already has these hours.
	await expect(proposal).toContainText('休業 → 9:00〜18:00（3日）');
	await expect(proposal).toContainText('2031-01-05（日）、2031-01-11（土）、2031-01-12（日）');
	await expect(proposal).not.toContainText('2031-01-04');
	await button('入力に戻る').click();
	await expect(page.getByRole('heading', { name: '営業設定の変更' })).toBeFocused();
	await expect(field('最初の日')).toHaveValue('2031-01-01');
	expect(sent).toEqual([]);
	state.remaining = 3;
	await view.review();
	await view.apply();
	await expect(notice).toContainText(
		'営業設定を変更しました。今後の仮押さえ・予約・割当が3件残っています'
	);
	await expect(notice).toContainText('取り消されていません');
	await expect(notice).toBeFocused();
	expect(sent).toEqual([
		{
			expectedRevision: 0,
			rule: { slotMinutes: 90 },
			days: ['2031-01-05', '2031-01-11', '2031-01-12'].map((day) => ({
				day,
				status: 'open',
				...usual
			}))
		}
	]);
	await expect(day('2031-01-05')).toContainText('9:00〜18:00');
	await expect(history).toContainText('1枠 60分 → 1枠 90分');
	await expect(history).toContainText('2031-01-01 00:30（日本時間）');
	await expect(field('最初の日')).toHaveValue('');
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
	expect(page.url()).not.toContain(sauna);
});

test('days are closed without sending hours, and midnight means the end of the day', async ({
	page
}) => {
	const { period, field, review, apply, sent, notice, day, hours, proposal } = await open(page);
	await period('2031-01-01', '2031-01-31');
	await field('休業にする').check();
	await expect(field('開店')).toHaveCount(0);
	await review();
	await expect(proposal).toContainText('9:00〜18:00 → 休業（2日）');
	await apply();
	await expect(notice).toContainText(
		'変更した日に重なる仮押さえ・予約・割当は見つかりませんでした'
	);
	expect(sent[0]).toEqual({
		expectedRevision: 0,
		days: ['2031-01-02', '2031-01-04'].map((day) => ({ day, status: 'closed' }))
	});
	await period('2031-01-02', '2031-01-02');
	await hours('00:00', '00:00');
	await review();
	await expect(proposal).toContainText('休業 → 0:00〜24:00（1日）');
	await apply();
	await expect(day('2031-01-02')).toContainText('0:00〜24:00');
	expect(sent[1].days).toEqual([
		{ day: '2031-01-02', status: 'open', opensMinute: 0, closesMinute: 1440 }
	]);
});

test('unusable input is explained before anything is sent', async ({ page }) => {
	const { period, review, notice, field, hours, sent, proposal } = await open(page);
	await review();
	await expect(notice).toContainText('変更する内容がありません');
	for (const [from, through, text] of [
		['2031-01-02', '', '両方とも'],
		['2030-12-31', '2031-01-02', '過去の日付'],
		['2031-01-03', '2031-01-02', '最初の日以降'],
		['2031-01-02', '2032-01-03', '366日以内'],
		['2031-01-02', '2031-01-02', '開店と閉店']
	]) {
		await period(from, through);
		await review();
		await expect(notice).toContainText(text);
	}
	await hours('10:00', '10:00');
	await review();
	await expect(notice).toContainText('開店より後');
	await field('木').uncheck();
	await review();
	await expect(notice).toContainText('選んだ曜日');
	await field('木').check();
	await hours('09:00', '18:00');
	await review();
	await expect(notice).toContainText('現在の設定と同じ');
	await field('1枠の長さ（分）').fill('0');
	await review();
	await expect(notice).toContainText('1〜1440');
	await expect(proposal).toHaveCount(0);
	expect(sent).toEqual([]);
});

test('a change by someone else is never overwritten, before or after the review', async ({
	page
}) => {
	const view = await open(page);
	const { record, notice, field, main, sent, period, hours, review, apply, proposal } = view;
	await period('2031-01-06', '2031-01-06');
	await hours('10:00', '12:00');
	record({ rule: { slotMinutes: 30 } });
	await review();
	await expect(notice).toContainText('営業設定は変更していません');
	await expect(proposal).toHaveCount(0);
	await expect(main).toContainText('1枠 30分');
	await expect(field('最初の日')).toHaveValue('2031-01-06');
	// The person never typed a rule, so the old one must not come back.
	await expect(field('1枠の長さ（分）')).toHaveValue('30');
	await review();
	await expect(proposal).not.toContainText('販売規則');
	record({ days: [{ day: '2031-01-06', status: 'open', ...usual }] });
	await apply();
	await expect(notice).toContainText('営業設定は変更していません');
	expect(sent).toHaveLength(1);
	await review();
	await expect(proposal).toContainText('9:00〜18:00 → 10:00〜12:00');
	await apply();
	await expect(notice).toContainText('営業設定を変更しました');
	expect(sent[1]).toEqual({
		expectedRevision: 2,
		days: [{ day: '2031-01-06', status: 'open', opensMinute: 600, closesMinute: 720 }]
	});
});

for (const reply of ['lost', 'applied-but-lost'] as const)
	test(`a reply that was ${reply} is resolved only by reading again`, async ({ page }) => {
		const view = await open(page);
		const { period, field, review, apply, notice, main, replies, product, button, day } = view;
		await period('2031-01-02', '2031-01-02');
		await field('休業にする').check();
		await review();
		replies.push(reply);
		await apply();
		await expect(notice).toContainText('変更できたか確認できていません');
		await expect(product).toBeDisabled();
		await expect(button('内容を確認')).toHaveCount(0);
		await expect(button('次の月')).toBeDisabled();
		await button('営業設定を読み直す').click();
		await expect(notice).toContainText('営業設定を読み直しました');
		await expect(main).not.toContainText('変更の結果が未確認です');
		await expect(day('2031-01-02')).toContainText(reply === 'lost' ? '9:00〜18:00' : '休業');
		expect(view.sent).toHaveLength(1);
	});

test('a refusal is not reported as unconfirmed', async ({ page }) => {
	const { period, field, review, apply, notice, main, replies, button } = await open(page);
	await period('2031-01-02', '2031-01-02');
	await field('休業にする').check();
	for (const [status, text] of [
		[429, '操作が集中しています'],
		[400, '営業設定は変更していません'],
		[404, '操作する権限がありません']
	] as const) {
		if (status !== 400) await review();
		replies.push(status);
		await apply();
		await expect(notice).toContainText(text);
		await expect(notice).not.toContainText('確認できていません');
		if (status === 429) continue;
		await expect(main).not.toContainText('変更の結果が未確認です');
	}
	await expect(button('営業設定を変更')).toBeVisible();
});

test('staff can look through months and history but not change anything', async ({ page }) => {
	const view = await open(page, { role: 'staff' });
	const { state, record, button, main, history, month, day } = view;
	for (const slotMinutes of [30, 45, 90]) record({ rule: { slotMinutes } });
	state.days['2031-02-28'] = usual;
	await button('次の月').click();
	await expect(page.getByRole('heading', { name: '2031年2月の営業日' })).toBeFocused();
	await expect(day('2031-02-28')).toContainText('9:00〜18:00');
	await expect(month.getByRole('listitem')).toHaveCount(28);
	await expect(main).toContainText('オーナーと管理者だけが行えます');
	await expect(button('内容を確認')).toHaveCount(0);
	await expect(history).toContainText('1枠 45分 → 1枠 90分');
	await button('以前の履歴を表示').click();
	await expect(history).toContainText('1枠 60分 → 1枠 30分');
	await expect(page.getByRole('heading', { name: '変更の履歴' })).toBeFocused();
});

test('a day tent gets its first rule together with its first days', async ({ page }) => {
	const view = await open(page, { product: dayTent, rule: false });
	const { main, period, hours, review, apply, sent, notice, field } = view;
	await expect(main).toContainText('未設定');
	await expect(field('1枠の長さ（分）')).toHaveCount(0);
	await period('2031-03-01', '2031-03-31');
	await hours('08:00', '17:00');
	await review();
	await expect(view.proposal).toContainText('（31日）');
	await expect(view.proposal).toContainText('までの毎日');
	await view.proposal.getByText('すべての日付').click();
	await expect(view.proposal).toContainText('2031-03-15（土）');
	await apply();
	await expect(notice).toContainText('営業設定を変更しました');
	expect(sent[0].rule).toEqual({});
	expect(sent[0].days).toHaveLength(31);
});

test('a stay uses its two times, and input never carries over to another product', async ({
	page
}) => {
	const { field, review, proposal, button, product, main } = await open(page, { product: stay });
	await expect(field('チェックイン')).toHaveValue('15:00');
	await field('チェックアウト').fill('00:00');
	await field('最初の日').fill('2031-01-05');
	await field('最後の日').fill('2031-01-05');
	await field('休業にする').check();
	await review();
	await expect(proposal).toContainText(
		'チェックアウト 10:00 → チェックイン 15:00、チェックアウト 0:00'
	);
	await button('入力に戻る').click();
	await product.selectOption(sauna);
	await expect(main).toContainText('1枠 60分');
	await expect(field('1枠の長さ（分）')).toHaveValue('60');
	await expect(field('最初の日')).toHaveValue('');
	await expect(field('営業する')).toBeChecked();
});

test('a date that passes while the page is open is refused, before or after the review', async ({
	page
}) => {
	const view = await open(page);
	const { state, period, field, review, apply, notice, proposal, replies, day, sent } = view;
	await period('2031-01-01', '2031-01-02');
	await field('休業にする').check();
	state.today = '2031-01-02';
	await review();
	await expect(notice).toContainText('過去の日付は変更できません');
	await expect(day('2031-01-02')).toContainText('今日');
	await field('最初の日').fill('2031-01-02');
	await review();
	await expect(proposal).toBeVisible();
	state.today = '2031-01-03';
	replies.push(400);
	await apply();
	await expect(notice).toContainText('営業設定は変更していません。日付が過去に');
	await expect(day('2031-01-03')).toContainText('今日');
	await review();
	await expect(notice).toContainText('過去の日付は変更できません');
	expect(sent).toHaveLength(1);
});

test('only the edited time of a stay is proposed after a conflict', async ({ page }) => {
	const { record, field, review, apply, proposal, notice } = await open(page, { product: stay });
	await field('チェックイン').fill('16:00');
	await review();
	await expect(proposal).toBeVisible();
	record({ rule: { checkInMinute: 900, checkOutMinute: 660 } });
	await apply();
	await expect(notice).toContainText('別の変更がありました');
	await expect(field('チェックイン')).toHaveValue('16:00');
	await expect(field('チェックアウト')).toHaveValue('11:00');
	await review();
	await expect(proposal).toContainText(
		'チェックイン 15:00、チェックアウト 11:00 → チェックイン 16:00、チェックアウト 11:00'
	);
});

test('a half-typed date does not turn into a change of the rule alone', async ({ page }) => {
	const { field, review, notice, proposal } = await open(page);
	await field('1枠の長さ（分）').fill('30');
	await field('最初の日').focus();
	await page.keyboard.type('01');
	await review();
	await expect(notice).toContainText('入力が途中です');
	await expect(proposal).toHaveCount(0);
});

test('a whole year fits, and the outcome stays visible when the next read fails', async ({
	page
}) => {
	const view = await open(page);
	const { period, hours, review, apply, state, notice, sent, record, field, proposal } = view;
	await period('2031-01-01', '2032-01-01');
	await hours('08:00', '20:00');
	await review();
	await expect(proposal).toContainText('休業 → 8:00〜20:00（364日）');
	state.failures.push(503);
	await apply();
	await expect(notice).toContainText('営業設定を変更しました');
	await expect(notice).toContainText('履歴を取得できなかった');
	expect(sent[0].days).toHaveLength(366);
	await field('1枠の長さ（分）').fill('30');
	await review();
	await expect(proposal).toBeVisible();
	record({ rule: { slotMinutes: 45 } });
	state.failures.push(503);
	await apply();
	await expect(notice).toContainText('営業設定は変更していません');
	await expect(notice).toContainText('最新の営業設定を取得できなかった');
});

test('a lost role withdraws the confirmation', async ({ page }) => {
	const { state, period, field, review, button, proposal, main } = await open(page);
	await period('2031-01-02', '2031-01-02');
	await field('休業にする').check();
	await review();
	await expect(proposal).toBeVisible();
	state.facilities = [{ id: north, name: '北の施設', role: 'staff' }];
	await button('一覧を更新').click();
	await expect(main).toContainText('オーナーと管理者だけが行えます');
	await expect(proposal).toHaveCount(0);
	await expect(button('内容を確認')).toHaveCount(0);
});

test('a time that was put back does not undo a later change by someone else', async ({ page }) => {
	const view = await open(page, { product: stay });
	const { record, field, period, review, proposal, notice } = view;
	await field('チェックイン').fill('16:00');
	await field('チェックイン').fill('15:00');
	await period('2031-01-02', '2031-01-02');
	await field('休業にする').check();
	record({ rule: { checkInMinute: 960, checkOutMinute: 600 } });
	await review();
	await expect(notice).toContainText('別の変更がありました');
	await expect(field('チェックイン')).toHaveValue('16:00');
	await review();
	await expect(proposal).toContainText('9:00〜18:00 → 休業（1日）');
	await expect(proposal).not.toContainText('チェックイン');
});
