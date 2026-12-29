<script lang="ts">
	import { onMount } from 'svelte';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { addDays, displayDay } from '#lib/schedule/days.js';
	import { categoryLabels, dayInJapan, kindLabel, distinctLabel } from '#lib/shifts/days.js';
	import EntryPanel from '#lib/shifts/entry-panel.svelte';
	import { ShiftsView, shownDays } from '#lib/shifts/shifts.svelte.js';
	import { focus, settle } from '#lib/staff/focus.js';
	import { displayTime, roleLabels } from '#lib/staff/labels.js';
	import StaffShell from '#lib/staff/staff-shell.svelte';

	const view = new ShiftsView();
	onMount(() => view.mount());
	const act = (work: Promise<void>, ...rest: string[]) => settle(view, work, ...rest);
	const locked = $derived(view.busy || view.uncertain);
	const today = $derived(dayInJapan(view.now));
	const selectClass =
		'min-h-11 w-full rounded-md border border-input bg-transparent px-2.5 text-base font-normal disabled:opacity-50';
</script>

<svelte:head>
	<title>スタッフの予定 | Sauna Studio</title><meta name="robots" content="noindex, nofollow" />
</svelte:head>
<StaffShell
	{view}
	title="スタッフの予定"
	description="施設で働く人の勤務と休暇を、1週間ずつ確認できます。日付と時刻はすべて日本時間です。"
