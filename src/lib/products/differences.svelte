<script lang="ts">
	import type { SettingsValues } from './schemas.js';
	import { differences } from './values.js';

	let {
		previous,
		current,
		id
	}: { previous: SettingsValues; current: SettingsValues; id?: string } = $props();
</script>

<dl {id} class="grid gap-3">
	{#each differences(previous, current) as { item, before, after } (item)}
		<div>
			<dt class="text-sm">{item}</dt>
			<dd class="font-semibold wrap-anywhere">{before} → {after}</dd>
		</div>
	{/each}
</dl>
