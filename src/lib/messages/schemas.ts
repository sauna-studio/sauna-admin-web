import { z } from 'zod';
import type { components } from '#lib/api/schema.js';
import { guid } from '#lib/staff/schemas.js';

type Schemas = components['schemas'];
const number = z.int32().positive();
// The position in the list needs the exact microseconds.
export const moment = z.iso.datetime({ precision: 6 });
const length = (text: string) => [...text].length;

export const conversationSchema = z
	.strictObject({
		reservationID: guid,
		status: z.enum(['pending_payment', 'confirmed', 'cancelled', 'expired']),
		products: z.array(z.string().min(1)).min(1),
		startsAt: moment,
		endsAt: moment,
		lastNumber: z.int32().nonnegative(),
		lastMessageAt: moment.optional(),
		waiting: z.boolean()
	})
	.refine(
		(item) =>
			item.lastNumber > 0 === (item.lastMessageAt !== undefined) &&
			(item.lastNumber > 0 || !item.waiting)
	) satisfies z.ZodType<Schemas['StaffConversation']>;
export const conversationPageSchema = z.strictObject({
	conversations: z.array(conversationSchema).max(50),
	next: z.strictObject({ after: guid, afterMessageAt: moment }).optional()
}) satisfies z.ZodType<Schemas['StaffConversationPage']>;

const messageSchema = z
	.strictObject({
		number,
		from: z.enum(['customer', 'facility']),
		text: z
			.string()
			.min(1)
			.refine((text) => length(text) <= 1000),
		sentAt: moment,
		senderID: guid.optional(),
		senderName: z.string().min(1).optional()
	})
	// The customer stays unnamed, and every reply names its author.
	.refine(
		(message) =>
			(message.from === 'facility') === (message.senderID !== undefined) &&
			(message.senderName === undefined || message.senderID !== undefined)
	);
export const messagePageSchema = z.strictObject({
	conversation: conversationSchema,
	messages: z.array(messageSchema).max(50),
	more: z.boolean()
}) satisfies z.ZodType<Schemas['StaffBookingMessagePage']>;
export const replySchema = z.strictObject({
	seenNumber: z.int32().nonnegative(),
	text: z
		.string()
		.min(1)
		.refine((text) => length(text) <= 4000)
}) satisfies z.ZodType<Schemas['StaffBookingMessageRequest']>;
export const receiptSchema = z.strictObject({ number }) satisfies z.ZodType<
	Schemas['BookingMessageReceipt']
>;
export const dismissalSchema = z.strictObject({ seenNumber: number }) satisfies z.ZodType<
	Schemas['StaffBookingDismissal']
>;

export type StaffConversation = z.infer<typeof conversationSchema>;
export type Position = NonNullable<z.infer<typeof conversationPageSchema>['next']>;
export type Message = z.infer<typeof messageSchema>;
export type MessagePage = z.infer<typeof messagePageSchema>;
export type Reply = z.infer<typeof replySchema>;

export const messageLimit = 1000;
/** The text as the API stores it, or what the writer has to change. */
export function messageText(raw: string): { text: string } | { problem: string; count: number } {
	const text = raw.replaceAll('\r\n', '\n').replaceAll('\t', ' ').trim();
	const count = length(text);
	if (count > messageLimit)
		return { problem: `${messageLimit}文字以内にしてください（いま${count}文字）。`, count };
	if (/\p{Cc}|\p{Cs}|\p{Zl}|\p{Zp}|\p{Bidi_Control}/u.test(text.replaceAll('\n', '')))
		return { problem: '使えない文字が含まれています。文字だけを入力し直してください。', count };
	if (!/[^\p{Z}\p{C}\p{Default_Ignorable_Code_Point}\u2800]/u.test(text))
		return { problem: '返信を入力してください。', count };
	return { text };
}

export const statusLabels: Record<StaffConversation['status'], string> = {
	pending_payment: '支払い待ち',
	confirmed: '予約確定',
	cancelled: '取消済み',
	expired: '期限切れ'
};
