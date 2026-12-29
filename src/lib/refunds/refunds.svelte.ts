import type { Facility } from '#lib/staff/schemas.js';
import { StaffPage } from '#lib/staff/staff-page.svelte.js';
import { refundsClient } from './client.js';
import type { Position, Refund } from './schemas.js';

type Client = ReturnType<typeof refundsClient>;
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

export class RefundsView extends StaffPage<Client> {
	/** Latest cancellation first. */
	refunds = $state.raw<Refund[]>([]);
	next = $state.raw<Position | null>(null);
	onlyAttention = $state(true);
	private asked: boolean | null = null;

	protected connect = refundsClient;

	protected clear() {
		this.refunds = [];
		this.next = null;
	}

	protected async read(api: Client, facility: Facility) {
		const attention = this.asked ?? this.onlyAttention;
		const page = await api.refunds(facility.id, attention);
		return () => {
			this.onlyAttention = attention;
			this.refunds = page.cancellations;
			this.next = page.next ?? null;
		};
	}

	filter(attention: boolean) {
		const { facility } = this;
		if (!facility || this.busy) return Promise.resolve();
		return this.run(async (api, signal) => {
			this.asked = attention;
			try {
				await this.load(api, signal, facility);
			} finally {
				this.asked = null;
			}
		});
	}

	more() {
		const { facility, next } = this;
		if (!facility || !next) return Promise.resolve();
		return this.run(async (api, signal) => {
			const page = await api.refunds(facility.id, this.onlyAttention, next);
			await this.authorize(signal);
			const known = (item: Refund) =>
				this.refunds.some((other) => same(other.reservationID, item.reservationID));
			this.refunds = [...this.refunds, ...page.cancellations.filter((item) => !known(item))];
			this.next = page.next ?? null;
		});
	}
}
