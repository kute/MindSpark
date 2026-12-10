// GitHub REST proxy for deployments whose browser cannot reach
// api.github.com (filtered network, corporate proxy, DNS block). The app calls
// /api/gh/<path> on its own origin and this forwards to the fixed upstream, so
// nothing about the feature changes for deployments that leave it unset.
//
// Who may call it:
//   - only a deployment that configured ALLOWED_ORIGIN, so a worker left at the
//     default cannot be borrowed as an open relay;
//   - a cross-origin page only with Origin === ALLOWED_ORIGIN;
//   - a same-origin page, whose GETs carry no Origin, with
//     Sec-Fetch-Site: same-origin. A plain curl sends neither and is refused.
//
// What it forwards: the caller's own Authorization header and a small allowlist
// of API headers. Nothing is stored. The upstream host is fixed, so //, .. or @
// in the path cannot move it. GitHub's CORS, Vary and cookie headers are
// dropped, so this route's own policy is the one the browser sees.

const FORWARDED = [
  'authorization',
  'accept',
  'content-type',
  'if-match',
  'if-none-match',
  'x-github-api-version'
];

export async function handleGhProxy(request, env, url, fetchImpl) {
  const send = fetchImpl || fetch;
  const allowed = String((env && env.ALLOWED_ORIGIN) || '').replace(/\/+$/, '');
  const origin = request.headers.get('Origin') || '';
  const sameOrigin = request.headers.get('Sec-Fetch-Site') === 'same-origin';
  const mayUse = !!allowed && (origin === allowed || (origin === '' && sameOrigin));

  const cors = {
    'Access-Control-Allow-Origin': allowed,
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Accept, Content-Type, If-Match, If-None-Match, X-GitHub-Api-Version',
    'Access-Control-Expose-Headers': 'Link, ETag, X-RateLimit-Remaining, X-RateLimit-Reset',
    'Vary': 'Origin'
  };
  const json = (status, body) => new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, 'Content-Type': 'application/json' }
  });

  // No ALLOWED_ORIGIN means the deployer never opted in. Refuse rather than
  // reflect whatever origin asked.
  if (!allowed) return json(501, { error: 'proxy not configured' });
  if (request.method === 'OPTIONS') {
    return mayUse ? new Response(null, { status: 204, headers: cors }) : json(403, { error: 'origin not allowed' });
  }
  if (!mayUse) return json(403, { error: 'origin not allowed' });

  const target = 'https://api.github.com' + url.pathname.slice('/api/gh'.length) + url.search;
  const headers = new Headers({ 'User-Agent': 'MindSpark', 'Accept': 'application/vnd.github+json' });
  for (const name of FORWARDED) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }

  const init = { method: request.method, headers };
  if (request.method !== 'GET' && request.method !== 'HEAD') init.body = await request.arrayBuffer();

  let upstream;
  try {
    upstream = await send(target, init);
  } catch (e) {
    return json(502, { error: 'github unreachable' });
  }

  const out = new Headers(cors);
  for (const [key, value] of upstream.headers) {
    if (key === 'set-cookie' || key === 'content-encoding' || key === 'content-length'
      || key === 'transfer-encoding' || key === 'vary' || key.startsWith('access-control-')) continue;
    out.set(key, value);
  }
  out.set('Vary', 'Origin');
  return new Response(upstream.body, { status: upstream.status, headers: out });
}
