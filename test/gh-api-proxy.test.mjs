// Sign-in reads the GitHub API. When the deployment has its own Worker on the
// same origin, these requests must go through it (/api/gh) rather than straight
// to api.github.com: a browser on a filtered network otherwise fails with
// "Could not reach GitHub" even though the app itself loads fine. Everywhere
// without a Worker the direct URL stays, because there is nothing to proxy
// through and GitHub Pages must keep working.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { loadFns, extractConst } from './helpers/load-app-fns.mjs';

const SHIPPED = extractConst('GH_OAUTH');

const base = (location, GH_OAUTH) =>
  loadFns(['githubApiBase', 'oauthConfigured'], { GH_OAUTH, location }).githubApiBase();

const at = (origin, hostname) => ({ origin, hostname: hostname || new URL(origin).hostname });

describe('githubApiBase - same-origin proxy when the deployment has a Worker', () => {
  test('the canonical origin is proxied through its own /api/gh', () => {
    assert.equal(base(at(SHIPPED.appOrigin), SHIPPED), SHIPPED.appOrigin + SHIPPED.apiProxy);
  });

  test('the proxy path ships set, and is absolute', () => {
    assert.equal(typeof SHIPPED.apiProxy, 'string');
    assert.match(SHIPPED.apiProxy, /^\/[A-Za-z0-9/_-]*$/, 'apiProxy is a same-origin path');
  });

  test('a copy elsewhere stays direct (no Worker to proxy through)', () => {
    for (const o of ['http://localhost:8765', 'http://127.0.0.1:3000', 'https://someone.github.io', 'https://fork.example.org']) {
      assert.equal(base(at(o, o.includes('github.io') ? 'someone.github.io' : undefined), SHIPPED),
        'https://api.github.com', o);
    }
  });

  test('a deployment that leaves apiProxy blank is direct, not a broken path', () => {
    const direct = { ...SHIPPED, apiProxy: '' };
    assert.equal(base(at(SHIPPED.appOrigin), direct), 'https://api.github.com');
  });
});

describe('the Worker actually serves the proxy path', () => {
  test('oauth-worker.js routes /api/gh to a fixed api.github.com upstream', async () => {
    const { readFileSync } = await import('node:fs');
    const { fileURLToPath } = await import('node:url');
    const { dirname, join } = await import('node:path');
    const root = join(dirname(fileURLToPath(import.meta.url)), '..');
    const src = readFileSync(join(root, 'worker', 'oauth-worker.js'), 'utf8');
    assert.match(src, /url\.pathname\.startsWith\('\/api\/gh\/'\)/, 'the route is registered');
    assert.match(src, /'https:\/\/api\.github\.com' \+ url\.pathname\.slice\('\/api\/gh'\.length\)/,
      'the upstream host is fixed, the path is taken from the request');
    assert.match(src, /origin !== allowed/, 'another origin cannot borrow the proxy');
  });
});
