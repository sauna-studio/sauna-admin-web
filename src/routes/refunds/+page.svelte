<script lang="ts">
	import { onMount } from 'svelte';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { amount } from '#lib/prices/money.js';
	import {
		attentionText,
		canReleaseSeats,
		outcomeLabels,
		outcomesFor,
		problemLabels,
		refundLabel,
		seatLabels,
		steps
	} from '#lib/refunds/labels.js';
	import { RefundsView } from '#lib/refunds/refunds.svelte.js';
	import type { Refund } from '#lib/refunds/schemas.js';
	import { focus, settle } from '#lib/staff/focus.js';
	import { displayTime } from '#lib/staff/labels.js';
	import StaffShell from '#lib/staff/staff-shell.svelte';

	const view = new RefundsView();
	onMount(() => view.mount());
	const act = (work: Promise<void>, ...rest: string[]) => settle(view, work, ...rest);
	const filters = [
		{ attention: true, label: '確認が必要' },
		{ attention: false, label: 'すべて' }
	];
	async function open(item: Refund) {
		view.startRecording(item);
		await focus('outcome');
	}
	async function openRelease(item: Refund) {
		view.startReleasing(item);
		await focus('release-question');
	}
	async function cancelRelease(item: Refund) {
		view.stopReleasing();
		await focus('release-' + item.reservationID);
	}
	async function cancel(item: Refund) {
		view.stopRecording();
		await focus('record-' + item.reservationID);
	}
</script>

<svelte:head>
	<title>取消と返金の状況 | Sauna Studio</title><meta name="robots" content="noindex, nofollow" />
</svelte:head>
<StaffShell
	{view}
	title="取消と返金の状況"
	description="受け付けた取消と、その返金の状況を確認します。施設のスタッフ全員が見られ、オーナーと管理者は手作業の対応を記録できます。返金が止まった取消の予約枠も空けられます。この画面から返金や取消はできません。"
