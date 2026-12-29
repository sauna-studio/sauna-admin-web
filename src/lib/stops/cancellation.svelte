<script lang="ts">
	import { Button } from '#lib/components/ui/button/index.js';
	import { amount } from '#lib/prices/money.js';
	import { focus, settle } from '#lib/staff/focus.js';
	import { displayTime } from '#lib/staff/labels.js';
	import { bookingStates, reasonLabels } from './labels.js';
	import type { Cancellation, Stops } from './stops.svelte.js';

	const { view, cancellation }: { view: Stops; cancellation: Cancellation } = $props();
	const preview = $derived(cancellation.preview);
	const open = $derived(preview.state === 'available' && view.canChange);
	const money = (minor: string) => amount(minor, preview.currency);
	const act = (work: Promise<void>) => settle(view, work, 'cancellation');
	async function close() {
		view.closeCancellation();
		await focus(...(view.notice ? ['notice'] : []), 'affected', 'stops-title');
	}
</script>

<section class="rounded-xl border p-5" aria-labelledby="cancellation">
	<h2 id="cancellation" tabindex="-1" class="text-xl font-semibold">
		{view.uncertain
			? '取消の結果が未確認です'
			: open
				? 'この予約を施設都合で取り消しますか？'
				: '予約の状態'}
	</h2>
	<dl class="mt-4 grid grid-cols-[auto_1fr] gap-x-5 gap-y-2" id="cancellation-terms">
		<dt>施設</dt>
		<dd class="min-w-0 font-semibold wrap-anywhere">{view.facility?.name}</dd>
		<dt>予約ID</dt>
		<dd class="min-w-0 wrap-anywhere">{cancellation.reservationID}</dd>
		<dt>状態</dt>
		<dd class="min-w-0 font-semibold">{bookingStates[preview.state].label}</dd>
		{#if preview.firstUseAt}
			<dt>最初の利用</dt>
			<dd class="min-w-0 tabular-nums">{displayTime(preview.firstUseAt)}（日本時間）</dd>
		{/if}
		<dt>予約の合計</dt>
		<dd class="min-w-0 tabular-nums">{money(preview.totalMinor)}</dd>
		{#if preview.refundMinor !== undefined}
			<dt>返金予定額</dt>
			<dd class="min-w-0 font-semibold tabular-nums">
				{preview.refundMinor === '0' ? '返金なし' : money(preview.refundMinor)}
			</dd>
		{/if}
		{#if preview.acceptedAt}
			<dt>取消の受付</dt>
			<dd class="min-w-0 tabular-nums">
				{displayTime(preview.acceptedAt)}（{preview.acceptedBy === 'facility'
					? '施設都合'
					: '利用者都合'}）
			</dd>
		{/if}
	</dl>
	<p class="mt-4 text-sm leading-6">{bookingStates[preview.state].text}</p>
	{#if preview.acceptedBy === 'facility'}
		<p class="mt-4 text-sm leading-6 font-semibold">
			利用者には自動で連絡されません。施設から連絡してください。
		</p>
	{/if}
	{#if preview.state === 'available'}
		{#if preview.uncoveredAllocations}
			<p
				id="cancellation-seats"
				class="mt-4 rounded-xl bg-secondary p-4 text-sm leading-6 font-semibold"
			>
				この予約の{preview.uncoveredAllocations}件の割当は、利用時間の全体が停止になっていません。返金の後に、その時間が再び予約できるようになります。受け入れられない場合は、先に停止を登録してください。
			</p>
		{/if}
		{#if view.canChange}
			<label class="mt-4 grid gap-2 text-sm font-semibold sm:max-w-xs">
				取消の理由
				<select
					class="min-h-11 w-full rounded-md border border-input bg-transparent px-2.5 text-base font-normal disabled:opacity-50"
					disabled={view.busy || view.uncertain}
					bind:value={view.cause}
				>
					<option value="" disabled>理由を選んでください</option>
					{#each Object.entries(reasonLabels) as [value, label] (value)}
						<option {value}>{label}</option>
					{/each}
				</select>
			</label>
			<p class="mt-4 text-sm leading-6" id="cancellation-effect">
				取り消すと元に戻せません。支払額の全額が返金の対象になります。利用者には自動で連絡されません。取り消した後に、施設から連絡してください。
			</p>
		{:else}
			<p class="mt-4 text-sm leading-6">取消は、施設のオーナーと管理者だけが行えます。</p>
		{/if}
	{/if}
	<div class="mt-5 flex flex-wrap gap-3">
		<Button variant="outline" class="min-h-11" disabled={view.busy} onclick={close}>
			{view.uncertain ? '確認せずに閉じる' : open ? '取り消さずに閉じる' : '閉じる'}
		</Button>
		{#if view.uncertain}
			<Button
				variant="outline"
				class="min-h-11"
				disabled={view.busy}
				onclick={() => act(view.checkCancellation())}
			>
				予約の状態を確認し直す
			</Button>
		{/if}
		{#if open}
			<Button
				class="min-h-11"
				disabled={view.busy || !view.cause}
				aria-describedby="cancellation-terms cancellation-seats cancellation-effect"
				onclick={() => act(view.cancelBooking())}
			>
				{view.uncertain ? '同じ内容で送り直す' : '予約を取り消して全額を返金'}
			</Button>
		{/if}
	</div>
</section>
