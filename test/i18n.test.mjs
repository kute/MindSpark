// The i18n layer is small enough that its behaviour is the contract: which
// locale a browser gets, what a missing entry falls back to, and what happens
// to the marked shell text. These tests evaluate the SHIPPED public/i18n.js in
// a fresh scope (the appended return only exposes its top-level bindings) so a
// change in resolution, interpolation or DOM writing fails here.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { loadFns, loadT, extractConst } from './helpers/load-app-fns.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = p => readFileSync(join(ROOT, p), 'utf8');
const I18N = read('public/i18n.js');
const HTML = read('public/index.html');
const APP = read('public/app.js');
const SW = read('public/sw.js');
const HELPER = read('test/helpers/load-app-fns.mjs');

/**
 * Evaluate the real i18n.js with stub browser globals. The trailing return
 * exposes its own bindings without copying logic, and because the whole file
 * runs once, `let i18nLocale` stays shared by setLocale() and getLocale().
 */
function loadI18n({ storage = {}, languages = ['en-US'], language = 'en-US', document = null } = {}) {
  const warnings = [];
  const localStorage = {
    getItem: k => (Object.prototype.hasOwnProperty.call(storage, k) ? storage[k] : null),
    setItem: (k, v) => { storage[k] = String(v); },
    removeItem: k => { delete storage[k]; },
  };
  const navigator = { languages, language };
  const factory = new Function('localStorage', 'navigator', 'document', 'console', I18N + `
return { I18N_MESSAGES, normalizeLocaleTag, resolveLocale, browserLocalePreference, browserLanguages,
  detectLocale, getLocale, setLocale, syncHtmlLang, t, applyStaticTranslations, formatNumber, formatDate, formatRelativeTime };`);
  const api = factory(localStorage, navigator, document, { warn: (...a) => warnings.push(a.join(' ')), log() {}, error() {} });
  return { ...api, storage, warnings };
}

describe('locale resolution', () => {
  test('auto follows the first supported browser language', () => {
    assert.equal(loadI18n({ languages: ['zh-Hans-CN', 'en-US'] }).getLocale(), 'zh-CN');
    assert.equal(loadI18n({ languages: ['zh-CN'] }).getLocale(), 'zh-CN');
    assert.equal(loadI18n({ languages: ['fr-FR', 'en-GB'] }).getLocale(), 'en');
    assert.equal(loadI18n({ languages: [] , language: 'zh-SG' }).getLocale(), 'zh-CN');
  });

  test('traditional Chinese falls back to English until a catalogue exists', () => {
    for (const tag of ['zh-TW', 'zh-HK', 'zh-MO', 'zh-Hant', 'zh-Hant-TW']) {
      assert.equal(loadI18n({ languages: [tag] }).getLocale(), 'en', tag);
    }
  });

  test('a stored preference wins over the browser; invalid values mean English', () => {
    assert.equal(loadI18n({ storage: { 'mindspark:lang': 'zh-CN' }, languages: ['en-US'] }).getLocale(), 'zh-CN');
    assert.equal(loadI18n({ storage: { 'mindspark:lang': 'en' }, languages: ['zh-CN'] }).getLocale(), 'en');
    assert.equal(loadI18n({ storage: { 'mindspark:lang': 'de' } }).getLocale(), 'en');
    assert.equal(loadI18n({ storage: { 'mindspark:lang': 'auto' }, languages: ['zh-Hans'] }).getLocale(), 'zh-CN');
  });

  test('normalizeLocaleTag only maps the tags the catalogue can serve', () => {
    const { normalizeLocaleTag } = loadI18n();
    assert.equal(normalizeLocaleTag('zh_CN'), 'zh-CN');
    assert.equal(normalizeLocaleTag('zh-Hans-SG'), 'zh-CN');
    assert.equal(normalizeLocaleTag('zh-Hant'), 'en');
    assert.equal(normalizeLocaleTag('en-AU'), 'en');
    assert.equal(normalizeLocaleTag('fr'), null);
    assert.equal(normalizeLocaleTag(''), null);
  });

  test('the root lang attribute follows the locale', () => {
    const attrs = {};
    const document = { documentElement: { setAttribute: (k, v) => { attrs[k] = v; } } };
    const i = loadI18n({ storage: { 'mindspark:lang': 'zh-CN' }, document });
    assert.equal(attrs.lang, 'zh-CN');
    assert.equal(i.setLocale('en'), 'en');
    assert.equal(attrs.lang, 'en');
  });
});

