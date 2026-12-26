import { proxySchedule } from '#lib/server/schedule-proxy.js';
import type { RequestHandler } from './$types';

const handle: RequestHandler = ({ request, url, params }) =>
	proxySchedule(request, url, params.path ?? '');

export const GET = handle;
export const POST = handle;
