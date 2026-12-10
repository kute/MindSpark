// The /api/gh route forwards GitHub REST for deployments whose browser cannot
// reach api.github.com. It is opt-in and must not become an open relay, so the
// origin rules are the part worth executing rather than grepping for.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { handleGhProxy } from '../worker/gh-proxy.js';

const ORIGIN = 'https://maps.example.com';
const env = { ALLOWED_ORIGIN: ORIGIN };

const call = (path, init) => {
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url, options });
    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json', Link: '<next>', 'Set-Cookie': 'a=b', Vary: 'Accept', 'access-control-allow-origin': '*' }
    });
  };
  const request = new Request('https://app.example.com' + path, init);
  return { calls, request, fetchImpl };
};

const proxy = (path, init, e = env, fetchImpl) => {
  const c = call(path, init);
  const responder = fetchImpl || c.fetchImpl;
  return handleGhProxy(c.request, e, new URL(c.request.url), responder).then(r => ({ res: r, calls: c.calls }));
};

describe('who may use /api/gh', () => {
  test('a worker with no ALLOWED_ORIGIN refuses, even with a matching Origin', async () => {
    const { res, calls } = await proxy('/api/gh/user', { headers: { Origin: ORIGIN } }, {});
    assert.equal(res.status, 501);
    assert.equal(calls.length, 0, 'nothing reaches GitHub');
    assert.equal(res.headers.get('access-control-allow-origin'), '', 'and no origin is reflected');
  });

  test('another origin is refused and the header is not reflected', async () => {
    const { res, calls } = await proxy('/api/gh/user', { headers: { Origin: 'https://evil.example' } });
    assert.equal(res.status, 403);
    assert.equal(calls.length, 0);
    assert.equal(res.headers.get('access-control-allow-origin'), ORIGIN);
  });

  test('a caller with neither Origin nor Sec-Fetch-Site is refused: that is curl, not the app', async () => {
    const { res, calls } = await proxy('/api/gh/user');
    assert.equal(res.status, 403);
    assert.equal(calls.length, 0);
  });

  test('a same-origin GET carries no Origin but says Sec-Fetch-Site, and is allowed', async () => {
    const { res, calls } = await proxy('/api/gh/user', { headers: { 'Sec-Fetch-Site': 'same-origin' } });
    assert.equal(res.status, 200);
    assert.equal(calls.length, 1);
  });

  test('a preflight from the configured origin is answered with this route policy', async () => {
    const { res } = await proxy('/api/gh/user', { method: 'OPTIONS', headers: { Origin: ORIGIN } });
    assert.equal(res.status, 204);
    assert.equal(res.headers.get('access-control-allow-origin'), ORIGIN);
    assert.match(res.headers.get('access-control-allow-headers'), /Authorization/);
  });

  test('a preflight from anywhere else is refused', async () => {
    const { res } = await proxy('/api/gh/user', { method: 'OPTIONS', headers: { Origin: 'https://evil.example' } });
    assert.equal(res.status, 403);
  });
});

describe('what it forwards', () => {
  test('the upstream host is fixed, whatever the path tries', async () => {
    for (const path of ['/api/gh/user', '/api/gh//evil.example/user', '/api/gh/..%2f..%2fevil', '/api/gh/user@evil.example']) {
      const { calls } = await proxy(path, { headers: { 'Sec-Fetch-Site': 'same-origin' } });
      assert.equal(calls.length, 1, path);
      assert.equal(new URL(calls[0].url).origin, 'https://api.github.com', path);
    }
  });

  test('path and query survive the hop', async () => {
    const { calls } = await proxy('/api/gh/repos/ada/mindspark-maps/contents/maps/a.json?ref=main', { headers: { 'Sec-Fetch-Site': 'same-origin' } });
    assert.equal(calls[0].url, 'https://api.github.com/repos/ada/mindspark-maps/contents/maps/a.json?ref=main');
  });

  test('the caller token is forwarded, nothing else of theirs is', async () => {
    await proxy('/api/gh/user', {
      headers: { 'Sec-Fetch-Site': 'same-origin', Authorization: 'token abc', 'X-Secret': 'nope' }
    });
    const h = (await proxy('/api/gh/user', {
      headers: { 'Sec-Fetch-Site': 'same-origin', Authorization: 'token abc', 'X-Secret': 'nope' }
    })).calls[0].options.headers;
    assert.equal(h.get('authorization'), 'token abc');
    assert.equal(h.get('x-secret'), null);
  });

  test('a write keeps its method and body', async () => {
    const { calls } = await proxy('/api/gh/repos/ada/x/contents/a.json', {
      method: 'PUT',
      headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'm' })
    });
    assert.equal(calls[0].options.method, 'PUT');
    assert.equal(await new Response(calls[0].options.body).text(), '{"message":"m"}');
  });
});

describe('what comes back', () => {
  test('GitHub CORS, Vary and cookie headers do not leak through', async () => {
    const { res } = await proxy('/api/gh/user', { headers: { 'Sec-Fetch-Site': 'same-origin' } });
    assert.equal(res.headers.get('access-control-allow-origin'), ORIGIN, 'ours, not the upstream *');
    assert.equal(res.headers.get('set-cookie'), null);
    assert.equal(res.headers.get('vary'), 'Origin');
    assert.equal(res.headers.get('link'), '<next>', 'ordinary headers survive');
  });

  test('a failing upstream is a 502, not an empty 200', async () => {
    const { res } = await proxy('/api/gh/user', { headers: { 'Sec-Fetch-Site': 'same-origin' } }, env, async () => {
      throw new TypeError('fetch failed');
    });
    assert.equal(res.status, 502);
    assert.equal((await res.json()).error, 'github unreachable');
  });
});
