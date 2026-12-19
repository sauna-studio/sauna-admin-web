import { expect, test, type Locator } from '@playwright/test';

const vintage = { background: 'rgb(204, 68, 0)', text: 'rgb(255, 255, 255)' };
const pumpkin = { background: 'rgb(255, 102, 25)', text: 'rgb(31, 34, 38)' };

async function expectPrimaryAction(control: Locator, colors: typeof vintage, hover: boolean) {
	const checkColors = async () => {
		await expect(control).toHaveCSS('opacity', '1');
		await expect(control).toHaveCSS('background-color', colors.background);
		await expect(control).toHaveCSS('color', colors.text);
	};
	await expect(control).toBeVisible();
	await expect(control).toBeEnabled();
	await expect(control).toHaveCSS('text-decoration-line', 'none');
	await checkColors();
	if (!hover) return;

	await control.hover();
	expect(await control.evaluate((node) => node.matches(':hover'))).toBe(true);
	await expect(control).toHaveCSS('text-decoration-line', 'underline');
	await control.evaluate(async (node) => {
		await Promise.all(node.getAnimations().map((transition) => transition.finished));
	});
	await checkColors();
}

test('home actions keep their opaque theme colors on hover', async ({ page, hasTouch }) => {
	await page.goto('/');
	const action = page.getByRole('link', { name: 'Passkeyでログイン', exact: true });
	await expectPrimaryAction(action, vintage, !hasTouch);

	await page.getByRole('button', { name: 'ダークテーマに切り替え' }).click();
	await expectPrimaryAction(action, pumpkin, !hasTouch);
});

test('signed-out login keeps the primary colors without starting authentication', async ({
	page,
	hasTouch
}) => {
	let sessionReads = 0;
	await page.route('**/auth/api/**', async (route) => {
		const request = route.request();
		if (
			request.method() === 'GET' &&
			new URL(request.url()).pathname === '/auth/api/auth/session'
		) {
			sessionReads += 1;
			return route.fulfill({ status: 401 });
		}
		await route.abort();
		throw new Error('Unexpected authentication request');
	});
	await page.goto('/auth');
	await expect(page.getByTestId('session-status')).toHaveText('ログインしていません。');
	const login = page.getByRole('button', { name: 'Passkeyでログイン', exact: true });
	await expectPrimaryAction(login, vintage, !hasTouch);
	expect(sessionReads).toBe(1);
});