>
	{#if view.facility}
		{#if !view.canChange}
			<p class="text-sm leading-6">
				予定の登録と変更は、施設のオーナーと管理者だけが行えます。ほかの人の休暇は「休み」とだけ表示します。
			</p>
		{/if}

		{#if view.unsettled.length}
			<section class="rounded-xl bg-secondary p-5" aria-labelledby="unsettled">
				<h2 id="unsettled" class="font-semibold">変更か取消の結果が未確認の予定</h2>
				<p class="mt-2 text-sm leading-6">
					一覧にないことは、取り消された証明になりません。それぞれの履歴で確認してください。
				</p>
				<ul class="mt-4 grid gap-4">
					{#each view.unsettled as shift (shift.id)}
						<li>
							<p id={`unsettled-${shift.id}`} class="text-sm leading-6 wrap-anywhere">
								{distinctLabel(shift, view.people)}（{displayTime(shift.startsAt)} 〜）
							</p>
							<Button
								class="mt-2 min-h-11"
								disabled={locked}
								aria-describedby={`unsettled-${shift.id}`}
								onclick={() => act(view.showHistory(shift), 'entry')}
							>
								この予定の履歴を確認
							</Button>
						</li>
					{/each}
				</ul>
			</section>
		{/if}
		{#if view.proposal}
			{@const { request } = view.proposal}
			<section class="rounded-xl border p-5" aria-labelledby="proposal">
				<h2 id="proposal" tabindex="-1" class="text-xl font-semibold">
					{view.uncertain ? '登録の結果が未確認です' : 'この予定を登録しますか？'}
				</h2>
				<dl id="proposal-terms" class="mt-4 grid grid-cols-[auto_1fr] gap-x-5 gap-y-2">
					<dt>施設</dt>
					<dd class="min-w-0 font-semibold wrap-anywhere">{view.facility.name}</dd>
					<dt>対象の人</dt>
					<dd class="min-w-0 font-semibold wrap-anywhere">
						{distinctLabel({ personID: request.personID, name: view.proposal.name }, view.people)}
					</dd>
					<dt>種類</dt>
					<dd class="font-semibold">{kindLabel(request)}</dd>
					<dt>期間</dt>
					<dd class="min-w-0 font-semibold tabular-nums">
						{displayTime(request.startsAt)} 〜 {displayTime(request.endsAt)}（日本時間）
					</dd>
				</dl>
				<div class="mt-5 flex flex-wrap gap-3">
					<Button
						variant="outline"
						class="min-h-11"
						disabled={view.busy}
						onclick={async () => {
							const { uncertain } = view;
							view.withdraw();
							await focus(uncertain ? 'notice' : 'person');
						}}
					>
						{view.uncertain ? '送り直さずに閉じる' : '入力に戻る'}
					</Button>
					{#if view.canChange}
						<Button
							class="min-h-11"
							disabled={view.busy}
							aria-describedby="proposal-terms"
							onclick={() => act(view.register())}
						>
							{view.uncertain ? '同じ内容で送り直す' : '予定を登録'}
						</Button>
					{/if}
				</div>
			</section>
		{:else}
			<EntryPanel {view} {selectClass} />
		{/if}

		<section aria-labelledby="week">
			<h2 id="week" tabindex="-1" class="text-xl font-semibold">
				{displayDay(view.first)} から1週間
			</h2>
			<div class="mt-4 flex flex-wrap gap-3">
				{#each [{ label: '前の週', first: addDays(view.first, -shownDays) }, { label: '今日から', first: today }, { label: '次の週', first: addDays(view.first, shownDays) }] as item (item.label)}
					<Button
						variant="outline"
						class="min-h-11"
						disabled={locked}
						onclick={() => act(view.move(item.first), 'week')}
					>
						{item.label}
					</Button>
				{/each}
			</div>
			<ol class="mt-5 grid gap-3">
				{#each view.days as { day, parts } (day)}
					<li class="rounded-xl border p-5" aria-labelledby={`day-${day}`}>
						<h3 id={`day-${day}`} class="font-semibold">
							{displayDay(day)}
							{#if day === today}<Badge class="ml-2">今日</Badge>{/if}
						</h3>
						{#if !parts.length}
							<p class="mt-2 text-sm text-muted-foreground">予定はありません。</p>
						{/if}
						<ul class="mt-3 grid gap-4">
							{#each parts as part (part.shift.id)}
								{@const { shift } = part}
								{@const label = `entry-${day}-${shift.id}`}
								<li>
									<div id={label}>
										<p class="flex flex-wrap items-center gap-2">
											<span class="min-w-0 font-semibold wrap-anywhere">
												{distinctLabel(shift, view.people)}
											</span>
											{#if view.isMine(shift)}<Badge variant="secondary">自分</Badge>{/if}
											{#if !shift.currentMember}<Badge variant="secondary">所属が終了</Badge>{/if}
										</p>
										<p class="mt-1 tabular-nums">
											{kindLabel(shift)}
											{part.from}〜{part.through}
											{#if part.before || part.after}
												<span class="text-sm text-muted-foreground">
													（{[part.before ? '前日から続く' : '', part.after ? '翌日へ続く' : '']
														.filter(Boolean)
														.join('、')}）
												</span>
											{/if}
										</p>
									</div>
									{#if view.canChange}
										<div class="mt-2 flex flex-wrap gap-2">
											{#if view.canEdit(shift)}
												<Button
													variant="outline"
													class="min-h-11"
													disabled={locked}
													aria-describedby={label}
													onclick={() => {
														view.edit(shift);
														void focus('entry');
													}}
												>
													変更
												</Button>
											{/if}
											{#if view.canCancel(shift)}
												<Button
													variant="outline"
													class="min-h-11"
													disabled={locked}
													aria-describedby={label}
													onclick={() => {
														view.confirmCancel(shift);
														void focus('entry');
													}}
												>
													取り消す
												</Button>
											{/if}
											<Button
												variant="outline"
												class="min-h-11"
												disabled={locked}
												aria-describedby={label}
												onclick={() => act(view.showHistory(shift), 'entry')}
											>
												変更の履歴
											</Button>
										</div>
									{/if}
								</li>
							{/each}
						</ul>
					</li>
				{/each}
			</ol>
		</section>

		{#if view.canChange && !view.proposal}
			<section class="rounded-xl border p-5" aria-labelledby="register">
				<h2 id="register" class="text-xl font-semibold">予定を登録する</h2>
				<form
					class="mt-4 grid gap-5"
					onsubmit={async (event) => {
						event.preventDefault();
						const ready = view.propose();
						await focus(ready ? 'proposal' : 'notice');
					}}
				>
					<label class="grid gap-2 text-sm font-semibold">
						対象の人
						<select
							id="person"
							class={selectClass}
							required
							disabled={view.busy}
							bind:value={view.draft.personID}
						>
							<option value="" disabled>人を選んでください</option>
							{#each view.members as item (item.personID)}
								<option value={item.personID}>{distinctLabel(item, view.members)}</option>
							{/each}
						</select>
					</label>
					<fieldset class="flex flex-wrap gap-x-6 gap-y-2" disabled={view.busy}>
						<legend class="mb-2 text-sm font-semibold">種類</legend>
						{#each [['work', '勤務'], ['leave', '休暇']] as [value, label] (value)}
							<label class="flex min-h-11 items-center gap-3">
								<input
									type="radio"
									name="kind"
									{value}
									required
									class="size-4 accent-primary"
									bind:group={view.draft.kind}
								/>{label}
							</label>
						{/each}
					</fieldset>
					{#if view.draft.kind === 'leave'}
						<label class="grid gap-2 text-sm font-semibold sm:max-w-xs">
							休暇の区分
							<select
								class={selectClass}
								required
								disabled={view.busy}
								aria-describedby="category-note"
								bind:value={view.draft.leaveCategory}
							>
								<option value="" disabled>区分を選んでください</option>
								{#each Object.entries(categoryLabels) as [value, label] (value)}
									<option {value}>{label}</option>
								{/each}
							</select>
						</label>
						<p id="category-note" class="text-sm leading-6">
							区分は、本人とオーナー・管理者だけに表示します。
						</p>
					{/if}
					<div class="grid gap-4 sm:grid-cols-2">
						<label class="grid gap-2 text-sm font-semibold">
							開始（日本時間）
							<Input
								class="min-h-11 font-normal"
								type="datetime-local"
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
								required
								disabled={view.busy}
								bind:value={view.draft.endsAt}
							/>
						</label>
					</div>
					<Button type="submit" class="min-h-11 justify-self-start" disabled={view.busy}>
						内容を確認
					</Button>
				</form>
			</section>
		{/if}

		{#if view.canChange}
			<section aria-labelledby="members">
				<h2 id="members" tabindex="-1" class="text-xl font-semibold">スタッフの表示名</h2>
				<p class="mt-2 text-sm leading-6 text-muted-foreground">
					この施設で使う業務用の名前です。本名でなくてもかまいません。同じ施設のスタッフに表示され、利用者には表示されません。
				</p>
				<ul class="mt-4 grid gap-3">
					{#each view.members as item (item.personID)}
						<li class="rounded-xl border p-5">
							{#if view.renaming?.member.personID === item.personID}
								<form
									class="flex flex-wrap items-end gap-3"
									onsubmit={(event) => {
										event.preventDefault();
										void act(view.rename(), 'members');
									}}
								>
									<label class="grid grow basis-52 gap-2 text-sm font-semibold">
										表示名（40文字まで）
										<Input
											id="staff-name"
											class="min-h-11 font-normal"
											autocomplete="off"
											required
											disabled={view.busy}
											bind:value={view.renaming.name}
										/>
									</label>
									<Button
										variant="outline"
										class="min-h-11"
										disabled={view.busy}
										onclick={() => {
											view.startRenaming(null);
											void focus('members');
										}}
									>
										やめる
									</Button>
									<Button type="submit" class="min-h-11" disabled={view.busy}>表示名を保存</Button>
								</form>
							{:else}
								<div class="flex flex-wrap items-center justify-between gap-3">
									<p id={`member-${item.personID}`} class="min-w-0 wrap-anywhere">
										<span class="font-semibold">{distinctLabel(item, view.members)}</span>
										<span class="text-sm text-muted-foreground">（{roleLabels[item.role]}）</span>
									</p>
									<Button
										variant="outline"
										class="min-h-11"
										disabled={locked}
										aria-describedby={`member-${item.personID}`}
										onclick={() => {
											view.startRenaming(item);
											void focus('staff-name');
										}}
									>
										表示名を変更
									</Button>
								</div>
							{/if}
						</li>
					{/each}
				</ul>
			</section>
		{/if}
	{/if}
</StaffShell>
