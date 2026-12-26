import { z } from 'zod';
import type { components } from '#lib/api/schema.js';
import { instant, revision } from '#lib/staff/schemas.js';
import { isDay, maximumDays } from './days.js';

type Schemas = components['schemas'];
export const day = z.string().refine(isDay);
const opens = z.int().min(0).max(1439);
const closes = z.int().min(1).max(1440);
const inOrder = (hours: { opensMinute: number; closesMinute: number }) =>
	hours.opensMinute < hours.closesMinute;
const hours = z.strictObject({ opensMinute: opens, closesMinute: closes }).refine(inOrder);
const rule = z.strictObject({
	slotMinutes: z.int().min(1).max(1440).optional(),
	checkInMinute: opens.optional(),
	checkOutMinute: opens.optional()
}) satisfies z.ZodType<Schemas['ProductSalesRule']>;

export const scheduleSchema = z.strictObject({
	kind: z.enum(['private_sauna', 'shared_sauna', 'day_tent', 'overnight_tent']),
	revision,
	today: day,
	rule: rule.optional(),
	openDays: z
		.array(z.strictObject({ day, opensMinute: opens, closesMinute: closes }).refine(inOrder))
		.max(maximumDays)
}) satisfies z.ZodType<Schemas['ProductSchedule']>;

export const scheduleRequestSchema = z
	.strictObject({
		expectedRevision: revision.max(2_147_483_646),
		rule: rule.optional(),
		days: z
			.array(
				z.discriminatedUnion('status', [
					z.strictObject({ day, status: z.literal('closed') }),
					z
						.strictObject({
							day,
							status: z.literal('open'),
							opensMinute: opens,
							closesMinute: closes
						})
						.refine(inOrder)
				])
			)
			.min(1)
			.max(maximumDays)
			.optional()
	})
	.refine((request) => request.rule || request.days) satisfies z.ZodType<
	Schemas['ProductScheduleRequest']
>;

export const scheduleResultSchema = z.strictObject({
	revision,
	remainingAllocations: z.int().min(0).optional()
}) satisfies z.ZodType<Schemas['ProductScheduleResult']>;

export const scheduleChangePageSchema = z.strictObject({
	changes: z
		.array(
			z.strictObject({
				revision: revision.min(1),
				recordedAt: instant,
				rule: z.strictObject({ previous: rule.optional(), current: rule }).optional(),
				days: z
					.array(z.strictObject({ day, previous: hours.optional(), current: hours.optional() }))
					.max(maximumDays)
			})
		)
		.max(10),
	next: revision.min(1).optional()
}) satisfies z.ZodType<Schemas['ProductScheduleChangePage']>;

export type Rule = z.infer<typeof rule>;
export type Schedule = z.infer<typeof scheduleSchema>;
export type ScheduleRequest = z.infer<typeof scheduleRequestSchema>;
export type ScheduleChange = z.infer<typeof scheduleChangePageSchema>['changes'][number];
