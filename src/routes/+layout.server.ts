import type { LayoutServerLoad } from './$types';

// Client-side navigation keeps the headers of the first page, so every page needs them.
export const load: LayoutServerLoad = ({ setHeaders }) => {
	setHeaders({
		'Content-Security-Policy': "frame-ancestors 'none'; object-src 'none'; base-uri 'self'",
		'X-Frame-Options': 'DENY'
	});
};
