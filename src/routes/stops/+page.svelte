<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { resolve } from '$app/paths';
	import { ArrowLeft, LockKeyhole, RefreshCw, Waves } from '@lucide/svelte';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import {
		bookingLabel,
		displayTime,
		japanMinute,
		kindLabels,
		productLabels,
		reasonLabels,
		roleLabels,
		stopStatus
	} from '#lib/stops/labels.js';
	import type { StopRequest } from '#lib/stops/schemas.js';
	import { Stops } from '#lib/stops/stops.svelte.js';

	const view = new Stops();
	onMount(() => view.mount());
	const locked = $derived(view.busy || view.uncertain);
	const resourceName = (id: string | undefined) => {
		const found = view.resources.find((item) => item.id === id);
		if (!found) return `設備 ${id ?? ''}`;
		// Names need not be unique within a facility.
		const twin = view.resources.some((item) => item !== found && item.name === found.name);
		return `${found.name}（${kindLabels[found.kind]}${twin ? `、ID末尾 ${found.id.slice(-4)}` : ''}）`;
	};
	const target = (stop: Pick<StopRequest, 'scope' | 'resourceID'>) =>
		stop.scope === 'facility' ? '施設全体' : resourceName(stop.resourceID);
	const period = (value: { startsAt: string; endsAt: string }) =>
		`${displayTime(value.startsAt)} 〜 ${displayTime(value.endsAt)}`;

	/** Moves to the first of these elements that exists. */
	async function focus(...ids: string[]) {
		await tick();
		if (document.hidden) return;
		const found = ids.map((id) => document.getElementById(id)).find((item) => item);
		found?.focus();
	}
	async function act(work: Promise<void>, ...rest: string[]) {
		await work;
		await focus(...(view.notice ? [] : rest), 'notice');
	}
	async function propose(event: SubmitEvent) {
		event.preventDefault();
		const { scope, resourceID, startsAt, endsAt, reason } = view.draft;
		const ready = view.propose({
			scope,
			...(scope === 'resource' ? { resourceID } : {}),
			startsAt: japanMinute(startsAt),
			endsAt: japanMinute(endsAt),
			reason
		});
		await focus(ready ? 'proposal' : 'notice');
	}
	async function withdraw() {
		const { uncertain } = view;
		view.withdraw();
		await focus(uncertain ? 'notice' : 'scope-resource');
	}
	const selectClass =
		'min-h-11 w-full rounded-md border border-input bg-transparent px-2.5 text-base font-normal disabled:opacity-50';
</script>

<svelte:head>
	<title>設備の停止 | Sauna Studio</title><meta name="robots" content="noindex, nofollow" />
