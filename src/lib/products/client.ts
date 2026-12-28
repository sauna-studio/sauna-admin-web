import { staffClient, StaffFailure } from '#lib/staff/client.js';
import {
	settingsChangePageSchema,
	settingsSchema,
	type Settings,
	type SettingsRequest
} from './schemas.js';

export function productsClient(csrfToken: string, signal: AbortSignal) {
	const { api, header, change, read, facilities, products } = staffClient(
		'products',
		csrfToken,
		signal
	);
	return {
		facilities,
		products,
		settings: async (facilityID: string, productID: string): Promise<Settings> =>
			read(
				await api.GET('/staff/facilities/{facilityID}/products/{productID}/settings', {
					params: { path: { facilityID, productID }, header }
				}),
				settingsSchema
			),
		changes: async (facilityID: string, productID: string, before?: number) =>
			read(
				await api.GET('/staff/facilities/{facilityID}/products/{productID}/settings-changes', {
					params: { path: { facilityID, productID }, header, query: { limit: 20, before } }
				}),
				settingsChangePageSchema
			),
		async change(facilityID: string, productID: string, body: SettingsRequest): Promise<Settings> {
			const settings = read(
				await api.POST('/staff/facilities/{facilityID}/products/{productID}/settings-changes', {
					params: { path: { facilityID, productID }, header: change },
					body
				}),
				settingsSchema
			);
			// The API keeps the revision when its own normalization leaves nothing to change.
			if (![0, 1].includes(settings.revision - body.expectedRevision)) throw new StaffFailure(503);
			return settings;
		}
	};
}
