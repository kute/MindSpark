// GitHub REST can be proxied through a deployment's own Worker so a browser on
// a filtered network only talks to its own origin. The proxy lookup belongs to
// the GitHub descriptor (AGENTS.md rule 3), and it is opt-in: blank is the
// direct api.github.com base every existing deployment uses.
import { test, describe, after } from 'node:test';
import assert from 'node:assert/strict';
import { loadFns, extractConst } from './helpers/load-app-fns.mjs';

const SHIPPED = extractConst('GH_OAUTH');
const FORGES = extractConst('FORGES');

const at = (href) => { const u = new URL(href); return { origin: u.origin, hostname: u.hostname }; };

const base = (location, GH_OAUTH) =>
  loadFns(['ghApiProxy', 'oauthConfigured'], { GH_OAUTH, location }).ghApiProxy();

// Descriptor methods reach for the helper by its global name, the same way they
// reach for FORGES in the session tests; put the shipped function there.
const wireDescriptor = (location, GH_OAUTH) => {
  globalThis.ghApiProxy = loadFns(['ghApiProxy', 'oauthConfigured'], { GH_OAUTH, location }).ghApiProxy;
};
after(() => { delete globalThis.ghApiProxy; });

describe('ghApiProxy - opt-in, and only in the shapes it can honour', () => {
  test('the shipped config is blank, so every existing deployment keeps the direct base', () => {
    assert.equal(SHIPPED.apiProxy, '');
    assert.equal(base(at('https://mindspark.githubpage.workers.dev'), SHIPPED), '');
    wireDescriptor(at(SHIPPED.appOrigin), SHIPPED);
    assert.equal(FORGES.github.apiBase(), 'https://api.github.com');
  });

  test('a same-origin path resolves against the page, on any host', () => {
    const cfg = { ...SHIPPED, apiProxy: '/api/gh' };
    assert.equal(base(at('https://maps.example.com'), cfg), 'https://maps.example.com/api/gh');
    assert.equal(base(at('https://fork.example.org/app'), cfg), 'https://fork.example.org/api/gh');
  });

  test('an absolute worker URL is used on the deployment that pinned its origin', () => {
    const cfg = { ...SHIPPED, appOrigin: 'https://maps.example.com', apiProxy: 'https://w.example.workers.dev/api/gh/' };
    assert.equal(base(at('https://maps.example.com'), cfg), 'https://w.example.workers.dev/api/gh');
  });

  test('a copy that did not pin its origin never inherits an absolute worker URL', () => {
    // The #43 failure mode: a fork copying public/ must not send its users'
    // tokens through the worker named in someone else's config.
    const cfg = { ...SHIPPED, apiProxy: 'https://w.example.workers.dev/api/gh' };
    assert.equal(base(at('https://someone.github.io'), cfg), '');
    assert.equal(base(at('http://localhost:3000'), cfg), '');
  });

  test('the descriptor is what CloudStore asks, so the proxy needs no branch there', () => {
    const cfg = { ...SHIPPED, appOrigin: 'https://maps.example.com', apiProxy: '/api/gh' };
    wireDescriptor(at('https://maps.example.com'), cfg);
    assert.equal(FORGES.github.apiBase(), 'https://maps.example.com/api/gh');
    assert.equal(FORGES.gitea.apiBase('https://git.example.com'), 'https://git.example.com/api/v1',
      'another forge is untouched');
  });
});
