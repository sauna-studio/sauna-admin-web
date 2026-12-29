<script lang="ts">
	import { onMount } from 'svelte';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import ConversationPanel from '#lib/messages/conversation-panel.svelte';
	import { MessagesView } from '#lib/messages/messages.svelte.js';
	import { statusLabels } from '#lib/messages/schemas.js';
	import { settle } from '#lib/staff/focus.js';
	import { displayTime } from '#lib/staff/labels.js';
	import StaffShell from '#lib/staff/staff-shell.svelte';

	const view = new MessagesView();
	onMount(() => view.mount());
	const act = (work: Promise<void>, ...rest: string[]) => settle(view, work, ...rest);
	let reservationID = $state('');
	const filters = [
		{ waiting: true, label: '返信待ち' },
		{ waiting: false, label: 'すべて' }
	];
</script>

<svelte:head>
	<title>利用者とのメッセージ | Sauna Studio</title><meta
		name="robots"
		content="noindex, nofollow"
	/>
</svelte:head>
<StaffShell
	{view}
	title="利用者とのメッセージ"
	description="予約について利用者とやり取りします。施設のスタッフ全員が読んで返信できます。どちらに届いてもお知らせは送られないため、急ぎの連絡には使えません。"
>
	{#if view.facility}
		<p role="status" aria-label="新着の確認" class="text-sm">{view.news}</p>
		{#if view.opened}
			<ConversationPanel {view} />
		{:else}
			<section aria-labelledby="list-title">
				<h2 id="list-title" tabindex="-1" class="text-xl font-semibold">会話の一覧</h2>
				<p class="mt-2 text-sm text-muted-foreground">
					最後のメッセージが新しい順です。1分ごとに確認します。
				</p>
				<div class="mt-4 flex flex-wrap gap-2" role="group" aria-label="表示する会話">
					{#each filters as { waiting, label } (label)}
						<Button
							variant={view.onlyWaiting === waiting ? 'default' : 'outline'}
							class="min-h-11"
							aria-pressed={view.onlyWaiting === waiting}
							disabled={view.busy}
							onclick={() => act(view.filter(waiting), 'list-title')}
						>
							{label}
						</Button>
					{/each}
				</div>
				{#if !view.conversations.length}
					<p class="mt-4 rounded-xl border p-5">
						{view.onlyWaiting ? '返信待ちの会話はありません。' : '会話はまだありません。'}
					</p>
				{/if}
				<ul class="mt-4 grid gap-3">
					{#each view.conversations as item (item.reservationID)}
						<li class="rounded-xl border p-5">
							<div class="flex flex-wrap items-start justify-between gap-2">
								<h3 class="min-w-0 font-semibold wrap-anywhere">{item.products.join('、')}</h3>
								{#if item.waiting}<Badge>返信待ち</Badge>{/if}
							</div>
							<p class="mt-2 text-sm leading-6 tabular-nums">
								利用 {displayTime(item.startsAt)} 〜 {displayTime(item.endsAt)}
							</p>
							<p class="text-sm leading-6 text-muted-foreground tabular-nums">
								{statusLabels[item.status]}{#if item.lastMessageAt}
									・最後のメッセージ {displayTime(item.lastMessageAt)}{/if}
							</p>
							<Button
								variant="outline"
								class="mt-3 min-h-11"
								disabled={view.busy}
								aria-label={`${item.products.join('、')}、利用 ${displayTime(item.startsAt)}の会話を開く`}
								onclick={() => act(view.open(item.reservationID), 'conversation-title')}
							>
								会話を開く
							</Button>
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
			<section aria-labelledby="direct-title">
				<h2 id="direct-title" class="text-xl font-semibold">予約IDから開く</h2>
				<p id="direct-hint" class="mt-2 text-sm leading-6 text-muted-foreground">
					まだ会話のない予約にも、施設から先に連絡できます。予約IDは、設備の停止の画面か、利用者の予約の明細で確認できます。
				</p>
				<form
					class="mt-4 flex flex-wrap items-end gap-3"
					onsubmit={(event) => {
						event.preventDefault();
						void act(view.open(reservationID), 'conversation-title');
					}}
				>
					<label class="grid min-w-0 grow basis-72 gap-2 text-sm font-semibold">
						予約ID
						<Input
							class="min-h-11 font-normal"
							autocomplete="off"
							autocapitalize="none"
							spellcheck={false}
							maxlength={64}
							required
							aria-describedby="direct-hint"
							disabled={view.busy}
							bind:value={reservationID}
						/>
					</label>
					<Button type="submit" class="min-h-11" disabled={view.busy}>会話を開く</Button>
				</form>
			</section>
		{/if}
	{/if}
</StaffShell>
