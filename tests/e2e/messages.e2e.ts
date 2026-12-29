import { expect, test, type Page } from '@playwright/test';

// Synthetic replies only. The API's own checks are covered in sauna-api.
const id = (n: number) => `aaaaaaaa-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`;
const [north, south, me, sato, first, second] = [1, 2, 11, 12, 21, 22].map(id);
const api = '/messages/api/staff/facilities';
const start = new Date('2031-01-01T00:30:00Z');
type Message = { from: 'customer' | 'facility'; text: string; by?: string; name?: string };
type Booking = {
	product: string;
	status?: string;
	handled?: number;
	at: string;
	messages: Message[];
};
type Reply = number | 'lost' | 'saved but lost';

const question = (text: string): Message => ({ from: 'customer', text });

async function open(page: Page, bookings: Record<string, Booking>, change: { two?: boolean } = {}) {
	const state = {
		session: {
			userID: me,
			expiresAtUnixSeconds: start.getTime() / 1000 + 3600,
			csrfToken: 'c'.repeat(43)
		} as object | null,
		bookings,
		failures: [] as number[]
	};
	const writes: { path: string; key?: string; body: { seenNumber: number; text?: string } }[] = [];
	const replies: Reply[] = [];
	const reads: string[] = [];
	const saved = new Map<string, number>();
	const show = (reservationID: string) => {
		const booking = state.bookings[reservationID];
		const asked = booking.messages.findLastIndex(({ from }) => from === 'customer') + 1;
		return {
			reservationID,
			status: booking.status ?? 'confirmed',
			products: [booking.product],
			startsAt: '2031-01-05T00:00:00.000000Z',
			endsAt: '2031-01-05T02:00:00.000000Z',
			lastNumber: booking.messages.length,
			...(booking.messages.length ? { lastMessageAt: booking.at } : {}),
			waiting: asked > (booking.handled ?? 0)
		};
	};
	await page.clock.install({ time: start });
	await page.route('**/auth/api/**', (route) =>
		state.session
			? route.fulfill({ json: state.session })
			: route.fulfill({ status: 401, json: {} })
	);
	await page.route('**' + api + '**', (route) => {
		const request = route.request();
		const url = new URL(request.url());
		if (!state.session) return route.fulfill({ status: 401, json: {} });
		const [, facility, resource, target, , action] = url.pathname.slice(api.length).split('/');
		if (!facility)
			return route.fulfill({
				json: {
					facilities: [
						{ id: north, name: '北の施設', role: 'staff' },
						...(change.two ? [{ id: south, name: '南の施設', role: 'staff' }] : [])
					]
				}
			});
		if (request.method() === 'POST') {
			expect(request.headers()['x-sauna-csrf'] === 'c'.repeat(43)).toBe(true);
			const body = request.postDataJSON() as { seenNumber: number; text?: string };
			const key = request.headers()['idempotency-key'];
			writes.push({ path: action ?? 'reply', key, body });
			const reply = replies.shift();
			if (typeof reply === 'number') return route.fulfill({ status: reply, json: {} });
			if (reply === 'lost') return route.abort();
			const booking = state.bookings[target];
			const handle = () => (booking.handled = Math.max(booking.handled ?? 0, body.seenNumber));
			if (action) {
				handle();
				return route.fulfill({ json: show(target) });
			}
			if (!saved.has(key)) {
				booking.messages.push({ from: 'facility', text: body.text!, by: me, name: '田中' });
				saved.set(key, booking.messages.length);
				handle();
			}
			return reply ? route.abort() : route.fulfill({ json: { number: saved.get(key) } });
		}
		reads.push(url.pathname.slice(api.length).replace('/' + north, '') + url.search);
		const failure = state.failures.shift();
		if (failure) return route.fulfill({ status: failure, json: {} });
		if (resource === 'conversations') {
			const found = Object.keys(facility === north ? state.bookings : {})
				.map(show)
				.filter(({ lastNumber, waiting }) =>
					url.searchParams.get('waiting') === 'true' ? waiting : lastNumber
				)
				.sort((a, b) => (a.lastMessageAt! < b.lastMessageAt! ? 1 : -1));
			const from =
				found.findIndex((item) => item.reservationID === url.searchParams.get('after')) + 1;
			const conversations = found.slice(from, from + 20);
			const last = conversations.at(-1);
			return route.fulfill({
				json: {
					conversations,
					...(found.length > from + 20
						? { next: { after: last!.reservationID, afterMessageAt: last!.lastMessageAt } }
						: {})
				}
			});
		}
		if (!state.bookings[target]) return route.fulfill({ status: 404, json: {} });
		const all = state.bookings[target].messages.map(({ from, text, by, name }, index) => ({
			number: index + 1,
			from,
			text,
			sentAt: '2031-01-01T00:20:00.123456Z',
			...(by ? { senderID: by } : {}),
			...(name ? { senderName: name } : {})
		}));
		const [before, after] = ['before', 'after'].map((name) => url.searchParams.get(name));
		const found =
			after !== null
				? all.filter(({ number }) => number > Number(after))
				: all.filter(({ number }) => before === null || number < Number(before)).toReversed();
		return route.fulfill({
			json: { conversation: show(target), messages: found.slice(0, 50), more: found.length > 50 }
		});
	});
	await page.goto('/messages');
	const button = (name: string | RegExp) =>
		page.getByRole('button', { name, exact: typeof name === 'string' });
	return {
		state,
		writes,
		replies,
		reads,
		button,
		notice: page.locator('#notice'),
		news: page.getByRole('status', { name: '新着の確認' }),
		list: page.getByRole('region', { name: '会話の一覧' }),
		panel: page.getByRole('region', { name: /サウナ|テント/ }),
		field: page.getByLabel('返信（1000文字まで）'),
		messages: page.getByRole('list', { name: 'メッセージ' }).getByRole('listitem')
	};
}

