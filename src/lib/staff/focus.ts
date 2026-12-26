import { tick } from 'svelte';

export interface Screen {
	readonly notice: string;
}

/** Moves to the first of these elements that exists. */
export async function focus(...ids: string[]) {
	await tick();
	if (document.hidden) return;
	const found = ids.map((id) => document.getElementById(id)).find((item) => item);
	found?.focus();
}

/** Moves to the notice when there is one, otherwise back to where the person was. */
export async function settle(view: Screen, work: Promise<void>, ...rest: string[]) {
	await work;
	await focus(...(view.notice ? [] : rest), 'notice');
}
