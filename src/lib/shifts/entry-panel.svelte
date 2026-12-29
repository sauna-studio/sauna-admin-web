<script lang="ts">
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { focus, settle } from '#lib/staff/focus.js';
	import { displayTime } from '#lib/staff/labels.js';
	import { localMinute } from '#lib/staff/time.js';
	import { distinctLabel, categoryLabels, changeLabel, kindLabel, progress } from './days.js';
	import type { Shift } from './schemas.js';
	import type { ShiftsView } from './shifts.svelte.js';

	/** The entry that is being changed, cancelled or explained. */
	const { view, selectClass }: { view: ShiftsView; selectClass: string } = $props();
	const period = (value: { startsAt: string; endsAt: string }) =>
		`${displayTime(value.startsAt)} 〜 ${displayTime(value.endsAt)}`;
	const act = (work: Promise<void>, ...rest: string[]) => settle(view, work, ...rest);
	async function close(shut: () => void) {
		shut();
		await focus('week');
	}
</script>

{#snippet terms(shift: Shift)}
	<dl id="entry-terms" class="mt-4 grid grid-cols-[auto_1fr] gap-x-5 gap-y-2">
		<dt>対象の人</dt>
		<dd class="min-w-0 font-semibold wrap-anywhere">{distinctLabel(shift, view.people)}</dd>
		<dt>種類</dt>
		<dd class="font-semibold">{kindLabel(shift)}</dd>
		<dt>いまの期間</dt>
		<dd class="min-w-0 font-semibold tabular-nums">{period(shift)}（日本時間）</dd>
	</dl>
{/snippet}

{#if view.editing}
	{@const { shift } = view.editing}
	{@const started = progress(shift, view.now) !== 'planned'}
	<section class="rounded-xl border p-5" aria-labelledby="entry">
		<h2 id="entry" tabindex="-1" class="text-xl font-semibold">予定の変更</h2>
		{@render terms(shift)}
		<p class="mt-4 text-sm leading-6">
			人と種類（勤務か休暇か）を変える場合は、この予定を取り消してから登録し直してください。
		</p>
		<form
			class="mt-4 grid gap-4"
			onsubmit={(event) => {
				event.preventDefault();
				void act(view.change(), 'week');
			}}
		>
			<div class="grid gap-4 sm:grid-cols-2">
				<label class="grid gap-2 text-sm font-semibold">
					新しい開始（日本時間）
					<Input
						class="min-h-11 font-normal"
						type="datetime-local"
						required
						disabled={view.busy || started}
						aria-describedby={started ? 'started' : undefined}
						bind:value={
							() =>
								started ? localMinute(Date.parse(shift.startsAt)) : (view.editing?.startsAt ?? ''),
							(value) => {
								if (view.editing) view.editing.startsAt = value ?? '';
							}
						}
					/>
				</label>
				<label class="grid gap-2 text-sm font-semibold">
					新しい終了（日本時間）
					<Input
						class="min-h-11 font-normal"
						type="datetime-local"
						required
						disabled={view.busy}
						bind:value={view.editing.endsAt}
					/>
				</label>
			</div>
			{#if started}
				<p id="started" class="text-sm leading-6">始まった予定は、開始を変えられません。</p>
			{/if}
			{#if shift.kind === 'leave'}
				<label class="grid gap-2 text-sm font-semibold sm:max-w-xs">
					休暇の区分
					<select
						class={selectClass}
						required
						disabled={view.busy}
						bind:value={view.editing.leaveCategory}
					>
						{#each Object.entries(categoryLabels) as [value, label] (value)}
							<option {value}>{label}</option>
						{/each}
					</select>
				</label>
			{/if}
			<div class="flex flex-wrap gap-3">
				<Button
					variant="outline"
					class="min-h-11"
					disabled={view.busy}
					onclick={() => close(() => view.edit(null))}
				>
					変更せずに閉じる
				</Button>
				<Button type="submit" class="min-h-11" disabled={view.busy}>変更を保存</Button>
			</div>
		</form>
	</section>
{:else if view.cancelling}
	<section class="rounded-xl border p-5" aria-labelledby="entry">
		<h2 id="entry" tabindex="-1" class="text-xl font-semibold">この予定を取り消しますか？</h2>
		{@render terms(view.cancelling)}
		<p id="cancel-effect" class="mt-4 text-sm leading-6">
			取り消した予定は元に戻せません。必要になったら、新しく登録してください。本人には自動で連絡されません。
		</p>
		<div class="mt-5 flex flex-wrap gap-3">
			<Button
				variant="outline"
				class="min-h-11"
				disabled={view.busy}
				onclick={() => close(() => view.confirmCancel(null))}
			>
				取り消さずに閉じる
			</Button>
			<Button
				class="min-h-11"
				disabled={view.busy}
				aria-describedby="entry-terms cancel-effect"
				onclick={() => act(view.cancel(), 'week')}
			>
				予定を取り消す
			</Button>
		</div>
	</section>
{:else if view.history}
	{@const { shift, changes, next } = view.history}
	<section class="rounded-xl border p-5" aria-labelledby="entry">
		<h2 id="entry" tabindex="-1" class="text-xl font-semibold">変更の履歴</h2>
		<p class="mt-2 wrap-anywhere">{distinctLabel(shift, view.people)}</p>
		<p class="mt-2 text-sm text-muted-foreground">
			新しい順です。それぞれ、その操作の後の内容を示します。
		</p>
		<ul class="mt-4 grid gap-3">
			{#each changes as change (change.revision)}
				<li class="rounded-lg bg-secondary p-4 text-sm leading-6">
					<p class="font-semibold">
						{changeLabel(change)}：{kindLabel({ ...change, kind: shift.kind })}
					</p>
					<p class="tabular-nums">{period(change)}</p>
					<p class="wrap-anywhere text-muted-foreground">
						{displayTime(change.recordedAt)}
						{distinctLabel({ personID: change.changedBy, name: change.changedByName }, view.people)}
					</p>
				</li>
			{/each}
		</ul>
		<div class="mt-5 flex flex-wrap gap-3">
			<Button
				variant="outline"
				class="min-h-11"
				disabled={view.busy}
				onclick={() => close(() => void view.showHistory(null))}
			>
				閉じる
			</Button>
			{#if next}
				<Button
					id="more-history"
					variant="outline"
					class="min-h-11"
					disabled={view.busy}
					onclick={() => act(view.moreHistory(), 'more-history', 'entry')}
				>
					履歴の続きを表示
				</Button>
			{/if}
		</div>
	</section>
{/if}
