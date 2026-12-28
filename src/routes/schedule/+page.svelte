<script lang="ts">
	import { onMount } from 'svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import DayChanges from '#lib/schedule/day-changes.svelte';
	import {
		displayDay,
		displayHours,
		displayMonth,
		monthDays,
		weekdayNames
	} from '#lib/schedule/days.js';
	import { displayRule } from '#lib/schedule/rules.js';
	import { ScheduleView } from '#lib/schedule/schedule.svelte.js';
	import { focus, settle } from '#lib/staff/focus.js';
	import { displayTime, kindLabels, productName } from '#lib/staff/labels.js';
	import ProductSelect from '#lib/staff/product-select.svelte';
	import StaffShell from '#lib/staff/staff-shell.svelte';

	const view = new ScheduleView();
	onMount(() => view.mount());
	const act = (work: Promise<void>, ...rest: string[]) => settle(view, work, ...rest);
	const idle = $derived(!view.busy && !view.uncertain && !view.proposal);
</script>

<svelte:head>
	<title>営業日と販売規則 | Sauna Studio</title><meta name="robots" content="noindex, nofollow" />
</svelte:head>
<StaffShell
	{view}
	title="営業日と販売規則"
	description="設定の変更は、新しい見積もりと仮押さえから使います。変更前の仮押さえ、予約、決済は変わりません。日付と時刻はすべて日本時間です。"