const two = (): Record<string, Booking> => ({
	[first]: {
		product: '朝のサウナ',
		at: '2031-01-01T00:20:00.000001Z',
		messages: [
			question('タオルはありますか？'),
			{ from: 'facility', text: 'あります。', by: sato, name: '佐藤' },
			question('https://example.invalid\n<b>ありがとう</b>')
		],
		handled: 1
	},
	[second]: {
		product: '川辺のテント',
		status: 'cancelled',
		at: '2031-01-01T00:10:00.000000Z',
		messages: [question('了解です')],
		handled: 1
	}
});

test('staff see what waits, answer as the facility and learn who answered before', async ({
	page
}) => {
	const { writes, button, notice, list, panel, field, messages } = await open(page, two());
	await expect(list.getByRole('listitem')).toHaveCount(1);
	await expect(list.getByRole('listitem')).toContainText('朝のサウナ');
	await expect(button('返信待ち')).toHaveAttribute('aria-pressed', 'true');
	await button('すべて').click();
	await expect(list.getByRole('listitem')).toHaveCount(2);
	await expect(list.getByRole('listitem').nth(1)).toContainText('取消済み');
	await button(/朝のサウナ/).click();
	await expect(page.getByRole('heading', { name: '朝のサウナ' })).toBeFocused();
	await expect(messages).toContainText(['利用者', '佐藤', '利用者']);
	await expect(messages.last()).toContainText('<b>ありがとう</b>');
	await expect(panel.getByRole('link')).toHaveCount(0);
	await expect(panel).toContainText('この表示だけで来店を案内しないでください');
	await expect(panel).toContainText('利用者には「施設」からの返信と表示します');
	await field.fill(' お待ちしています。 ');
	await button('返信する').click();
	await expect(notice).toHaveText('返信しました。');
	await expect(notice).toBeFocused();
	expect(writes).toHaveLength(1);
	expect(writes[0].body).toEqual({ seenNumber: 3, text: 'お待ちしています。' });
	expect(writes[0].key).toMatch(/^[0-9a-f-]{36}$/);
	await expect(messages.last()).toContainText('田中 自分');
	await expect(button('返信不要にする')).toHaveCount(0);
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
	expect(await page.evaluate(() => localStorage.length)).toBe(0);
	expect(page.url().includes(first)).toBe(false);
	await button('一覧に戻る').click();
	await expect(page.getByRole('heading', { name: '会話の一覧' })).toBeFocused();
});

