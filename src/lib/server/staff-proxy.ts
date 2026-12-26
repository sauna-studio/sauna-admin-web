import { z } from 'zod';
import { authOrigin } from './auth-proxy.js';
import { bodyLimit, boundedBody, discard } from './proxy-body.js';

const cookieName = '__Host-sauna-staff-session';
const token = /^[A-Za-z0-9_-]{43}$/;
// A page of affected bookings can list many allocations each.
const replyLimit = 1024 * 1024;
const responseHeaders = {
	'Cache-Control': 'no-store',
	Pragma: 'no-cache',
	'X-Content-Type-Options': 'nosniff'
};
export const limitQuery = z
	.string()
	.regex(/^(?:[1-9][0-9]?|100)$/)
	.optional();

/** What one route accepts and returns. Anything not listed here is refused. */
export type Target = {
	output: z.ZodType;
	query?: z.ZodType;
	input?: z.ZodType;
	idempotent?: boolean;
	/** Whether a valid reply is about the requested facility. */
	belongs?: (reply: unknown) => boolean;
};
export type Screen = {
	/** The page that owns the proxy at `/<name>/api`. */
	name: string;
	route: (method: string, path: string) => Target | null;
};

function failure(status: number) {
	return Response.json(
		{ message: 'スタッフ用の操作を完了できませんでした。' },
		{ status, headers: responseHeaders }
	);
}

function validQuery(target: Target, url: URL) {
	const entries = [...url.searchParams];
	if (!target.query) return url.search === '';
	return (
		new Set(entries.map(([name]) => name)).size === entries.length &&
		target.query.safeParse(Object.fromEntries(entries)).success
	);
}

function jsonType(headers: Headers) {
	return headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() === 'application/json';
}

function decode(bytes: Uint8Array): unknown {
	return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
}

/** Forwards only the routes of one screen. The API decides who may do what. */
export async function proxyStaff(
	screen: Screen,
	request: Request,
	url: URL,
	path: string,
	fetcher: typeof fetch = fetch
): Promise<Response> {
	const input = request.headers;
	const target = screen.route(request.method, path);
	const read = request.method === 'GET';
	if (
		!target ||
		url.origin !== authOrigin ||
		input.get('Host') !== new URL(authOrigin).host ||
		url.pathname !== `/${screen.name}/api/${path}`
	)
		return failure(404);
	const origin = input.get('Origin');
	if (
		input.get('Sec-Fetch-Site') !== 'same-origin' ||
		(origin !== authOrigin && !(read && origin === null))
	)
		return failure(403);
	if (read) {
		// Same-origin GET fetches may omit Origin. Navigation and subresources are not API clients.
		const mode = input.get('Sec-Fetch-Mode');
		if ((mode !== 'same-origin' && mode !== 'cors') || input.get('Sec-Fetch-Dest') !== 'empty')
			return failure(403);
	}
	if (!validQuery(target, url)) return failure(400);

	const sessions = (input.get('Cookie') ?? '')
		.split(';')
		.map((cookie) => cookie.trim())
		.filter((cookie) => cookie.startsWith(cookieName + '='));
	if (!sessions.length) return failure(401);
	if (sessions.length !== 1 || !token.test(sessions[0].slice(cookieName.length + 1)))
		return failure(400);
	const headers = new Headers({ Origin: authOrigin, Cookie: sessions[0] });
	if (!read) {
		const csrf = input.get('X-Sauna-CSRF');
		if (!csrf || !token.test(csrf)) return failure(403);
		headers.set('X-Sauna-CSRF', csrf);
	}
	const key = input.get('Idempotency-Key');
	if (target.idempotent) {
		if (!key || !z.uuidv4().safeParse(key).success) return failure(400);
		headers.set('Idempotency-Key', key);
	} else if (key !== null) return failure(400);

	const declared = input.get('Content-Length');
	if (declared !== null && (!/^\d+$/.test(declared) || Number(declared) > bodyLimit))
		return failure(413);
	if (input.has('Content-Encoding')) return failure(400);
	const signal = AbortSignal.any([request.signal, AbortSignal.timeout(10_000)]);
	let body: Uint8Array;
	try {
		signal.throwIfAborted();
		body = await boundedBody(request.body, signal);
	} catch {
		return failure(signal.aborted ? 503 : 413);
	}
	if (target.input) {
		if (!jsonType(input)) return failure(400);
		try {
			if (!target.input.safeParse(decode(body)).success) return failure(400);
		} catch {
			return failure(400);
		}
		headers.set('Content-Type', 'application/json');
	} else if (body.length) return failure(400);

	try {
		const upstream = await fetcher(`http://127.0.0.1:8080/${path}${url.search}`, {
			method: request.method,
			headers,
			// Re-encoding would hide duplicate keys from the API's strict decoder.
			body: body.length ? new Uint8Array(body).buffer : undefined,
			cache: 'no-store',
			redirect: 'error',
			signal
		});
		if (upstream.status !== 200 || upstream.redirected || !jsonType(upstream.headers)) {
			discard(upstream.body);
			const known = [400, 401, 403, 404, 409, 413, 429].includes(upstream.status);
			return failure(known ? upstream.status : 503);
		}
		const result = target.output.safeParse(
			decode(await boundedBody(upstream.body, signal, replyLimit))
		);
		if (!result.success || target.belongs?.(result.data) === false) return failure(503);
		return Response.json(result.data, { headers: responseHeaders });
	} catch {
		return failure(503);
	}
}