>
	{#if view.facility}
		<ProductSelect {view} />
		{#if !view.canChange}
			<p class="text-sm leading-6">営業設定の変更は、施設のオーナーと管理者だけが行えます。</p>
		{/if}

		{#if view.shown}
			{@const { product, month, schedule, changes, next } = view.shown}
			{@const open = new Map(schedule.openDays.map((item) => [item.day, item]))}
			<section class="rounded-xl border p-5" aria-labelledby="current">
				<h2 id="current" class="text-xl font-semibold wrap-anywhere">
					{productName(product, view.products)}
				</h2>
				<p class="mt-3">
					{kindLabels[schedule.kind]}：<strong>{displayRule(schedule.rule)}</strong>
				</p>
				{#if !schedule.rule}
					<p class="mt-2 text-sm leading-6">
						販売規則が未設定のため、この商品は予約できません。商品の利用条件が設定済みなら、営業日と一緒に設定できます。
					</p>
				{/if}
				{#if view.uncertain}
					<div class="mt-5 rounded-lg bg-secondary p-4">
						<p class="text-sm leading-6">
							変更の結果が未確認です。表示している設定は古い場合があります。
						</p>
						<Button class="mt-4 min-h-11" disabled={view.busy} onclick={() => act(view.refresh())}>
							営業設定を読み直す
						</Button>
					</div>
				{/if}
			</section>

			{#if view.proposal}
				{@const { rule, days } = view.proposal}
				<section class="rounded-xl border p-5" aria-labelledby="proposal">
					<h2 id="proposal" tabindex="-1" class="text-xl font-semibold">
						この内容に変更しますか？
					</h2>
					<div>
						<dl id="proposal-terms" class="mt-4 grid grid-cols-[auto_1fr] gap-x-5 gap-y-2">
							<dt>施設</dt>
							<dd class="min-w-0 font-semibold wrap-anywhere">{view.facility.name}</dd>
							<dt>商品</dt>
							<dd class="min-w-0 font-semibold wrap-anywhere">
								{productName(product, view.products)}
							</dd>
							{#if rule}
								<dt>販売規則</dt>
								<dd class="min-w-0 font-semibold">
									{displayRule(rule.previous)} → {displayRule(rule.current)}
								</dd>
							{/if}
							{#if days.length}
								<dt>営業日</dt>
								<dd class="min-w-0 font-semibold">{days.length}日を変更</dd>
							{/if}
						</dl>
						{#if days.length}
							<h3 class="mt-5 mb-3">変わる日</h3>
							<DayChanges {days} />
						{/if}
						<p id="proposal-effects" class="mt-5 text-sm leading-6">
							{#if rule?.previous}販売規則は、設定済みのすべての営業日に使われます。{/if}
							変更前の仮押さえ、予約、決済は変わりません。休業にした日や短くした時間に予約が残っていても、自動では取り消されません。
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
							aria-describedby="proposal-terms proposal-effects"
							onclick={() => act(view.change())}
						>
							営業設定を変更
						</Button>
					</div>
				</section>
			{:else if view.canChange && !view.uncertain}
				<form
					class="grid gap-6 rounded-xl border p-5"
					aria-labelledby="edit"
					novalidate
					onsubmit={(event) => {
						event.preventDefault();
						// A half-typed date or time looks empty to the page.
						const incomplete = [...event.currentTarget.elements].some(
							(field) => field instanceof HTMLInputElement && field.validity.badInput
						);
						void act(view.propose(incomplete), 'proposal');
					}}
				>
					<h2 id="edit" tabindex="-1" class="text-xl font-semibold">営業設定の変更</h2>
					{#if schedule.kind !== 'day_tent'}
						<fieldset class="grid gap-3" disabled={view.busy}>
							<legend class="mb-3 font-semibold">販売規則</legend>
							{#if schedule.kind === 'overnight_tent'}
								<div class="flex flex-wrap gap-3">
									<label class="grid grow basis-40 gap-2 text-sm font-semibold">
										チェックイン
										<Input
											type="time"
											class="min-h-11 font-normal"
											value={view.ruleInput.checkIn}
											oninput={(event) => view.editRule({ checkIn: event.currentTarget.value })}
										/>
									</label>
									<label class="grid grow basis-40 gap-2 text-sm font-semibold">
										チェックアウト
										<Input
											type="time"
											class="min-h-11 font-normal"
											value={view.ruleInput.checkOut}
											oninput={(event) => view.editRule({ checkOut: event.currentTarget.value })}
										/>
									</label>
								</div>
							{:else}
								<label class="grid gap-2 text-sm font-semibold">
									1枠の長さ（分）
									<Input
										class="min-h-11 font-normal"
										inputmode="numeric"
										autocomplete="off"
										maxlength={4}
										value={view.ruleInput.slot}
										oninput={(event) => view.editRule({ slot: event.currentTarget.value })}
									/>
								</label>
							{/if}
						</fieldset>
					{/if}
					<fieldset class="grid gap-4" disabled={view.busy}>
						<legend class="mb-3 font-semibold">営業日</legend>
						<p class="text-sm leading-6">
							販売規則だけを変えるときは、日付を空欄のままにします。指定しない日は変わりません。
						</p>
						<div class="flex flex-wrap gap-3">
							<label class="grid grow basis-40 gap-2 text-sm font-semibold">
								最初の日
								<Input
									type="date"
									class="min-h-11 font-normal"
									min={schedule.today}
									max="2100-12-31"
									bind:value={view.from}
								/>
							</label>
							<label class="grid grow basis-40 gap-2 text-sm font-semibold">
								最後の日
								<Input
									type="date"
									class="min-h-11 font-normal"
									min={schedule.today}
									max="2100-12-31"
									bind:value={view.through}
								/>
							</label>
						</div>
						<div role="group" aria-label="曜日" class="flex flex-wrap gap-x-5">
							{#each weekdayNames as name, index (name)}
								<label class="inline-flex min-h-11 items-center gap-2">
									<input
										type="checkbox"
										class="size-5 accent-primary"
										value={index}
										bind:group={view.weekdays}
									/>{name}
								</label>
							{/each}
						</div>
						<div role="radiogroup" aria-label="営業するか" class="flex flex-wrap gap-x-5">
							<label class="inline-flex min-h-11 items-center gap-2">
								<input
									type="radio"
									name="status"
									class="size-5 accent-primary"
									value="open"
									bind:group={view.status}
								/>営業する
							</label>
							<label class="inline-flex min-h-11 items-center gap-2">
								<input
									type="radio"
									name="status"
									class="size-5 accent-primary"
									value="closed"
									bind:group={view.status}
								/>休業にする
							</label>
						</div>
						{#if view.status === 'open'}
							<div class="flex flex-wrap gap-3">
								<label class="grid grow basis-40 gap-2 text-sm font-semibold">
									開店
									<Input type="time" class="min-h-11 font-normal" bind:value={view.opens} />
								</label>
								<label class="grid grow basis-40 gap-2 text-sm font-semibold">
									閉店
									<Input
										type="time"
										class="min-h-11 font-normal"
										aria-describedby="closes-help"
										bind:value={view.closes}
									/>
								</label>
							</div>
							<p id="closes-help" class="text-sm">閉店の0:00は、その日の終わり（24:00）です。</p>
						{/if}
					</fieldset>
					<div>
						<Button type="submit" class="min-h-11" disabled={view.busy}>内容を確認</Button>
					</div>
				</form>
			{/if}

			<section aria-labelledby="month">
				<h2 id="month" tabindex="-1" class="text-xl font-semibold">
					{displayMonth(month)}の営業日
				</h2>
				<div class="mt-4 flex flex-wrap gap-3">
					<Button
						id="previous-month"
						variant="outline"
						class="min-h-11"
						disabled={!idle || month <= '2000-01'}
						onclick={() => act(view.turn(-1), 'month')}
					>
						前の月
					</Button>
					<Button
						id="next-month"
						variant="outline"
						class="min-h-11"
						disabled={!idle || month >= '2100-12'}
						onclick={() => act(view.turn(1), 'month')}
					>
						次の月
					</Button>
				</div>
				<ul class="mt-4 grid gap-x-8 rounded-xl border px-5 py-3 sm:grid-cols-2">
					{#each monthDays(month) as day (day)}
						{@const hours = open.get(day)}
						<li class="flex flex-wrap justify-between gap-x-3 py-1.5 text-sm tabular-nums">
							<span>{displayDay(day)}{day === schedule.today ? ' 今日' : ''}</span>
							<span class={hours ? 'font-semibold' : 'text-muted-foreground'}>
								{displayHours(hours)}
							</span>
						</li>
					{/each}
				</ul>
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
							<p class="mb-3 text-sm text-muted-foreground">
								{displayTime(change.recordedAt)}（日本時間）
							</p>
							{#if change.rule}
								<p class="mb-3 font-semibold">
									{displayRule(change.rule.previous)} → {displayRule(change.rule.current)}
								</p>
							{/if}
							{#if change.days.length}<DayChanges days={change.days} />{/if}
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
