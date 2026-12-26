import type { Facility, Product } from './schemas.js';

export const roleLabels: Record<Facility['role'], string> = {
	owner: 'オーナー',
	manager: '管理者',
	staff: 'スタッフ'
};

// The Swedish locale prints ISO-like dates without rearranging the parts.
const clock = new Intl.DateTimeFormat('sv-SE', {
	timeZone: 'Asia/Tokyo',
	dateStyle: 'short',
	timeStyle: 'short'
});
export const displayTime = (value: string) => clock.format(new Date(value));

/** Names need not be unique within a facility. */
export const productName = (item: Product, products: Product[]) =>
	products.some((other) => other.id !== item.id && other.name === item.name)
		? `${item.name}（ID末尾 ${item.id.slice(-4)}）`
		: item.name;
