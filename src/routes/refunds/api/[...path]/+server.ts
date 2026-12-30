import { proxyRefunds } from '#lib/server/refunds-proxy.js';
import type { RequestHandler } from './$types';

const handle: RequestHandler = ({ request, url, params }) =>
	proxyRefunds(request, url, params.path ?? '');

export const GET = handle;
export const POST = handle;
