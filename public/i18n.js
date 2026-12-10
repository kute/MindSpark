/* MindSpark UI internationalisation. Plain same-origin script, no fetch or build.
 * English fallback text stays at each call site. The zh-CN catalogue is filled
 * in phase 2; keeping it flat makes missing entries and placeholder drift easy
 * to test. Nothing in this file translates map content or AI instructions. */

const I18N_MESSAGES = {
  'zh-CN': {},
};
const I18N_ATTRIBUTES = ['title', 'aria-label', 'placeholder', 'data-placeholder'];
const I18N_ORIGINALS = new WeakMap();
const I18N_MISSING_WARNED = new Set();
const I18N_SHAPE_WARNED = new Set();

function normalizeLocaleTag(tag) {
  const value = String(tag || '').trim().replace(/_/g, '-').toLowerCase();
  if (!value) return null;
  if (value === 'zh' || value === 'zh-cn' || value === 'zh-sg' || value === 'zh-hans'
      || value.startsWith('zh-hans-')) return 'zh-CN';
  if (value === 'zh-tw' || value === 'zh-hk' || value === 'zh-mo' || value === 'zh-hant'
      || value.startsWith('zh-hant-')) return 'en';
  if (value === 'en' || value.startsWith('en-')) return 'en';
  return null;
}

function resolveLocale(preference, languages) {
  if (preference !== 'auto') return preference === 'en' || preference === 'zh-CN' ? preference : 'en';
  const list = Array.isArray(languages) ? languages : [languages];
  for (const tag of list) {
    const locale = normalizeLocaleTag(tag);
    if (locale) return locale;
  }
  return 'en';
}

function browserLocalePreference() {
  try {
    const stored = localStorage.getItem('mindspark:lang');
    if (stored !== null) return stored;
  } catch (e) { /* Storage may be blocked; browser language is still usable. */ }
  return 'auto';
}

function browserLanguages() {
  if (typeof navigator === 'undefined') return [];
  const languages = Array.isArray(navigator.languages) ? navigator.languages : [];
  return languages.concat(navigator.language ? [navigator.language] : []);
}

function detectLocale() {
  return resolveLocale(browserLocalePreference(), browserLanguages());
}

let i18nLocale = detectLocale();

function getLocale() {
  return i18nLocale;
}

function syncHtmlLang(root) {
  const doc = root || (typeof document !== 'undefined' ? document : null);
  if (doc && doc.documentElement) doc.documentElement.setAttribute('lang', i18nLocale);
}

function setLocale(locale) {
  i18nLocale = locale === 'zh-CN' ? 'zh-CN' : 'en';
  syncHtmlLang();
  return i18nLocale;
}

function messagePlaceholders(message) {
  const out = new Set();
  const values = message && typeof message === 'object' ? Object.values(message) : [message];
  for (const value of values) {
    if (typeof value !== 'string') continue;
    for (const match of value.matchAll(/\{([A-Za-z][A-Za-z0-9_]*)\}/g)) out.add(match[1]);
  }
  return [...out].sort();
}

function samePlaceholders(a, b) {
  const left = messagePlaceholders(a), right = messagePlaceholders(b);
  return left.length === right.length && left.every((name, i) => name === right[i]);
}

function selectPluralMessage(message, vars) {
  if (!message || typeof message !== 'object' || Array.isArray(message)) return message;
  const count = Number(vars && vars.count);
  const category = Number.isFinite(count)
    ? new Intl.PluralRules(i18nLocale).select(count)
    : 'other';
  return message[category] ?? message.other ?? message.one ?? '';
}

function interpolateMessage(message, vars) {
  const values = vars || {};
  return String(message ?? '').replace(/\{([A-Za-z][A-Za-z0-9_]*)\}/g, (token, name) => {
    if (!Object.prototype.hasOwnProperty.call(values, name)) return token;
    const value = values[name];
    if (typeof value === 'number' && Number.isFinite(value)) return formatNumber(value);
    return String(value ?? '');
  });
}

function t(key, english, vars) {
  const catalogue = I18N_MESSAGES[i18nLocale] || {};
  let message = Object.prototype.hasOwnProperty.call(catalogue, key) ? catalogue[key] : undefined;
  if (message === undefined) {
    message = english;
    if (i18nLocale !== 'en' && !I18N_MISSING_WARNED.has(key)) {
      I18N_MISSING_WARNED.add(key);
      console.warn('[i18n] Missing ' + i18nLocale + ' message "' + key + '"; using English fallback.');
    }
  } else if (!samePlaceholders(message, english)) {
    message = english;
    if (!I18N_SHAPE_WARNED.has(key)) {
      I18N_SHAPE_WARNED.add(key);
      console.warn('[i18n] Placeholder mismatch for "' + key + '"; using English fallback.');
    }
  }
  return interpolateMessage(selectPluralMessage(message, vars), vars);
}

function originalStaticText(el) {
  let original = I18N_ORIGINALS.get(el);
  if (!original) {
    original = { text: el.textContent, attrs: {} };
    I18N_ORIGINALS.set(el, original);
  }
  return original;
}

function translateStaticElement(el) {
  const original = originalStaticText(el);
  const textKey = el.getAttribute('data-i18n');
  // Rich blocks opt in one leaf at a time. Never erase links, code or formatting.
  if (textKey && (!el.children || el.children.length === 0)) el.textContent = t(textKey, original.text);
  const spec = el.getAttribute('data-i18n-attr') || '';
  for (const part of spec.split(';')) {
    if (!part) continue;
    const cut = part.indexOf(':');
    if (cut < 1) continue;
    const attr = part.slice(0, cut).trim(), key = part.slice(cut + 1).trim();
    if (!I18N_ATTRIBUTES.includes(attr) || !key) continue;
    if (!Object.prototype.hasOwnProperty.call(original.attrs, attr)) original.attrs[attr] = el.getAttribute(attr) || '';
    el.setAttribute(attr, t(key, original.attrs[attr]));
  }
}

function applyStaticTranslations(root) {
  const scope = root || (typeof document !== 'undefined' ? document : null);
  if (!scope || typeof scope.querySelectorAll !== 'function') return;
  scope.querySelectorAll('[data-i18n],[data-i18n-attr]').forEach(translateStaticElement);
  syncHtmlLang(scope.nodeType === 9 ? scope : scope.ownerDocument);
}

function formatNumber(value, options) {
  return new Intl.NumberFormat(i18nLocale, options).format(value);
}

function formatDate(value, options) {
  return new Intl.DateTimeFormat(i18nLocale, options).format(value instanceof Date ? value : new Date(value));
}

function formatRelativeTime(value, unit, options) {
  return new Intl.RelativeTimeFormat(i18nLocale, { numeric: 'auto', ...(options || {}) }).format(value, unit);
}

// This script loads in <head>, before templates.js and app.js, so the root
// language is correct before deferred app code creates any dynamic interface.
syncHtmlLang();
