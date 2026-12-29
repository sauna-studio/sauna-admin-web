<script lang="ts">
	import { onMount } from 'svelte';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { amount } from '#lib/prices/money.js';
	import { attentionText, caution, refundLabel } from '#lib/refunds/labels.js';
	import { RefundsView } from '#lib/refunds/refunds.svelte.js';
	import { settle } from '#lib/staff/focus.js';
	import { displayTime } from '#lib/staff/labels.js';
	import StaffShell from '#lib/staff/staff-shell.svelte';

	const view = new RefundsView();
	onMount(() => view.mount());
	const act = (work: Promise<void>, ...rest: string[]) => settle(view, work, ...rest);
	const filters = [
		{ attention: true, label: '確認が必要' },
		{ attention: false, label: 'すべて' }
	];
</script>

<svelte:head>
	<title>取消と返金の状況 | Sauna Studio</title><meta name="robots" content="noindex, nofollow" />
</svelte:head>
<StaffShell
	{view}
	title="取消と返金の状況"
	description="受け付けた取消と、その返金の状況を確認します。施設のスタッフ全員が見られます。この画面から返金や取消はできません。"
>
	{#if view.facility}
		<section aria-labelledby="list-title">
			<h2 id="list-title" tabindex="-1" class="text-xl font-semibold">取消の一覧</h2>
			<p class="mt-2 text-sm leading-6 text-muted-foreground">
				取消を受け付けた順で、新しいものが先です。時刻はすべて日本時間です。自動では更新されません。
			</p>
			<p class="mt-2 text-sm leading-6 text-muted-foreground">
				「返金済み」は、その時刻に返金の成功を確認したことを表します。その後の失敗や申し立ては、ここに表示されない場合があります。利用者の明細に反映されるまでには、日数がかかることがあります。
			</p>
			<div class="mt-4 flex flex-wrap gap-2" role="group" aria-label="表示する取消">
				{#each filters as { attention, label } (label)}
					<Button
						variant={view.onlyAttention === attention ? 'default' : 'outline'}
						class="min-h-11"
						aria-pressed={view.onlyAttention === attention}
						disabled={view.busy}
						onclick={() => act(view.filter(attention), 'list-title')}
					>
						{label}
					</Button>
				{/each}
			</div>
			{#if !view.refunds.length}
				<p class="mt-4 rounded-xl border p-5">
					{view.onlyAttention
						? '確認が必要な取消はありません。'
						: '受け付けた取消はまだありません。'}
				</p>
			{/if}
			<ul class="mt-4 grid gap-3">
				{#each view.refunds as item (item.reservationID)}
					{@const problem = attentionText(item)}
					<li class="rounded-xl border p-5">
						<div class="flex flex-wrap items-start justify-between gap-2">
							<h3 class="min-w-0 font-semibold tabular-nums">
								{displayTime(item.acceptedAt)} 取消（{item.acceptedBy === 'facility'
									? '施設都合'
									: '利用者都合'}）
							</h3>
							{#if problem}<Badge>{problem.label}</Badge>{/if}
						</div>
						<dl class="mt-3 grid grid-cols-[auto_1fr] gap-x-5 gap-y-1 text-sm leading-6">
							<dt class="text-muted-foreground">返金の状況</dt>
							<dd class="min-w-0 font-semibold">{refundLabel(item)}</dd>
							{#if item.refundedAt}
								<dt class="text-muted-foreground">返金の記録</dt>
								<dd class="min-w-0 tabular-nums">{displayTime(item.refundedAt)}</dd>
							{/if}
							<dt class="text-muted-foreground">返金額</dt>
							<dd class="min-w-0 wrap-anywhere tabular-nums">
								{amount(item.refundMinor, item.currency)}（支払額 {amount(
									item.totalMinor,
									item.currency
								)}）
							</dd>
							<dt class="text-muted-foreground">支払い日時</dt>
							<dd class="min-w-0 tabular-nums">{displayTime(item.paidAt)}</dd>
							<dt class="text-muted-foreground">最初の利用</dt>
							<dd class="min-w-0 tabular-nums">{displayTime(item.firstUseAt)}</dd>
							<dt class="text-muted-foreground">予約ID</dt>
							<dd class="min-w-0 wrap-anywhere">{item.reservationID}</dd>
						</dl>
						{#if problem}
							<div class="mt-3 space-y-2 rounded-xl bg-secondary p-4 text-sm leading-6">
								<p class="font-semibold">{problem.text}</p>
								<p>{caution}</p>
							</div>
						{/if}
					</li>
				{/each}
			</ul>
			{#if view.next}
				<Button
					variant="outline"
					class="mt-4 min-h-11 w-full"
					disabled={view.busy}
					onclick={() => act(view.more(), 'list-title')}
				>
					続きを表示
				</Button>
			{/if}
		</section>
	{/if}
</StaffShell>
