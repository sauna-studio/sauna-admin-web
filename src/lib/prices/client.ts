import { staffClient, StaffFailure } from '#lib/staff/client.js';
import { priceChangePageSchema, priceSchema, type Price } from './schemas.js';

export function pricesClient(csrfToken: string, signal: AbortSignal) {
	const { api, header, change, read, facilities, products } = staffClient(
		'prices',
		csrfToken,
		signal
	);
	return {
		facilities,
		products,
		price: async (facilityID: string, productID: string): Promise<Price> =>
			read(
				await api.GET('/staff/facilities/{facilityID}/products/{productID}/price', {
					params: { path: { facilityID, productID }, header }
				}),
				priceSchema
			),
		changes: async (facilityID: string, productID: string, before?: number) =>
			read(
				await api.GET('/staff/facilities/{facilityID}/products/{productID}/price-changes', {
					params: { path: { facilityID, productID }, header, query: { limit: 20, before } }
				}),
				priceChangePageSchema
			),
		async change(facilityID: string, productID: string, from: Price, to: string): Promise<Price> {
			const price = read(
				await api.PUT('/staff/facilities/{facilityID}/products/{productID}/price', {
					params: { path: { facilityID, productID }, header: change },
					body: {
						unitPriceMinor: to,
						expectedUnitPriceMinor: from.unitPriceMinor,
						expectedRevision: from.revision
					}
				}),
				priceSchema
			);
			if (
				price.unitPriceMinor !== to ||
				price.currency !== from.currency ||
				price.revision !== from.revision + 1
			)
				throw new StaffFailure(503);
			return price;
		}
	};
}
