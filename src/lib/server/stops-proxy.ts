import { z } from 'zod';
import {
	affectedPageSchema,
	facilityPageSchema,
	resourcePageSchema,
	stopPageSchema,
	stopRequestSchema,
	stopSchema
} from '#lib/stops/schemas.js';
import { authOrigin } from './auth-proxy.js';
import { bodyLimit, boundedBody, discard } from './proxy-body.js';

const cookieName = '__Host-sauna-staff-session';
const token = /^[A-Za-z0-9_-]{43}$/;
const guid = z.guid();
// A page of affected bookings can list many allocations each.
const replyLimit = 1024 * 1024;
const responseHeaders = {
	'Cache-Control': 'no-store',
	Pragma: 'no-cache',
	'X-Content-Type-Options': 'nosniff'
};
const page = {
	limit: z
		.string()
		.regex(/^(?:[1-9][0-9]?|100)$/)
		.optional(),
	after: guid.optional()
};
const minute = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00Z$/);
const pageQuery = z.strictObject(page);
const periodQuery = z.strictObject({ ...page, startsAt: minute, endsAt: minute });
type Target = {
	output: z.ZodType;
	query?: z.ZodType;
	facilityID?: string;
	registers?: boolean;
};

function failure(status: number) {
	return Response.json(
		{ message: '設備の停止に関する操作を完了できませんでした。' },
		{ status, headers: responseHeaders }
	);
}

function route(method: string, path: string): Target | null {
	const [area, root, facilityID, resource, id, action, ...rest] = path.split('/');
	if (area !== 'staff' || root !== 'facilities' || rest.length) return null;
	const get = method === 'GET';
	if (facilityID === undefined)
		return get ? { output: facilityPageSchema, query: pageQuery } : null;
	if (!guid.safeParse(facilityID).success) return null;
	if (resource === 'inventory-resources' && id === undefined)
		return get ? { output: resourcePageSchema, query: pageQuery, facilityID } : null;
	if (resource !== 'inventory-blocks') return null;
	if (id === undefined) {
		if (get) return { output: stopPageSchema, query: periodQuery, facilityID };
		return method === 'POST' ? { output: stopSchema, facilityID, registers: true } : null;
	}
	if (!guid.safeParse(id).success) return null;
	if (action === 'release') return method === 'POST' ? { output: stopSchema, facilityID } : null;
	if (action === 'affected-bookings')
		return get ? { output: affectedPageSchema, query: pageQuery, facilityID } : null;
	return null;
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

const inFacility = (value: unknown, facilityID: string) => {
	const stop = stopSchema.safeParse(value);
	return !stop.success || stop.data.facilityID.toLowerCase() === facilityID.toLowerCase();
};

/** Forwards only the fixed staff operations for stops. The API decides who may do what. */
export async function proxyStops(
	request: Request,
	url: URL,
	path: string,
	fetcher: typeof fetch = fetch
): Promise<Response> {
	const input = request.headers;
	const target = route(request.method, path);
	const read = request.method === 'GET';
	if (
		!target ||
		url.origin !== authOrigin ||
		input.get('Host') !== new URL(authOrigin).host ||
		url.pathname !== `/stops/api/${path}`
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
	if (target.registers) {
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
	if (target.registers) {
		if (!jsonType(input)) return failure(400);
		try {
			if (!stopRequestSchema.safeParse(decode(body)).success) return failure(400);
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
		if (!result.success) return failure(503);
		const { facilityID } = target;
		if (facilityID) {
			const stops = stopPageSchema.safeParse(result.data).data?.blocks ?? [result.data];
			if (!stops.every((stop) => inFacility(stop, facilityID))) return failure(503);
		}
		return Response.json(result.data, { headers: responseHeaders });
	} catch {
		return failure(503);
	}
}
