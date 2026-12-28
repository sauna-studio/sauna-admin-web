<script lang="ts">
	import { settle, type Screen } from './focus.js';
	import { productName } from './labels.js';
	import type { Product } from './schemas.js';

	interface Props {
		view: Screen & {
			readonly products: Product[];
			readonly chosen: string;
			readonly busy: boolean;
			readonly uncertain: boolean;
			open(id: string): Promise<void>;
		};
	}
	let { view }: Props = $props();
</script>

{#if !view.products.length}
	<p class="rounded-xl border p-5">この施設には商品がありません。</p>
{:else}
	<label class="grid gap-2 text-sm font-semibold">
		商品
		<select
			id="product"
			class="min-h-11 w-full rounded-md border border-input bg-transparent px-2.5 text-base font-normal disabled:opacity-50"
			value={view.chosen}
			disabled={view.busy || view.uncertain}
			onchange={(event) => settle(view, view.open(event.currentTarget.value), 'product')}
		>
			<option value="" disabled>商品を選んでください</option>
			{#each view.products as item (item.id)}
				<option value={item.id}>{productName(item, view.products)}</option>
			{/each}
		</select>
	</label>
	{#if view.products.length === 100}
		<p class="text-sm">商品は100件まで表示します。ほかにもある場合は、ここでは選べません。</p>
	{/if}
{/if}
