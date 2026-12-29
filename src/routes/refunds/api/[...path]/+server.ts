import { proxyRefunds } from '#lib/server/refunds-proxy.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ request, url, params }) =>
	proxyRefunds(request, url, params.path ?? '');