describe('messages, fallback and interpolation', () => {
  test('a missing entry returns the English call-site text and warns once per key', () => {
    const i = loadI18n({ storage: { 'mindspark:lang': 'zh-CN' } });
    assert.equal(i.t('greet.save', 'Saved'), 'Saved');
    assert.equal(i.t('greet.save', 'Saved'), 'Saved');
    assert.equal(i.warnings.length, 1, 'one warning per missing key, not per render');
    assert.match(i.warnings[0], /greet\.save/);
  });

  test('named placeholders interpolate; the number is formatted, not concatenated', () => {
    const i = loadI18n({ storage: { 'mindspark:lang': 'zh-CN' } });
    assert.equal(i.t('greet.name', 'Hello {name}', { name: 'Ada' }), 'Hello Ada');
    assert.equal(i.t('search.found', '{count} found', { count: 1234 }), '1,234 found');
    assert.equal(i.t('greet.name', 'Hello {name}', {}), 'Hello {name}', 'a missing value is left visible, never undefined');
  });

  test('a translated entry whose placeholders drift falls back to English', () => {
    const i = loadI18n({ storage: { 'mindspark:lang': 'zh-CN' } });
    i.I18N_MESSAGES['zh-CN']['greet.name'] = '你好 {who}';
    assert.equal(i.t('greet.name', 'Hello {name}', { name: 'Ada' }), 'Hello Ada');
    assert.equal(i.warnings.length, 1);
    assert.match(i.warnings[0], /placeholder/i);
  });

  test('plural forms come from Intl.PluralRules and Chinese uses other', () => {
    const en = loadI18n();
    const english = { one: '{count} match', other: '{count} matches' };
    assert.equal(en.t('search.matches', english, { count: 1 }), '1 match');
    assert.equal(en.t('search.matches', english, { count: 2 }), '2 matches');
    const zh = loadI18n({ storage: { 'mindspark:lang': 'zh-CN' } });
    zh.I18N_MESSAGES['zh-CN']['search.matches'] = { other: '找到 {count} 项' };
    assert.equal(zh.t('search.matches', english, { count: 1 }), '找到 1 项');
    assert.equal(zh.t('search.matches', english, { count: 2 }), '找到 2 项');
  });
});

describe('static shell translation', () => {
  function element({ text = '', attrs = {}, children = [], i18n = null, i18nAttr = null } = {}) {
    return {
      textContent: text, children, attrs,
      getAttribute(k) {
        if (k === 'data-i18n') return i18n;
        if (k === 'data-i18n-attr') return i18nAttr;
        return Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null;
      },
      setAttribute(k, v) { attrs[k] = String(v); },
    };
  }

  test('text, the four supported attributes and rich blocks are handled by their own rules', () => {
    const lang = [];
    const textEl = element({ text: 'Saved', i18n: 'save.saved' });
    const attrEl = element({ attrs: { title: 'Search', 'aria-label': 'Search', placeholder: 'Find', 'data-placeholder': 'Find' },
      i18nAttr: 'title:search.hint;aria-label:search.label;placeholder:search.find;data-placeholder:search.find' });
    const richEl = element({ text: 'Your maps are saved', i18n: 'login.repoIntro', children: [{}] });
    const ignored = element({ attrs: { onclick: 'alert(1)' }, i18nAttr: 'onclick:search.hint' });
    const els = [textEl, attrEl, richEl, ignored];
    const document = {
      nodeType: 9,
      documentElement: { setAttribute: (k, v) => { lang.push([k, v]); } },
      querySelectorAll: () => els,
    };
    const i = loadI18n({ storage: { 'mindspark:lang': 'zh-CN' }, document });
    Object.assign(i.I18N_MESSAGES['zh-CN'], {
      'save.saved': '已保存', 'search.hint': '搜索', 'search.label': '搜索标签', 'search.find': '查找节点',
    });
    i.applyStaticTranslations(document);
    assert.equal(textEl.textContent, '已保存');
    assert.equal(attrEl.attrs.title, '搜索');
    assert.equal(attrEl.attrs['aria-label'], '搜索标签');
    assert.equal(attrEl.attrs.placeholder, '查找节点');
    assert.equal(attrEl.attrs['data-placeholder'], '查找节点');
    assert.equal(richEl.textContent, 'Your maps are saved', 'a rich block keeps its child elements and text');
    assert.equal(ignored.attrs.onclick, 'alert(1)', 'an attribute outside the allowlist is not written');
    assert.deepEqual(lang.at(-1), ['lang', 'zh-CN']);
  });

  test('the English original is cached, so switching back does not translate the translation', () => {
    const el = element({ text: 'Saved', i18n: 'save.saved' });
    const document = { nodeType: 9, documentElement: { setAttribute() {} }, querySelectorAll: () => [el] };
    const i = loadI18n({ storage: { 'mindspark:lang': 'zh-CN' }, document });
    i.I18N_MESSAGES['zh-CN']['save.saved'] = '已保存';
    i.applyStaticTranslations(document);
    assert.equal(el.textContent, '已保存');
    i.setLocale('en');
    i.applyStaticTranslations(document);
    assert.equal(el.textContent, 'Saved');
  });

  test('dictionary text is plain text, never HTML', () => {
    const el = element({ text: 'Saved', i18n: 'save.saved' });
    const document = { nodeType: 9, documentElement: { setAttribute() {} }, querySelectorAll: () => [el] };
    const i = loadI18n({ storage: { 'mindspark:lang': 'zh-CN' }, document });
    i.I18N_MESSAGES['zh-CN']['save.saved'] = '<b>已保存</b>';
    i.applyStaticTranslations(document);
    assert.equal(el.textContent, '<b>已保存</b>');
    assert.doesNotMatch(I18N, /data-i18n-html/);
  });
});

