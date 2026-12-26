<script lang="ts">
	import type { Snippet } from 'svelte';
	import { resolve } from '$app/paths';
	import { ArrowLeft, LockKeyhole, RefreshCw, Waves } from '@lucide/svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { settle, type Screen } from './focus.js';
	import { roleLabels } from './labels.js';
	import type { Facility } from './schemas.js';

	interface Props {
		view: Screen & {
			readonly facilities: Facility[] | null;
			readonly wanted: string;
			readonly uncertain: boolean;
			readonly busy: boolean;
			readonly login: boolean;
			start(): Promise<void>;
			select(id: string): Promise<void>;
			refresh(): Promise<void>;
		};
		title: string;
		description: string;
		children: Snippet;
	}
	let { view, title, description, children }: Props = $props();
	const locked = $derived(view.busy || view.uncertain);
	const act = (work: Promise<void>, ...rest: string[]) => settle(view, work, ...rest);
</script>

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
			<h1 class="text-3xl font-semibold tracking-tight">{title}</h1>
			<p class="mt-3 text-sm leading-6 text-muted-foreground">
				{description}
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
						class="min-h-11 w-full rounded-md border border-input bg-transparent px-2.5 text-base font-normal disabled:opacity-50"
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
		{@render children()}
	</main>
</div>
