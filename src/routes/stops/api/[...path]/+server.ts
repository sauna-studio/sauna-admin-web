import { proxyStops } from '#lib/server/stops-proxy.js';
import type { RequestHandler } from './$types';

const handle: RequestHandler = ({ request, url, params }) =>
	proxyStops(request, url, params.path ?? '');

export const GET = handle;
export const POST = handle;
