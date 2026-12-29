<script lang="ts">
	import { resolve } from '$app/paths';
	import {
		Moon,
		Sun,
		Waves,
		LockKeyhole,
		MessageCircle,
		CalendarDays,
		Tent,
		Clock,
		JapaneseYen,
		Package,
		ReceiptJapaneseYen
	} from '@lucide/svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	let dark = $state(false);
</script>

<svelte:head>
	<title>Sauna Studio — スタッフ向け案内</title><meta name="robots" content="noindex, nofollow" />
</svelte:head>
<div class:dark class="app-shell min-h-screen bg-background text-foreground">
	<a href="#main" class="skip-link">本文へ移動</a>
	<header class="mx-auto flex max-w-5xl items-center justify-between px-6 py-6">
		<p class="flex items-center gap-2 text-lg font-semibold">
			<Waves aria-hidden="true" class="size-6 text-primary" /> Sauna Studio
		</p>
		<Button
			variant="outline"
			size="icon"
			aria-label={dark ? 'ライトテーマに切り替え' : 'ダークテーマに切り替え'}
			onclick={() => (dark = !dark)}
		>
			{#if dark}<Sun aria-hidden="true" class="size-4" />{:else}<Moon
					aria-hidden="true"
					class="size-4"
				/>{/if}
		</Button>
	</header>
	<main id="main" class="mx-auto max-w-5xl px-6 py-14">
		<Badge variant="secondary">スタッフ向け</Badge>
		<h1 class="mt-5 text-4xl font-semibold tracking-tight sm:text-5xl">
			施設を支える、<br />ひとつの場所。
		</h1>
		<p class="mt-6 max-w-xl text-base leading-8 text-muted-foreground">
			利用者とのメッセージ、設備の停止、取消と返金の状況、スタッフの予定と、商品の設定、単価、営業日を扱えます。予約の管理は準備中です。
		</p>
		<div class="mt-8 flex flex-wrap items-center gap-3">
			<Button href={resolve('/auth')}>
				<LockKeyhole aria-hidden="true" class="size-4" /> Passkeyでログイン
			</Button>
			<Button variant="outline" href={resolve('/messages')}>
				<MessageCircle aria-hidden="true" class="size-4" /> 利用者とのメッセージ
			</Button>
			<Button variant="outline" href={resolve('/stops')}>
				<Tent aria-hidden="true" class="size-4" /> 設備の停止
			</Button>
			<Button variant="outline" href={resolve('/refunds')}>
				<ReceiptJapaneseYen aria-hidden="true" class="size-4" /> 取消と返金の状況
			</Button>
			<Button variant="outline" href={resolve('/products')}>
				<Package aria-hidden="true" class="size-4" /> 商品の設定
			</Button>
			<Button variant="outline" href={resolve('/prices')}>
				<JapaneseYen aria-hidden="true" class="size-4" /> 商品の単価
			</Button>
			<Button variant="outline" href={resolve('/schedule')}>
				<CalendarDays aria-hidden="true" class="size-4" /> 営業日と販売規則
			</Button>
			<Button variant="outline" href={resolve('/shifts')}>
				<Clock aria-hidden="true" class="size-4" /> スタッフの予定
			</Button>
		</div>
		<p class="mt-3 text-sm text-muted-foreground">
			これらの操作には、ログインと施設への所属が必要です。Google Workspaceの在籍は確認していません。
		</p>
		<section class="mt-14 grid gap-4 md:grid-cols-2" aria-label="今後提供予定の機能">
			{#each [{ title: '予約', icon: CalendarDays }] as item (item.title)}
				<Card.Root class="shadow-none">
					<Card.Header>
						<item.icon aria-hidden="true" class="mb-3 size-6 text-primary" /><Card.Title>
							{item.title}
						</Card.Title><Card.Description>提供準備中</Card.Description>
					</Card.Header>
				</Card.Root>
			{/each}
		</section>
	</main>
</div>