test('a message that arrives while staff write keeps waiting', async ({ page }) => {
	const { state, writes, button, notice, news, field, messages, panel } = await open(page, two());
	await button(/朝のサウナ/).click();
	await field.fill('書いている途中');
	state.bookings[first].messages.push(question('やはり2枚お願いします'));
	await button('返信する').click();
	await expect(notice).toContainText('返信待ちのままです');
	expect(writes[0].body.seenNumber).toBe(3);
	await expect(panel).toContainText('返信待ち');
	await expect(messages).toHaveCount(5);
	await field.fill('2枚ご用意します');
	state.bookings[first].messages.push(question('タオルは不要です'));
	await page.clock.runFor(60_000);
	await expect(news).toHaveText('新しいメッセージが届きました。');
	await expect(messages).toHaveCount(6);
	await expect(field).toHaveValue('2枚ご用意します');
	await expect(field).toBeFocused();
	// It arrived by itself, so the writer may not have noticed it.
	await expect(panel).toContainText('新しいメッセージが1件届いています');
	await button('返信する').click();
	await expect(notice).toContainText('返信待ちのままです');
	expect(writes[1].body.seenNumber).toBe(5);

	state.bookings[first].messages.push(question('以上です'));
	await field.fill('承知しました');
	await page.clock.runFor(60_000);
	await button('読んだので、あわせて返信する').click();
	await expect(field).toBeFocused();
	await button('返信する').click();
	await expect(notice).toHaveText('返信しました。');
	expect(writes[2].body.seenNumber).toBe(8);

	// Whoever starts to write after a message arrived has it in view.
	state.bookings[first].messages.push(question('最後に一つ'));
	await page.clock.runFor(60_000);
	await expect(panel).toContainText('1件届いています');
	await field.fill('どうぞ');
	await expect(panel).not.toContainText('届いています');
	await button('返信する').click();
	await expect(notice).toHaveText('返信しました。');
	expect(writes[3].body.seenNumber).toBe(10);
});

test('a lost reply is repeated with the same terms and locks everything else', async ({ page }) => {
	const { state, writes, replies, button, notice, field, messages } = await open(page, two(), {
		two: true
	});
	const facility = page.getByRole('combobox', { name: '施設', exact: true });
	await facility.selectOption(north);
	await button(/朝のサウナ/).click();
	await field.fill('はい');
	replies.push('saved but lost', 429);
	await button('返信する').click();
	await expect(notice).toContainText('返信できたか確認できていません');
	await expect(field).toHaveAttribute('readonly', '');
	for (const name of ['一覧に戻る', '返信不要にする']) await expect(button(name)).toBeDisabled();
	await expect(facility).toBeDisabled();
	state.bookings[first].messages.push(question('まだですか？'));
	await page.clock.runFor(60_000);
	await expect(messages).toHaveCount(5);
	await button('同じ内容で送り直す').click();
	await expect(notice).toContainText('操作が集中しています');
	await button('同じ内容で送り直す').click();
	await expect(notice).toContainText('返信待ちのままです');
	expect(writes[1]).toEqual(writes[0]);
	expect(writes[2]).toEqual(writes[0]);
	await expect(messages).toHaveCount(5);
	await expect(field).toHaveValue('');

	await field.fill('もう一度');
	replies.push('lost');
	await button('返信する').click();
	// The unknown result stays until the conversation was really read again.
	state.failures.push(503, 503);
	await button('送り直さずに会話を確認').click();
	await expect(notice).toContainText('情報を取得できませんでした');
	await expect(field).toHaveValue('もう一度');
	await button('送り直さずに会話を確認').click();
	await expect(notice).toContainText('届いているかを、会話で確認してください');
	await expect(button('一覧に戻る')).toBeEnabled();
	expect(writes[3].key).not.toBe(writes[0].key);
});

