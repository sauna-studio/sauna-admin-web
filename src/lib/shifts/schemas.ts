import { z } from 'zod';
import type { components } from '#lib/api/schema.js';
import { guid, instant } from '#lib/staff/schemas.js';

type Schemas = components['schemas'];
const minute = z
	.string()
	.regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00Z$/)
	.pipe(z.iso.datetime());
const kind = z.enum(['work', 'leave']);
const category = z.enum(['paid', 'special', 'absence', 'other']);
const name = z.string().min(1);
const revision = z.int().min(1).max(2_147_483_647);
const expectedRevision = z.int().min(1).max(2_147_483_646);
const period = { startsAt: minute, endsAt: minute };
const ordered = (value: { startsAt: string; endsAt: string }) => value.startsAt < value.endsAt;

export const shiftSchema = z
	.strictObject({
		id: guid,
		personID: guid,
		name: name.optional(),
		currentMember: z.boolean(),
		kind,
		leaveCategory: category.optional(),
		...period,
		cancelled: z.boolean(),
		revision: revision.optional()
	})
	.refine(ordered)
	.refine(
		(shift) => shift.kind === 'leave' || shift.leaveCategory === undefined
	) satisfies z.ZodType<Schemas['StaffShift']>;

export const shiftPageSchema = z.strictObject({
	shifts: z.array(shiftSchema).max(100),
	next: z.strictObject({ after: guid, afterStartsAt: minute }).optional()
}) satisfies z.ZodType<Schemas['StaffShiftPage']>;

const limits = { work: 24 * 60, leave: 93 * 24 * 60 };
const length = (value: { startsAt: string; endsAt: string }) =>
	(Date.parse(value.endsAt) - Date.parse(value.startsAt)) / 60_000;

export const registrationSchema = z
	.strictObject({ personID: guid, kind, leaveCategory: category.optional(), ...period })
	.refine(ordered)
	.refine((entry) => (entry.kind === 'leave') === (entry.leaveCategory !== undefined))
	.refine((entry) => length(entry) <= limits[entry.kind]) satisfies z.ZodType<
	Schemas['StaffShiftRegistration']
>;

export const changeSchema = z
	.strictObject({ expectedRevision, leaveCategory: category.optional(), ...period })
	.refine(ordered)
	.refine(
		(entry) => length(entry) <= limits[entry.leaveCategory ? 'leave' : 'work']
	) satisfies z.ZodType<Schemas['StaffShiftChangeRequest']>;

export const cancellationSchema = z.strictObject({ expectedRevision }) satisfies z.ZodType<
	Schemas['StaffShiftCancellation']
>;

export const changePageSchema = z.strictObject({
	changes: z
		.array(
			z.strictObject({
				revision,
				changedBy: guid,
				changedByName: name.optional(),
				leaveCategory: category.optional(),
				...period,
				cancelled: z.boolean(),
				recordedAt: instant
			})
		)
		.max(100),
	next: revision.optional()
}) satisfies z.ZodType<Schemas['StaffShiftChangePage']>;

export const memberSchema = z.strictObject({
	personID: guid,
	role: z.enum(['owner', 'manager', 'staff']),
	name: name.optional(),
	nameRevision: z.int().min(0).max(2_147_483_647)
}) satisfies z.ZodType<Schemas['StaffMember']>;

export const memberPageSchema = z.strictObject({
	members: z.array(memberSchema).max(100),
	next: guid.optional()
}) satisfies z.ZodType<Schemas['StaffMemberPage']>;

export const nameRequestSchema = z.strictObject({
	expectedRevision: z.int().min(0).max(2_147_483_646),
	name: z.string().trim().min(1).max(200)
}) satisfies z.ZodType<Schemas['StaffMemberNameRequest']>;

export type Shift = z.infer<typeof shiftSchema>;
export type Registration = z.infer<typeof registrationSchema>;
export type ChangeRequest = z.infer<typeof changeSchema>;
export type ShiftChange = z.infer<typeof changePageSchema>['changes'][number];
export type Member = z.infer<typeof memberSchema>;