</svelte:head>
<div class="app-shell min-h-screen bg-background text-foreground">
	<a href="#main" class="skip-link">本文へ移動</a>
	<header class="mx-auto flex max-w-4xl items-center justify-between gap-3 px-5 py-5">
		<p class="flex items-center gap-2 text-lg font-semibold">
			<Waves aria-hidden="true" class="size-6 text-primary" /> Sauna Studio
		</p>
		<a class="inline-flex min-h-11 items-center gap-1.5 text-sm underline" href={resolve('/')}>
			<ArrowLeft aria-hidden="true" class="size-4" />ホームに戻る
		</a>
	</header>
	<main id="main" class="mx-auto max-w-4xl space-y-8 px-5 pt-4 pb-20">
		<div>
			<h1 class="text-3xl font-semibold tracking-tight">設備の停止</h1>
			<p class="mt-3 text-sm leading-6 text-muted-foreground">
				整備や天候による停止を登録すると、その期間の新しい予約を受け付けなくなります。既存の予約は自動では取り消されません。
			</p>
		</div>

		<div id="notice" tabindex="-1" role="status" class="scroll-mt-4 text-sm leading-6">
			{#if view.busy}
				<p>確認しています…</p>
			{:else if view.notice}
				<p class="rounded-xl bg-secondary p-4">{view.notice}</p>
			{/if}
		</div>

		{#if view.login}
			<Button class="min-h-11" href={resolve('/auth')}>
				<LockKeyhole aria-hidden="true" class="size-4" /> Passkeyでログイン
			</Button>
		{:else if !view.facilities}
			{#if !view.busy}
				<Button class="min-h-11" onclick={() => act(view.start())}>もう一度読み込む</Button>
			{/if}
		{:else if !view.facilities.length}
			<p class="rounded-xl border p-5">
				所属している施設がありません。施設の管理者に確認してください。
			</p>
		{:else}
			<section class="flex flex-wrap items-end gap-3" aria-label="施設の選択">
				<label class="grid grow basis-64 gap-2 text-sm font-semibold">
					施設
					<select
						class={selectClass}
						id="facility"
						value={view.wanted}
						disabled={locked}
						onchange={(event) => act(view.select(event.currentTarget.value), 'facility')}
					>
						<option value="" disabled>施設を選んでください</option>
						{#each view.facilities as item (item.id)}
							<option value={item.id}>{item.name}（{roleLabels[item.role]}）</option>
						{/each}
					</select>
				</label>
				{#if view.wanted}
					<Button
						id="refresh"
						variant="outline"
						class="min-h-11"
						disabled={view.busy}
						onclick={() => act(view.refresh(), 'refresh')}
					>
						<RefreshCw aria-hidden="true" class="size-4" />一覧を更新
					</Button>
				{/if}
			</section>
		{/if}

		{#if view.facility}
			{#if !view.canChange}
				<p class="text-sm leading-6">停止の登録と解除は、施設のオーナーと管理者だけが行えます。</p>
			{/if}
			{#if view.proposal}
				{@const { request } = view.proposal}
				<section class="rounded-xl border p-5" aria-labelledby="proposal">
					<h2 id="proposal" tabindex="-1" class="text-xl font-semibold">
						{view.uncertain ? '登録の結果が未確認です' : 'この内容で停止しますか？'}
					</h2>
					<dl class="mt-4 grid grid-cols-[auto_1fr] gap-x-5 gap-y-2" id="proposal-terms">
						<dt>施設</dt>
						<dd class="min-w-0 font-semibold wrap-anywhere">{view.facility.name}</dd>
						<dt>対象</dt>
						<dd class="min-w-0 font-semibold wrap-anywhere">{target(request)}</dd>
						<dt>期間</dt>
						<dd class="min-w-0 font-semibold tabular-nums">{period(request)}（日本時間）</dd>
						<dt>理由</dt>
						<dd>{reasonLabels[request.reason]}</dd>
					</dl>
					{#if request.scope === 'facility'}
						<p class="mt-4 font-semibold">
							{view.facility.name}のすべての設備で、新しい予約を受け付けなくなります。
						</p>
					{/if}
					<p class="mt-4 text-sm leading-6">
						登録後は期間と対象を変更できません。変える場合は、新しい停止を登録してから、この停止を解除します。
					</p>
					<div class="mt-5 flex flex-wrap gap-3">
						<Button variant="outline" class="min-h-11" disabled={view.busy} onclick={withdraw}>
							{view.uncertain ? '送り直さずに閉じる' : '入力に戻る'}
						</Button>
						{#if view.canChange}
							<Button
								class="min-h-11"
								disabled={view.busy}
								aria-describedby="proposal-terms"
								onclick={() => act(view.register())}
							>
								{view.uncertain ? '同じ内容で送り直す' : '停止を登録'}
							</Button>
						{/if}
					</div>
				</section>
			{:else if view.canChange}
				<section class="rounded-xl border p-5" aria-labelledby="register-title">
					<h2 id="register-title" class="text-xl font-semibold">停止を登録する</h2>
					<form class="mt-4 grid gap-5" onsubmit={propose}>
						<fieldset class="grid gap-2" disabled={view.busy}>
							<legend class="mb-2 text-sm font-semibold">対象</legend>
							<label class="flex min-h-11 items-center gap-3">
								<input
									id="scope-resource"
									type="radio"
									name="scope"
									value="resource"
									required
									class="size-4 accent-primary"
									bind:group={view.draft.scope}
								/>設備1件
							</label>
							{#if view.draft.scope === 'resource'}
								<label class="grid gap-2 text-sm font-semibold">
									停止する設備
									<select class={selectClass} required bind:value={view.draft.resourceID}>
										<option value="" disabled>設備を選んでください</option>
										{#each view.resources as item (item.id)}
											<option value={item.id}>
												{resourceName(item.id)}{item.enabled ? '' : '（販売対象外）'}
											</option>
										{/each}
									</select>
								</label>
							{/if}
							<label class="flex min-h-11 items-center gap-3">
								<input
									type="radio"
									name="scope"
									value="facility"
									required
									class="size-4 accent-primary"
									bind:group={view.draft.scope}
								/>施設全体
							</label>
						</fieldset>
						<div class="grid gap-4 sm:grid-cols-2">
							<label class="grid gap-2 text-sm font-semibold">
								開始（日本時間）
								<Input
									class="min-h-11 font-normal"
									type="datetime-local"
									min="2000-01-02T00:00"
									max="9999-12-31T00:00"
									required
									disabled={view.busy}
									bind:value={view.draft.startsAt}
								/>
							</label>
							<label class="grid gap-2 text-sm font-semibold">
								終了（日本時間）
								<Input
									class="min-h-11 font-normal"
									type="datetime-local"
									max="9999-12-31T00:00"
									required
									disabled={view.busy}
									bind:value={view.draft.endsAt}
								/>
							</label>
						</div>
						<label class="grid gap-2 text-sm font-semibold">
							理由
							<select
								class={selectClass}
								required
								disabled={view.busy}
								bind:value={view.draft.reason}
							>
								<option value="" disabled>理由を選んでください</option>
								{#each Object.entries(reasonLabels) as [value, label] (value)}
									<option {value}>{label}</option>
								{/each}
							</select>
						</label>
						<Button type="submit" class="min-h-11 justify-self-start" disabled={view.busy}>
							内容を確認
						</Button>
					</form>
				</section>
			{/if}

			<section aria-labelledby="stops-title">
				<h2 id="stops-title" tabindex="-1" class="text-xl font-semibold">現在と今後の停止</h2>
				<p class="mt-2 text-sm text-muted-foreground">
					解除済みの停止も、期間が終わるまで表示します。時刻はすべて日本時間です。
				</p>
				{#if !view.stops.length}
					<p class="mt-4 rounded-xl border p-5">登録されている停止はありません。</p>
				{/if}
				<ul class="mt-4 grid gap-3">
					{#each view.stops as stop (stop.id)}
						{@const status = stopStatus(stop, view.now)}
						<li class="rounded-xl border p-5" aria-labelledby={`stop-${stop.id}`}>
							<div class="flex flex-wrap items-start justify-between gap-2">
								<h3 id={`stop-${stop.id}`} class="min-w-0 font-semibold wrap-anywhere">
									{target(stop)}
								</h3>
								<Badge variant={status === '停止中' ? 'default' : 'secondary'}>{status}</Badge>
							</div>
							<p class="mt-2 tabular-nums">{period(stop)}</p>
							<p class="mt-1 text-sm text-muted-foreground">
								{stop.registration
									? `理由: ${reasonLabels[stop.registration.reason]}`
									: '登録の記録がありません。登録者と理由は不明です。'}
							</p>
							{#if stop.release}
								<p class="mt-1 text-sm text-muted-foreground">
									解除 {displayTime(stop.release.releasedAt)}
									{stop.release.recordedAt ? '' : '（解除の記録がありません）'}
								</p>
							{/if}
							{#if view.releasing === stop}
								<div class="mt-4 rounded-lg bg-secondary p-4">
									<p id="release-question" class="text-sm leading-6">
										{view.facility.name}、{target(stop)}の停止（{period(stop)}）を解除しますか？
										解除すると、この停止による制限がなくなります。同じ期間に別の停止があれば、その停止は続きます。
									</p>
									<div class="mt-4 flex flex-wrap gap-3">
										<Button
											id="keep-stop"
											variant="outline"
											class="min-h-11"
											disabled={view.busy}
											aria-describedby="release-question"
											onclick={() => {
												view.confirmRelease(null);
												void focus(`release-${stop.id}`);
											}}
										>
											停止を続ける
										</Button>
										<Button
											class="min-h-11"
											disabled={view.busy}
											aria-describedby="release-question"
											onclick={() => act(view.release())}
										>
											停止を解除
										</Button>
									</div>
								</div>
							{:else}
								<div class="mt-4 flex flex-wrap gap-3">
									<Button
										variant="outline"
										class="min-h-11"
										disabled={view.busy}
										aria-describedby={`stop-${stop.id}`}
										onclick={async () => {
											await view.show(stop);
											await focus(view.notice ? 'notice' : 'affected');
										}}
									>
										影響する予約を見る
									</Button>
									{#if view.canChange && !stop.release}
										<Button
											id={`release-${stop.id}`}
											variant="outline"
											class="min-h-11"
											disabled={locked}
											aria-describedby={`stop-${stop.id}`}
											onclick={() => {
												view.confirmRelease(stop);
												void focus('keep-stop');
											}}
										>
											解除する
										</Button>
									{/if}
								</div>
							{/if}
						</li>
					{/each}
				</ul>
				{#if view.next}
					<Button
						variant="outline"
						class="mt-4 min-h-11"
						disabled={view.busy}
						id="more-stops"
						onclick={() => act(view.more(), 'more-stops', 'stops-title')}
					>
						停止の続きを表示
					</Button>
				{/if}
			</section>

			{#if view.affected}
				{@const { stop, bookings, next } = view.affected}
				<section aria-labelledby="affected">
					<h2 id="affected" tabindex="-1" class="text-xl font-semibold">影響する予約</h2>
					<p class="mt-2">{target(stop)}、{period(stop)}</p>
					<p class="mt-3 rounded-xl bg-secondary p-4 text-sm leading-6">
						予約は取り消されていません。利用者が取消を済ませた予約も、在庫の解放が終わるまでは「確定した予約」と表示されることがあります。この一覧だけで、利用者への連絡や返金をしないでください。
					</p>
					{#if !bookings.length}
						<p class="mt-4 rounded-xl border p-5">
							この停止に重なる、利用が終わっていない予約や割当はありません。
						</p>
					{/if}
					<ul class="mt-4 grid gap-3">
						{#each bookings as booking (booking.id)}
							<li class="rounded-xl border p-5">
								<p class="font-semibold">{bookingLabel(booking)}</p>
								<p class="mt-1 text-xs wrap-anywhere text-muted-foreground">
									{booking.reservation
										? `予約ID ${booking.reservation.id}`
										: booking.hold
											? `仮押さえID ${booking.hold.id}`
											: `割当ID ${booking.id}`}
								</p>
								{#if booking.expiresAt}
									<p class="mt-1 text-sm">期限 {displayTime(booking.expiresAt)}</p>
								{/if}
								<ul class="mt-3 grid gap-2 text-sm">
									{#each booking.allocations as line, index (index)}
										<li class="tabular-nums">
											{resourceName(line.resourceID)}（{productLabels[
												line.productKind
											]}{line.productKind === 'shared_sauna' ? `、${line.count}名` : ''}）{period(
												line
											)}
										</li>
									{/each}
								</ul>
							</li>
						{/each}
					</ul>
					{#if next}
						<Button
							variant="outline"
							class="mt-4 min-h-11"
							disabled={view.busy}
							id="more-affected"
							onclick={() => act(view.moreAffected(), 'more-affected', 'affected')}
						>
							影響する予約の続きを表示
						</Button>
					{/if}
				</section>
			{/if}
		{/if}
	</main>
</div>