test('thanks need no reply, and a newer message keeps the conversation waiting', async ({
	page
}) => {
	const { state, writes, replies, button, notice, list } = await open(page, two());
	await button(/朝のサウナ/).click();
	replies.push('lost');
	await button('返信不要にする').click();
	await expect(notice).toContainText('もう一度押しても問題ありません');
	state.bookings[first].messages.push(question('もう一つ質問です'));
	await button('返信不要にする').click();
	await expect(notice).toContainText('返信待ちのままです');
	await button('返信不要にする').click();
	await expect(notice).toContainText('利用者には表示されません');
	expect(writes.map(({ path, key, body }) => [path, key, body])).toEqual(
		[3, 3, 4].map((seenNumber) => ['dismiss', undefined, { seenNumber }])
	);
	await button('一覧に戻る').click();
	await expect(list).toContainText('返信待ちの会話はありません');
});

test('the facility can write first by booking ID', async ({ page }) => {
	const bookings = two();
	bookings[id(23)] = { product: '夜のサウナ', at: '2031-01-01T00:25:00.000000Z', messages: [] };
	const { state, writes, button, notice, panel, field, messages, list } = await open(
		page,
		bookings
	);
	const input = page.getByLabel('予約ID', { exact: true });
	const go = page.getByRole('button', { name: '会話を開く', exact: true });
	await input.fill('abc');
	await go.click();
	await expect(notice).toContainText('予約IDを確認してください');
	await input.fill(id(99));
	await go.click();
	await expect(notice).toContainText('この予約の会話を開けません');
	// One unknown ID must not close the facility.
	await expect(list).toBeVisible();
	await input.fill(' ' + id(23) + ' ');
	await go.click();
	await expect(panel).toContainText('まだメッセージはありません');
	await expect(button('返信不要にする')).toHaveCount(0);
	await field.fill('川の増水のため、施設を閉めます。');
	await button('返信する').click();
	await expect(messages).toHaveCount(1);
	expect(writes[0].body.seenNumber).toBe(0);
	expect(state.bookings[id(23)].messages).toHaveLength(1);
});

test('drafts stay with their conversation until the facility or the session changes', async ({
	page
}) => {
	const { state, button, field, notice, list } = await open(page, two(), { two: true });
	const facility = page.getByRole('combobox', { name: '施設', exact: true });
	await facility.selectOption(north);
	await button('すべて').click();
	await button(/朝のサウナ/).click();
	await field.fill('サウナの返信');
	await button('一覧に戻る').click();
	await button(/川辺のテント/).click();
	await expect(field).toHaveValue('');
	await button('一覧に戻る').click();
	await button(/朝のサウナ/).click();
	await expect(field).toHaveValue('サウナの返信');
	await facility.selectOption(south);
	await expect(list).toContainText('会話');
	await facility.selectOption(north);
	await button(/朝のサウナ/).click();
	await expect(field).toHaveValue('');
	state.session = null;
	await page.clock.runFor(60_000);
	await expect(notice).toContainText('ログインが必要です');
	await expect(page.locator('main')).not.toContainText('タオル');
});

test('long lists and long conversations continue without gaps', async ({ page }) => {
	const bookings = Object.fromEntries(
		Array.from({ length: 25 }, (_, index) => [
			id(30 + index),
			{
				product: `サウナ${index + 1}`,
				at: `2031-01-01T00:${String(59 - index).padStart(2, '0')}:00.000000Z`,
				messages: Array.from({ length: index ? 1 : 60 }, (_, n) => question(`通${n + 1}`))
			}
		])
	);
	const { state, button, list, messages, news } = await open(page, bookings);
	const items = list.getByRole('listitem');
	await expect(items).toHaveCount(20);
	await button('続きを表示').click();
	await expect(items).toHaveCount(25);
	await expect(button('続きを表示')).toHaveCount(0);
	await page.clock.runFor(60_000);
	await expect(items).toHaveCount(25);
	await expect(news).toHaveText('');
	const last = state.bookings[id(54)];
	last.messages.push(question('急ぎです'));
	last.at = '2031-01-01T01:30:00.000000Z';
	await page.clock.runFor(60_000);
	await expect(news).toContainText('「一覧を更新」を押すと表示します');
	await expect(items).toHaveCount(25);
	await button('一覧を更新').click();
	await expect(items).toHaveCount(20);
	await expect(items.first()).toContainText('サウナ25');
	await expect(news).toHaveText('');
	await button(/^サウナ1、/).click();
	await expect(messages).toHaveCount(50);
	await button('以前のメッセージを表示').click();
	await expect(messages).toHaveCount(60);
	await expect(messages.first()).toContainText('通1');
	state.failures.push(503);
	await page.clock.runFor(60_000);
	await expect(news).toContainText('最新の状態を確認できていません');
	await page.clock.runFor(60_000);
	await expect(news).toHaveText('');
	await expect(messages).toHaveCount(60);
});

