import { proxyShifts } from '#lib/server/shifts-proxy.js';
import type { RequestHandler } from './$types';

const handle: RequestHandler = ({ request, url, params }) =>
	proxyShifts(request, url, params.path ?? '');

export const GET = handle;
export const POST = handle;
export const PUT = handle;
