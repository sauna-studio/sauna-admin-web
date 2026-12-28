<script lang="ts">
	import { describeDays, displayDay, groupChanges, type DayChange } from './days.js';

	let { days }: { days: DayChange[] } = $props();
</script>

<ul class="grid gap-3">
	{#each groupChanges(days) as group (group.label)}
		<li>
			<p class="font-semibold tabular-nums">{group.label}（{group.days.length}日）</p>
			{#if group.days.length <= 7}
				<p class="mt-1 text-sm leading-6 tabular-nums">{group.days.map(displayDay).join('、')}</p>
			{:else}
				<p class="mt-1 text-sm leading-6 tabular-nums">
					{describeDays(group.days)}
				</p>
				<details class="text-sm">
					<summary class="min-h-11 cursor-pointer content-center underline">すべての日付</summary>
					<p class="leading-6 tabular-nums">{group.days.map(displayDay).join('、')}</p>
				</details>
			{/if}
		</li>
	{/each}
</ul>
