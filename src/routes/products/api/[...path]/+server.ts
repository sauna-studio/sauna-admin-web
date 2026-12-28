import { proxyProducts } from '#lib/server/products-proxy.js';
import type { RequestHandler } from './$types';

const handle: RequestHandler = ({ request, url, params }) =>
	proxyProducts(request, url, params.path ?? '');

export const GET = handle;
export const POST = handle;