>
	{#if view.facility}
		<section aria-labelledby="list-title">
			<h2 id="list-title" tabindex="-1" class="text-xl font-semibold">取消の一覧</h2>
			<p class="mt-2 text-sm leading-6 text-muted-foreground">
				取消を受け付けた順で、新しいものが先です。時刻はすべて日本時間です。自動では更新されません。
			</p>
			<p class="mt-2 text-sm leading-6 text-muted-foreground">
				「返金済み」は、その時刻に返金の成功を確認したことを表します。その後の失敗や申し立ては、表示されるまでに数日かかる場合や、表示されない場合があります。利用者の明細に反映されるまでには、日数がかかることがあります。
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
					{@const { resolution } = item}
					<li class="rounded-xl border p-5">
						<div class="flex flex-wrap items-start justify-between gap-2">
							<h3 class="min-w-0 font-semibold tabular-nums">
								{displayTime(item.acceptedAt)} 取消（{item.acceptedBy === 'facility'
									? '施設都合'
									: '利用者都合'}）
							</h3>
							{#if resolution?.covered && (problem || item.refundStatus === 'pending')}<Badge
									variant="secondary"
								>
									対応済み
								</Badge>
							{:else if problem}<Badge>{problem.label}</Badge>{/if}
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
							<dt class="text-muted-foreground">予約枠</dt>
							<dd class="min-w-0">{seatLabels[item.seats]}</dd>
							{#if item.problems.length}
								<dt class="text-muted-foreground">見つかった問題</dt>
								<dd class="min-w-0">
									{item.problems.map((name) => problemLabels[name]).join('、')}
								</dd>
							{/if}
							{#if resolution}
								<dt class="text-muted-foreground">対応の記録</dt>
								<dd class="min-w-0 wrap-anywhere tabular-nums">
									{outcomeLabels[resolution.outcome]}・{displayTime(
										resolution.recordedAt
									)}・{resolution.recordedByName ??
										`表示名なし（ID末尾 ${resolution.recordedBy.slice(-4)}）`}
								</dd>
							{/if}
						</dl>
						{#if resolution?.covered && (problem || item.refundStatus === 'pending')}
							<p class="mt-3 text-sm leading-6 text-muted-foreground">
								担当者による記録です。返金が届いたことを、自動で確かめたものではありません。別の問題が見つかると、再び「確認が必要」に表示されます。
							</p>
						{:else if problem}
							<div class="mt-3 space-y-2 rounded-xl bg-secondary p-4 text-sm leading-6">
								<p class="font-semibold">{problem.text}</p>
								{#if resolution}
									<p>
										前の対応を記録した後に、別の問題が見つかりました。もう一度確認してください。
									</p>
								{/if}
								<ol class="list-decimal space-y-2 pl-5">
									{#each steps as step (step)}
										<li>{step}</li>
									{/each}
								</ol>
							</div>
						{/if}
						{#if view.canChange && outcomesFor(item).length}
							{#if view.recording === item}
								<form
									class="mt-4 grid gap-4 rounded-xl border p-4"
									aria-label="対応の記録"
									onsubmit={(event) => {
										event.preventDefault();
										void act(view.record(), 'list-title');
									}}
								>
									<label class="grid gap-2 text-sm font-semibold sm:max-w-md">
										対応の内容
										<select
											id="outcome"
											class="min-h-11 w-full rounded-md border border-input bg-transparent px-2.5 text-base font-normal disabled:opacity-50"
											required
											disabled={view.busy}
											aria-describedby="record-hint"
											bind:value={view.outcome}
										>
											<option value="" disabled>内容を選んでください</option>
											{#each outcomesFor(item) as value (value)}
												<option {value}>{outcomeLabels[value]}</option>
											{/each}
										</select>
									</label>
									<p id="record-hint" class="text-sm leading-6">
										あなたの名前と時刻が残り、施設のスタッフ全員に表示されます。記録しても、返金は行われません。予約枠を空けるには、記録した後に別の操作が必要です。記録がある間は、自動の返金を新しく始めません。{item.seats ===
										'held'
											? '記録を取り消すと、自動の返金が始まることがあります。'
											: '予約枠を空けたため、記録を取り消しても自動の返金は始まりません。'}
									</p>
									<div class="flex flex-wrap gap-3">
										<Button
											variant="outline"
											class="min-h-11"
											disabled={view.busy}
											onclick={() => cancel(item)}
										>
											記録せずに閉じる
										</Button>
										<Button type="submit" class="min-h-11" disabled={view.busy}>記録する</Button>
									</div>
								</form>
							{:else}
								<Button
									id={'record-' + item.reservationID}
									variant="outline"
									class="mt-4 min-h-11"
									disabled={view.busy}
									aria-label={`${displayTime(item.acceptedAt)}の取消の対応を${resolution ? '記録し直す' : '記録する'}${problem ? '' : '。別の方法でも返金していた場合'}`}
									onclick={() => open(item)}
								>
									{resolution
										? '対応を記録し直す'
										: problem
											? '対応を記録する'
											: '別の方法でも返金していた場合'}
								</Button>
							{/if}
						{/if}
						{#if view.canChange && canReleaseSeats(item, view.now)}
							{#if view.releasing === item}
								<div
									class="mt-4 grid gap-3 rounded-xl border p-4 text-sm leading-6"
									role="group"
									aria-labelledby="release-question"
								>
									<p id="release-question" tabindex="-1" class="text-base font-semibold">
										この取消の予約枠を空けますか？
									</p>
									<ul id="release-effect" class="list-disc space-y-1 pl-5">
										<li>元に戻せません。空いた時間は、すぐに別の人が予約できるようになります。</li>
										<li>
											受け入れられない時間は、先に「設備の停止」の画面で停止を登録してください。
										</li>
										<li>
											返金は行われません。この後は、対応の記録を取り消しても自動の返金は始まりません。
										</li>
									</ul>
									<div class="flex flex-wrap gap-3">
										<Button
											variant="outline"
											class="min-h-11"
											disabled={view.busy}
											onclick={() => cancelRelease(item)}
										>
											空けずに閉じる
										</Button>
										<Button
											class="min-h-11"
											disabled={view.busy}
											aria-describedby="release-effect"
											onclick={() => act(view.releaseSeats(), 'list-title')}
										>
											予約枠を空ける
										</Button>
									</div>
								</div>
							{:else}
								<Button
									id={'release-' + item.reservationID}
									variant="outline"
									class="mt-4 min-h-11"
									disabled={view.busy}
									aria-label={`${displayTime(item.acceptedAt)}の取消の予約枠を空ける`}
									onclick={() => openRelease(item)}
								>
									予約枠を空ける
								</Button>
							{/if}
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