describe('Intl formatting uses the app locale, not the browser default', () => {
  const date = new Date('2026-12-10T12:00:00Z');
  const dateOptions = { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' };

  test('numbers', () => {
    const zh = loadI18n({ storage: { 'mindspark:lang': 'zh-CN' } });
    assert.equal(zh.formatNumber(1234567.89), new Intl.NumberFormat('zh-CN').format(1234567.89));
  });

  test('dates', () => {
    const zh = loadI18n({ storage: { 'mindspark:lang': 'zh-CN' } });
    assert.equal(zh.formatDate(date, dateOptions), new Intl.DateTimeFormat('zh-CN', dateOptions).format(date));
  });

  test('relative time', () => {
    const zh = loadI18n({ storage: { 'mindspark:lang': 'zh-CN' } });
    const en = loadI18n();
    const zhText = zh.formatRelativeTime(-1, 'day');
    assert.equal(zhText, new Intl.RelativeTimeFormat('zh-CN', { numeric: 'auto' }).format(-1, 'day'));
    assert.notEqual(zhText, en.formatRelativeTime(-1, 'day'));
  });
});

describe('dynamic call sites keep their English wording', () => {
  const t = loadT();
  test('save state, search counts and the screen-reader announcement', () => {
    assert.equal(t('save.saved', 'Saved'), 'Saved');
    assert.equal(t('save.conflict', 'Conflict'), 'Conflict');
    assert.equal(t('search.found', '{count} found', { count: 2 }), '2 found');
    assert.equal(t('search.position', '{pos} / {total}', { pos: 1, total: 5 }), '1 / 5');
    assert.equal(t('a11y.node', '{name}, level {level}', { name: 'Plan', level: 1 }), 'Plan, level 1');
    assert.equal(t('a11y.children', { one: '{count} child', other: '{count} children' }, { count: 1 }), '1 child');
    assert.equal(t('a11y.children', { one: '{count} child', other: '{count} children' }, { count: 2 }), '2 children');
    assert.equal(t('save.cloudOffline', 'Couldn’t sync to {forge} just now - your changes are saved on this device and will retry.', { forge: 'GitLab' }),
      'Couldn’t sync to GitLab just now - your changes are saved on this device and will retry.');
  });

  test('every t() key in app.js has a stable semantic shape', () => {
    const keys = new Set();
    for (const m of APP.matchAll(/\bt\('([^']+)'/g)) keys.add(m[1]);
    assert.ok(keys.size >= 10, 'expected the migrated call sites, found ' + keys.size);
    for (const key of keys) assert.match(key, /^[a-z][A-Za-z0-9]*(?:\.[A-Za-z0-9]+)+$/, key);
    assert.ok(keys.has('save.saved') && keys.has('search.found') && keys.has('a11y.node'));
  });
});

describe('mindspark:lang is a preference like any other', () => {
  const PREFS = extractConst('PREFS');

  test('the registry row exists in Appearance and reports the default', () => {
    const row = PREFS.find(r => r.key === 'mindspark:lang');
    assert.ok(row, 'no PREFS row for mindspark:lang');
    assert.equal(row.kind, 'pref');
    assert.equal(row.section, 'Appearance');
    assert.match(row.show(''), /auto/);
    assert.equal(row.show('zh-CN'), 'zh-CN');
  });

  test('export, import and reset include it', () => {
    const store = new Map([['mindspark:lang', 'zh-CN']]);
    const localStorage = {
      getItem: k => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: k => store.delete(k),
      key: i => [...store.keys()][i] ?? null,
      get length() { return store.size; },
    };
    const fns = loadFns(['prefsRowFor', 'prefsEntries', 'prefsUnwrap', 'prefsExportable', 'prefsImportable', 'removePrefs'],
      { PREFS, PREFS_QUOTA: extractConst('PREFS_QUOTA'), localStorage });
    assert.deepEqual(fns.prefsExportable(), { 'mindspark:lang': 'zh-CN' });
    assert.deepEqual(fns.prefsImportable({ 'mindspark:lang': 'en' }), { 'mindspark:lang': 'en' });
    assert.deepEqual(fns.removePrefs(['pref']), ['mindspark:lang']);
  });

  test('the registry tables still evaluate without a browser', () => {
    for (const name of ['PREFS', 'LOOKS', 'BP_TASKS']) extractConst(name);
    const start = APP.indexOf('const PREFS');
    const table = APP.slice(start, APP.indexOf('];', start) + 2);
    assert.doesNotMatch(table, /\bt\(/, 'a registry label is translated when rendered, not while the table is built');
  });
});

describe('the exported standalone viewer follows the app locale', () => {
  const deps = t => ({ STANDALONE_CSP: extractConst('STANDALONE_CSP'), t });

  test('English export keeps the current wording', () => {
    const { buildStandaloneDocument } = loadFns(['escapeHtml', 'buildStandaloneDocument'], deps(loadT()));
    const html = buildStandaloneDocument({ root: { lang: 'en' }, title: '' });
    assert.match(html, /<html lang="en">/);
    assert.match(html, />Mind map</);
    assert.match(html, />Fit</);
    assert.match(html, /Drag to pan/);
  });

  test('a translated export carries the locale, the labels and the hint', () => {
    const messages = { 'zh-CN': { 'export.mindMap': '思维导图', 'sv.fit': '适应', 'sv.hint': '拖动平移 · 滚轮或双指缩放' } };
    const { buildStandaloneDocument } = loadFns(['escapeHtml', 'buildStandaloneDocument'], deps(loadT({ locale: 'zh-CN', messages })));
    const html = buildStandaloneDocument({ root: { lang: 'zh-CN' }, title: '' });
    assert.match(html, /<html lang="zh-CN">/);
    assert.match(html, />思维导图</);
    assert.match(html, />适应</);
    assert.match(html, /拖动平移/);
    assert.doesNotMatch(html, />Fit</);
  });
});

describe('the i18n script is wired into the shell and the offline cache', () => {
  test('index.html loads i18n.js before the deferred app scripts', () => {
    const boot = HTML.indexOf('src="./boot.js"');
    const i18n = HTML.indexOf('src="./i18n.js"');
    const templates = HTML.indexOf('src="./templates.js"');
    const app = HTML.indexOf('src="./app.js"');
    const register = HTML.indexOf('src="./sw-register.js"');
    assert.ok(boot !== -1 && i18n !== -1 && templates !== -1 && app !== -1 && register !== -1);
    assert.ok(boot < i18n && i18n < templates && templates < app && app < register, 'script order drifted');
    assert.match(HTML, /<script src=".\/i18n.js"><\/script>/);
  });

  test('the deferred scripts apply the marked shell before building dynamic UI', () => {
    const call = APP.indexOf('applyStaticTranslations();');
    const boot = APP.lastIndexOf('(async()=>{');
    assert.ok(call !== -1, 'app.js never applies the static translations');
    assert.equal(APP.indexOf('applyStaticTranslations();', call + 1), -1, 'one pass at boot');
    assert.ok(call > boot && call < APP.indexOf('await probeHealth()', boot), 'the shell is translated at the top of the boot path');
    assert.match(APP.slice(call - 200, call + 80), /console\.warn/, 'a failed pass is reported, not swallowed');
  });

  test('the service worker shell contains i18n.js and the cache was bumped', () => {
    assert.match(SW, /'\.\/i18n\.js'/);
    assert.match(SW, /mindspark-shell-v5/);
  });

  test('the test harness loads the client scripts in the real order', () => {
    assert.match(HELPER, /const CLIENT_FILES = \['i18n\.js', 'templates\.js', 'app\.js'\];/);
  });
});
