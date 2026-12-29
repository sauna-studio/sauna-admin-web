import { proxyMessages } from '#lib/server/messages-proxy.js';
import type { RequestHandler } from './$types';

const handle: RequestHandler = ({ request, url, params }) =>
	proxyMessages(request, url, params.path ?? '');

export const GET = handle;
export const POST = handle;
