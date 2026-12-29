<script lang="ts">
	import { ArrowLeft, Send } from '@lucide/svelte';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { distinctLabel } from '#lib/shifts/days.js';
	import { focus, settle } from '#lib/staff/focus.js';
	import { displayTime } from '#lib/staff/labels.js';
	import type { MessagesView } from './messages.svelte.js';
	import { messageLimit, messageText, statusLabels, type Message } from './schemas.js';

	let { view }: { view: MessagesView } = $props();
	const act = (work: Promise<void>, ...rest: string[]) => settle(view, work, ...rest);
	const locked = $derived(view.busy || view.uncertain);
	const checked = $derived(messageText(view.text));
	const tooLong = $derived('count' in checked && checked.count > messageLimit);
	const person = ({ senderID, senderName }: Message) => ({
		personID: senderID ?? '',
		name: senderName
	});
	const senders = $derived(
		(view.opened?.messages ?? []).filter(({ from }) => from === 'facility').map(person)
	);
	const mine = ({ senderID }: Message) => senderID?.toLowerCase() === view.self.toLowerCase();
</script>

{#if view.opened}
	{@const { conversation, messages, hasEarlier } = view.opened}
	<section aria-labelledby="conversation-title">
		<Button
			variant="outline"
			class="min-h-11"
			disabled={locked}
			onclick={() => act(view.close(), 'list-title')}
		>
			<ArrowLeft aria-hidden="true" class="size-4" />一覧に戻る
		</Button>
		<div class="mt-5 flex flex-wrap items-center justify-between gap-2">
			<h2 id="conversation-title" tabindex="-1" class="min-w-0 text-xl font-semibold wrap-anywhere">
				{conversation.products.join('、')}
			</h2>
			{#if conversation.waiting}<Badge>返信待ち</Badge>{/if}
		</div>
		<dl class="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm leading-6">
			<dt class="text-muted-foreground">利用</dt>
			<dd class="tabular-nums">
				{displayTime(conversation.startsAt)} 〜 {displayTime(conversation.endsAt)}（日本時間）
			</dd>
			<dt class="text-muted-foreground">予約の状態</dt>
			<dd>{statusLabels[conversation.status]}</dd>
			<dt class="text-muted-foreground">予約ID</dt>
			<dd class="min-w-0 wrap-anywhere">{conversation.reservationID}</dd>
		</dl>
		{#if conversation.status === 'confirmed'}
			<p class="mt-3 text-sm leading-6 text-muted-foreground">
				取消の受理は、ここへの反映が遅れることがあります。この表示だけで来店を案内しないでください。
			</p>
		{/if}

		{#if hasEarlier}
			<Button
				variant="outline"
				class="mt-5 min-h-11 w-full"
				disabled={view.busy}
				onclick={() => act(view.earlier(), 'message-list')}
			>
				以前のメッセージを表示
			</Button>
		{/if}
		{#if messages.length}
			<ol id="message-list" tabindex="-1" class="mt-5 grid gap-3" aria-label="メッセージ">
				{#each messages as message (message.number)}
					{@const customer = message.from === 'customer'}
					<li
						class={[
							'max-w-[85%] min-w-0 rounded-xl p-4 text-sm',
							customer ? 'justify-self-start border' : 'justify-self-end bg-secondary'
						]}
					>
						<p class="flex flex-wrap items-baseline gap-x-3">
							<strong class="min-w-0 wrap-anywhere">
								{customer ? '利用者' : distinctLabel(person(message), senders)}
							</strong>
							{#if !customer && mine(message)}<Badge variant="secondary">自分</Badge>{/if}
							<time class="text-xs text-muted-foreground tabular-nums" datetime={message.sentAt}>
								{displayTime(message.sentAt)}
							</time>
						</p>
						<p class="mt-1 leading-6 wrap-anywhere whitespace-pre-wrap">{message.text}</p>
					</li>
				{/each}
			</ol>
		{:else}
			<p class="mt-5 rounded-xl border p-5 text-sm">
				まだメッセージはありません。施設から先に送ることもできます。
			</p>
		{/if}
		{#if conversation.waiting}
			<Button
				variant="outline"
				class="mt-4 min-h-11"
				disabled={locked}
				onclick={() => act(view.dismiss(), 'conversation-title')}
			>
				返信不要にする
			</Button>
		{/if}

		{#if view.unseen}
			<div
				class="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-secondary p-4"
			>
				<p id="unseen" class="min-w-0 text-sm leading-6">
					新しいメッセージが{view.unseen}件届いています。返信しても、この分は返信待ちのまま残ります。
				</p>
				<Button
					variant="outline"
					class="min-h-11"
					disabled={locked}
					aria-describedby="unseen"
					onclick={async () => {
						view.acknowledge();
						await focus('reply');
					}}
				>
					読んだので、あわせて返信する
				</Button>
			</div>
		{/if}
		<form
			class="mt-6 grid gap-2"
			onsubmit={(event) => {
				event.preventDefault();
				void act(view.reply());
			}}
		>
			<label class="text-sm font-semibold" for="reply">返信（{messageLimit}文字まで）</label>
			<!-- A disabled field would drop the focus and the keyboard while sending. -->
			<textarea
				id="reply"
				class="min-h-28 w-full min-w-0 rounded-md border border-input bg-transparent p-2.5 text-base read-only:opacity-60"
				rows="4"
				autocomplete="off"
				aria-describedby={tooLong ? 'reply-problem reply-hint' : 'reply-hint'}
				aria-invalid={tooLong}
				readonly={locked}
				bind:value={() => view.text, (text) => view.write(text)}></textarea>
			<p id="reply-hint" class="text-xs leading-5 text-muted-foreground">
				利用者にお知らせは届かないため、急ぎの連絡には使えません。カード番号や暗証番号は書かず、相手にも尋ねないでください。利用者には「施設」からの返信と表示します。施設のほかのスタッフには、あなたの表示名も見えます。送った返信は変更も削除もできません。
			</p>
			{#if tooLong && 'problem' in checked}
				<p id="reply-problem" class="text-sm font-semibold">{checked.problem}</p>
			{/if}
			<div class="mt-2 flex flex-wrap gap-3">
				<Button type="submit" class="min-h-11" disabled={view.busy}>
					<Send aria-hidden="true" class="size-4" />{view.uncertain
						? '同じ内容で送り直す'
						: '返信する'}
				</Button>
				{#if view.uncertain}
					<Button
						variant="outline"
						class="min-h-11"
						disabled={view.busy}
						onclick={() => act(view.abandon())}
					>
						送り直さずに会話を確認
					</Button>
				{/if}
			</div>
		</form>
	</section>
{/if}
