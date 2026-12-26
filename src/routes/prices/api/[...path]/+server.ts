import { proxyPrices } from '#lib/server/prices-proxy.js';
import type { RequestHandler } from './$types';

const handle: RequestHandler = ({ request, url, params }) =>
	proxyPrices(request, url, params.path ?? '');

export const GET = handle;
export const PUT = handle;
