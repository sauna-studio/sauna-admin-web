import type { Facility } from './schemas.js';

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
