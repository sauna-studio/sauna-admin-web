<script lang="ts">
	import { onMount } from 'svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { amount } from '#lib/prices/money.js';
	import { Prices } from '#lib/prices/prices.svelte.js';
	import { focus, settle } from '#lib/staff/focus.js';
	import { displayTime } from '#lib/staff/labels.js';
	import StaffShell from '#lib/staff/staff-shell.svelte';

	const view = new Prices();
	onMount(() => view.mount());
	const act = (work: Promise<void>, ...rest: string[]) => settle(view, work, ...rest);
	const locked = $derived(view.busy || view.uncertain);
	// Names need not be unique within a facility.
	const productName = (item: { id: string; name: string }) =>
		view.products.some((other) => other.id !== item.id && other.name === item.name)
			? `${item.name}（ID末尾 ${item.id.slice(-4)}）`
			: item.name;
	async function propose(event: SubmitEvent) {
		event.preventDefault();
		await focus(view.propose() ? 'proposal' : 'notice');
	}
</script>

<svelte:head>
	<title>商品の単価 | Sauna Studio</title><meta name="robots" content="noindex, nofollow" />
</svelte:head>
<StaffShell
	{view}
	title="商品の単価"
	description="単価の変更は、変更した後の見積もりから使います。変更前の仮押さえ、予約、決済の価格は変わりません。"
>
	{#if view.facility}
		{#if !view.products.length}
			<p class="rounded-xl border p-5">この施設には商品がありません。</p>
		{:else}
			<label class="grid gap-2 text-sm font-semibold">
				商品
				<select
					id="product"
					class="min-h-11 w-full rounded-md border border-input bg-transparent px-2.5 text-base font-normal disabled:opacity-50"
					value={view.chosen}
					disabled={locked}
					onchange={(event) => act(view.open(event.currentTarget.value), 'product')}
				>
					<option value="" disabled>商品を選んでください</option>
					{#each view.products as item (item.id)}
						<option value={item.id}>{productName(item)}</option>
					{/each}
				</select>
			</label>
			{#if view.products.length === 100}
				<p class="text-sm">商品は100件まで表示します。ほかにもある場合は、ここでは選べません。</p>
			{/if}
		{/if}
		{#if !view.canChange}
			<p class="text-sm leading-6">単価の変更は、施設のオーナーと管理者だけが行えます。</p>
		{/if}

		{#if view.shown}
			{@const { product, price, changes, next } = view.shown}
			<section class="rounded-xl border p-5" aria-labelledby="current">
				<h2 id="current" class="text-xl font-semibold wrap-anywhere">{productName(product)}</h2>
				<p class="mt-3">
					現在の単価
					<strong class="ml-2 text-2xl wrap-anywhere tabular-nums">
						{amount(price.unitPriceMinor, price.currency)}
					</strong>
				</p>
				{#if price.matchesHistory === false}
					<p class="mt-3 rounded-lg bg-secondary p-4 text-sm leading-6">
						最後の履歴の後に、記録のない変更があります。履歴の単価とは一致しません。
					</p>
				{/if}

				{#if view.uncertain}
					<div class="mt-5 rounded-lg bg-secondary p-4">
						<p class="text-sm leading-6">
							変更の結果が未確認です。表示している単価は古い場合があります。
						</p>
						<Button class="mt-4 min-h-11" disabled={view.busy} onclick={() => act(view.refresh())}>
							単価を読み直す
						</Button>
					</div>
				{:else if view.proposal !== null}
					<div class="mt-5 border-t pt-5">
						<h3 id="proposal" tabindex="-1" class="text-lg font-semibold">
							この単価に変更しますか？
						</h3>
						<dl class="mt-4 grid grid-cols-[auto_1fr] gap-x-5 gap-y-2" id="proposal-terms">
							<dt>施設</dt>
							<dd class="min-w-0 font-semibold wrap-anywhere">{view.facility.name}</dd>
							<dt>商品</dt>
							<dd class="min-w-0 font-semibold wrap-anywhere">{productName(product)}</dd>
							<dt>変更前</dt>
							<dd class="min-w-0 wrap-anywhere tabular-nums">
								{amount(price.unitPriceMinor, price.currency)}
							</dd>
							<dt>変更後</dt>
							<dd class="min-w-0 font-semibold wrap-anywhere tabular-nums">
								{amount(view.proposal, price.currency)}
							</dd>
						</dl>
						<div id="proposal-effects">
							{#if view.proposal === '0'}
								<p class="mt-4 font-semibold">
									合計が0円の予約は決済を始められないため、確定できません。この商品だけを予約した利用者は、予約を完了できなくなります。
								</p>
							{/if}
							<p class="mt-4 text-sm leading-6">
								変更前の仮押さえ、予約、決済の価格は変わりません。この商品を含む見積もりは作り直しになります。申し込みの途中の利用者がいれば、もう一度見積もりが必要です。
							</p>
						</div>
						<div class="mt-5 flex flex-wrap gap-3">
							<Button
								variant="outline"
								class="min-h-11"
								disabled={view.busy}
								onclick={() => {
									view.withdraw();
									void focus('new-price');
								}}
							>
								入力に戻る
							</Button>
							<Button
								class="min-h-11"
								disabled={view.busy}
								aria-describedby="proposal-terms proposal-effects"
								onclick={() => act(view.change())}
							>
								単価を変更
							</Button>
						</div>
					</div>
				{:else if view.canChange}
					<form class="mt-5 flex flex-wrap items-end gap-3 border-t pt-5" onsubmit={propose}>
						<label class="grid grow basis-56 gap-2 text-sm font-semibold">
							新しい単価（{price.currency === 'JPY' ? '円' : `${price.currency}の最小単位`}）
							<Input
								id="new-price"
								class="min-h-11 font-normal"
								inputmode="numeric"
								autocomplete="off"
								maxlength={20}
								required
								disabled={view.busy}
								bind:value={view.draft}
							/>
						</label>
						<Button type="submit" class="min-h-11" disabled={view.busy}>内容を確認</Button>
					</form>
				{/if}
			</section>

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
							<p class="font-semibold wrap-anywhere tabular-nums">
								{amount(change.previousMinor, change.currency)} → {amount(
									change.priceMinor,
									change.currency
								)}
							</p>
							<p class="mt-1 text-sm text-muted-foreground">
								{displayTime(change.recordedAt)}（日本時間）
							</p>
							{#if !change.followsPrevious}
								<p class="mt-2 text-sm">この変更の前に、記録のない変更があります。</p>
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
