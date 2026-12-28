<script lang="ts">
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { amount } from '#lib/prices/money.js';
	import Differences from '#lib/products/differences.svelte';
	import { ProductSettings } from '#lib/products/settings.svelte.js';
	import {
		conditionFields,
		conditionLabels,
		displayConditions,
		displayPublication
	} from '#lib/products/values.js';
	import { focus, settle } from '#lib/staff/focus.js';
	import { displayTime, kindLabels, productName } from '#lib/staff/labels.js';
	import ProductSelect from '#lib/staff/product-select.svelte';
	import StaffShell from '#lib/staff/staff-shell.svelte';

	const view = new ProductSettings();
	onMount(() => view.mount());
	const act = (work: Promise<void>, ...rest: string[]) => settle(view, work, ...rest);
	async function propose(event: SubmitEvent) {
		event.preventDefault();
		await focus(view.propose() ? 'proposal' : 'notice');
	}
</script>

<svelte:head>
	<title>商品の設定 | Sauna Studio</title><meta name="robots" content="noindex, nofollow" />
</svelte:head>
<StaffShell
	{view}
	title="商品の設定"
	description="商品名、利用条件、公開状態を設定します。変更前の仮押さえ、予約、決済は変わりません。"
>
	{#if view.facility}
		<ProductSelect {view} />
		{#if !view.canChange}
			<p class="text-sm leading-6">商品の設定の変更は、施設のオーナーと管理者だけが行えます。</p>
		{/if}

		{#if view.shown}
			{@const { product, settings, changes, next } = view.shown}
			<section class="rounded-xl border p-5" aria-labelledby="current">
				<h2 id="current" class="text-xl font-semibold wrap-anywhere">
					{productName(product, view.products)}
				</h2>
				<dl class="mt-4 grid grid-cols-[auto_1fr] gap-x-5 gap-y-2">
					<dt>種別</dt>
					<dd class="min-w-0">{kindLabels[settings.kind]}</dd>
					<dt>公開状態</dt>
					<dd class="min-w-0 font-semibold">{displayPublication(settings)}</dd>
					<dt>利用条件</dt>
					<dd class="min-w-0">{displayConditions(settings.conditions)}</dd>
					<dt>単価</dt>
					<dd class="min-w-0 wrap-anywhere tabular-nums">
						{amount(settings.sale.unitPriceMinor, settings.currency)}
					</dd>
				</dl>
				<p class="mt-4 text-sm leading-6">
					単価は<a class="underline" href={resolve('/prices')}>商品の単価</a>、営業日は<a
						class="underline"
						href={resolve('/schedule')}
					>
						営業日と販売規則
					</a>で変更できます。営業日が未設定の商品は、公開しても予約できません。
				</p>
				{#if settings.matchesHistory === false}
					<p class="mt-3 rounded-lg bg-secondary p-4 text-sm leading-6">
						最後の履歴の後に、記録のない変更があります。履歴の設定とは一致しません。
					</p>
				{/if}
				{#if view.uncertain}
					<div class="mt-5 rounded-lg bg-secondary p-4">
						<p class="text-sm leading-6">
							変更の結果が未確認です。表示している設定は古い場合があります。
						</p>
						<Button class="mt-4 min-h-11" disabled={view.busy} onclick={() => act(view.refresh())}>
							商品の設定を読み直す
						</Button>
					</div>
				{/if}
			</section>

			{#if view.proposal}
				{@const { request, values } = view.proposal}
				<section class="rounded-xl border p-5" aria-labelledby="proposal">
					<h2 id="proposal" tabindex="-1" class="text-xl font-semibold">
						この内容に変更しますか？
					</h2>
					<p id="proposal-target" class="mt-4 wrap-anywhere">
						<strong>{view.facility.name}</strong> の
						<strong>{productName(product, view.products)}</strong>
					</p>
					<div class="mt-4">
						<Differences id="proposal-terms" previous={settings} current={values} />
					</div>
					<div id="proposal-effects" class="mt-5 grid gap-3 text-sm leading-6">
						{#if request.published}
							<p>
								公開すると、顧客が見られるようになります。現在の単価は<strong>
									{amount(settings.sale.unitPriceMinor, settings.currency)}
								</strong>です。
							</p>
							{#if settings.sale.unitPriceMinor === '0'}
								<p class="font-semibold">
									合計が0円の予約は決済を始められないため、確定できません。
								</p>
							{/if}
						{/if}
						{#if request.conditions && settings.kind === 'private_sauna'}
							<p class="font-semibold">
								定員は、設備の席数と自動では照合されません。席数を超えていないことを確認してください。
							</p>
						{/if}
						<p>
							{#if request.published === false}非公開にすると、新しい見積もりと仮押さえができなくなります。{/if}
							変更前の仮押さえ、予約、決済は変わらず、自動で取り消されることもありません。
						</p>
					</div>
					<div class="mt-5 flex flex-wrap gap-3">
						<Button
							variant="outline"
							class="min-h-11"
							disabled={view.busy}
							onclick={() => {
								view.withdraw();
								void focus('edit');
							}}
						>
							入力に戻る
						</Button>
						<Button
							class="min-h-11"
							disabled={view.busy}
							aria-describedby="proposal-target proposal-terms proposal-effects"
							onclick={() => act(view.change())}
						>
							商品の設定を変更
						</Button>
					</div>
				</section>
			{:else if view.canChange && !view.uncertain}
				<form
					class="grid gap-6 rounded-xl border p-5"
					aria-labelledby="edit"
					novalidate
					onsubmit={propose}
				>
					<h2 id="edit" tabindex="-1" class="text-xl font-semibold">商品の設定の変更</h2>
					<label class="grid gap-2 text-sm font-semibold">
						商品名
						<Input
							class="min-h-11 font-normal"
							autocomplete="off"
							disabled={view.busy}
							bind:value={view.name}
						/>
					</label>
					<fieldset class="grid gap-3" disabled={view.busy}>
						<legend class="mb-3 font-semibold">利用条件</legend>
						<div class="grid gap-3 sm:grid-cols-2">
							{#each conditionFields(settings.kind) as field (field)}
								<label class="grid gap-2 text-sm font-semibold">
									{conditionLabels[field]}
									<Input
										class="min-h-11 font-normal"
										inputmode="numeric"
										autocomplete="off"
										maxlength={10}
										value={view.conditions[field]}
										oninput={(event) => view.editConditions({ [field]: event.currentTarget.value })}
									/>
								</label>
							{/each}
						</div>
					</fieldset>
					<div
						role="radiogroup"
						aria-label="公開状態"
						class="flex flex-wrap items-center gap-x-5 gap-y-1"
					>
						<span class="font-semibold">公開状態</span>
						{#each [{ value: true, label: '公開' }, { value: false, label: '非公開' }] as option (option.label)}
							<label class="inline-flex min-h-11 items-center gap-2">
								<input
									type="radio"
									name="published"
									class="size-5 accent-primary"
									disabled={view.busy}
									checked={view.published === option.value}
									onchange={() => (view.published = option.value)}
								/>{option.label}
							</label>
						{/each}
					</div>
					<div class="flex flex-wrap gap-3">
						<Button type="submit" class="min-h-11" disabled={view.busy}>内容を確認</Button>
						<Button
							variant="outline"
							class="min-h-11"
							disabled={view.busy}
							onclick={() => {
								view.discard();
								void focus('edit');
							}}
						>
							入力を取り消す
						</Button>
					</div>
				</form>
			{/if}

			<section aria-labelledby="history">
				<h2 id="history" tabindex="-1" class="text-xl font-semibold">変更の履歴</h2>
				{#if !changes.length}
					<p class="mt-4 rounded-xl border p-5">
						記録された変更はありません。記録を始める前の変更は分かりません。
					</p>
				{/if}
				<ol class="mt-4 grid gap-3">
					{#each changes as change (change.revision)}
						<li class="rounded-xl border p-5">
							<p class="mb-3 text-sm text-muted-foreground">
								{displayTime(change.recordedAt)}（日本時間）
							</p>
							<Differences previous={change.previous} current={change.current} />
							{#if !change.followsPrevious}
								<p class="mt-3 text-sm">この変更の前に、記録のない変更があります。</p>
							{/if}
						</li>
					{/each}
				</ol>
				{#if next}
					<Button
						id="more-changes"
						variant="outline"
						class="mt-4 min-h-11"
						disabled={view.busy}
						onclick={() => act(view.more(), 'more-changes', 'history')}
					>
						以前の履歴を表示
					</Button>
				{/if}
			</section>
		{/if}
	{/if}
</StaffShell>