test('a refused reply stays editable, and lost access while uncertain says so', async ({
	page
}) => {
	const { state, writes, replies, button, notice, field } = await open(page, two());
	await button(/朝のサウナ/).click();
	await field.fill('はい');
	for (const code of [400, 409, 429]) {
		replies.push(code);
		await button('返信する').click();
		await expect(notice).toContainText(code === 429 ? '操作が集中しています' : '返信していません');
		await expect(field).toHaveValue('はい');
		await expect(field).not.toHaveAttribute('readonly');
	}
	replies.push('lost');
	await button('返信する').click();
	await expect(notice).toContainText('返信できたか確認できていません');
	// Each refusal proved that nothing was saved, so every attempt was a new one.
	expect(new Set(writes.map(({ key }) => key)).size).toBe(4);
	state.session = null;
	await button('同じ内容で送り直す').click();
	await expect(notice).toContainText('ログインが必要です');
	await expect(notice).toContainText('送信した操作の結果は確認できていません');
	await expect(field).toHaveCount(0);
});

test('an action replaces a check that is still running', async ({ page }) => {
	const { state, button, notice, field, messages } = await open(page, two());
	await button(/朝のサウナ/).click();
	await field.fill('はい');
	let checking = false;
	await page.route('**/messages?after=3', () => void (checking = true), { times: 1 });
	await page.clock.runFor(60_000);
	await expect.poll(() => checking).toBe(true);
	state.bookings[first].messages.push(question('追加です'));
	await button('返信する').click();
	await expect(notice).toContainText('返信待ちのままです');
	// Neither the question nor the reply is missing or repeated.
	await expect(messages).toHaveCount(5);
	await page.clock.runFor(60_000);
	await expect(messages).toHaveCount(5);
});

test('reading again does not count as noticing a new message while a draft is open', async ({
	page
}) => {
	const { state, writes, button, notice, field, panel, messages } = await open(page, two());
	await button(/朝のサウナ/).click();
	await field.fill('下書き');
	state.bookings[first].messages.push(question('更新で見える質問'));
	await button('一覧を更新').click();
	await expect(messages).toHaveCount(4);
	await expect(field).toHaveValue('下書き');
	await expect(panel).toContainText('1件届いています');
	state.bookings[first].messages.push(question('離れている間の質問'));
	await button('一覧に戻る').click();
	await button(/朝のサウナ/).click();
	await expect(field).toHaveValue('下書き');
	await expect(panel).toContainText('2件届いています');
	await button('返信する').click();
	await expect(notice).toContainText('返信待ちのままです');
	expect(writes[0].body.seenNumber).toBe(3);
});

test('a confirmation survives a check that was already running', async ({ page }) => {
	const { state, writes, button, notice, field, panel, news } = await open(page, two());
	await button(/朝のサウナ/).click();
	await field.fill('下書き');
	state.bookings[first].messages.push(question('質問'));
	await page.clock.runFor(60_000);
	await expect(panel).toContainText('1件届いています');
	let release = () => {};
	const held = new Promise<void>((resolve) => (release = resolve));
	let checking = false;
	await page.route(
		'**/messages?after=4',
		async (route) => {
			checking = true;
			await held;
			await route.fallback();
		},
		{ times: 1 }
	);
	await page.clock.runFor(60_000);
	await expect.poll(() => checking).toBe(true);
	await button('読んだので、あわせて返信する').click();
	const checked = page.waitForResponse('**/messages?after=4');
	release();
	await checked;
	await expect(news).toHaveText('');
	await expect(panel).not.toContainText('届いています');
	await button('返信する').click();
	await expect(notice).toHaveText('返信しました。');
	expect(writes[0].body.seenNumber).toBe(4);
});
