/** Enforce the browser mutation boundary before handing requests to a data transport. */
export function validateBrowserRequest(request: Request, applicationOrigin: string): Response | null {
  const headers = { 'Cache-Control': 'no-store', 'Content-Type': 'application/json' };
  const reject = (status: number, message: string) => new Response(JSON.stringify({ error: message }), { status, headers });
  if (request.method !== 'POST') return reject(405, 'Method not allowed.');
  if (request.headers.get('origin') !== applicationOrigin) return reject(403, 'Request origin not permitted.');
  const site = request.headers.get('sec-fetch-site');
  if (site && site !== 'same-origin' && site !== 'none') return reject(403, 'Request origin not permitted.');
  if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    return reject(415, 'JSON required.');
  }
  return null;
}

/** Bound actual streamed bytes too: Content-Length alone is not a trustworthy limit. */
export async function boundJsonRequest(request: Request, maxBytes = 262144): Promise<Request | Response> {
  const reader = request.body?.getReader();
  if (!reader) return new Response(null, { status: 400 });
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel();
        return Response.json({ error: 'Request too large.' }, { status: 413, headers: { 'Cache-Control': 'no-store' } });
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const body = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { body.set(chunk, offset); offset += chunk.byteLength; }
  return new Request(request.url, { method: request.method, headers: request.headers, body });
}

export function privateResponse(response: Response): Response {
  const headers = new Headers(response.headers);
  headers.set('Cache-Control', 'no-store');
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Vary', 'Cookie, Cf-Access-Jwt-Assertion');
  return new Response(response.body, { status: response.status, headers });
}
