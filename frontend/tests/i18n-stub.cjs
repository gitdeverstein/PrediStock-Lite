// Minimal i18next stand-in for modules loaded outside the bundle: answers in French from the real
// locale file, with {{name}} interpolation, so tests keep asserting the messages users actually read.
const fr = require('../locales/fr/translation.json');

function t(key, options = {}) {
  const value = key.split('.').reduce((node, part) => (node == null ? undefined : node[part]), fr);
  if (typeof value !== 'string') return key;
  return value.replace(/{{\s*(\w+)\s*}}/g, (_, name) => String(options[name] ?? ''));
}

module.exports = { __esModule: true, default: { t, resolvedLanguage: 'fr' } };
