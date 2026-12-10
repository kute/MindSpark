// Descriptor methods reach for shared helpers by their global name, the same way
// they reach for FORGES. A harness that lifts FORGES or CloudStore out of
// app.js therefore has to put ghApiProxy in scope; this installs the shipped
// function with a location that leaves the proxy off, so GitHub keeps the
// direct api.github.com base unless a test configures it.
import { loadFns, extractConst } from './load-app-fns.mjs';

export function installGhApiProxy() {
  const GH_OAUTH = extractConst('GH_OAUTH');
  const location = { origin: 'https://app.example', hostname: 'app.example' };
  globalThis.ghApiProxy = loadFns(['ghApiProxy', 'oauthConfigured'], { GH_OAUTH, location }).ghApiProxy;
}
