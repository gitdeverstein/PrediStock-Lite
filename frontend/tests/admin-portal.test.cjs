const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

// Charge un module TypeScript de src/ ; `../admin-portal` est résolu vers le module déjà chargé.
function load(relative, modules = {}) {
  const source = fs.readFileSync(path.join(__dirname, '../src', relative), 'utf8');
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  const exported = {};
  const localRequire = name => modules[name] ?? require(name);
  new Function('exports', 'require', code)(exported, localRequire);
  return exported;
}

const portal = load('lib/admin-portal.ts');
const { adminPortalLoginSchema, adminPortalRegisterSchema } = load('lib/validations/auth.ts', { '../admin-portal': portal });

const valid = {
  firstName: 'Aina', lastName: 'Rabe', email: 'admin@predistock.test',
  password: 'Vanille-Orage-2026!', confirmPassword: 'Vanille-Orage-2026!', setupKey: 'cle',
};

function issues(schema, data) {
  const result = schema.safeParse(data);
  if (result.success) return {};
  // Comme zodResolver : la première erreur de chaque champ est celle affichée.
  const errors = {};
  for (const issue of result.error.issues) errors[issue.path.join('.')] ??= issue.message;
  return errors;
}

test('registration schema accepts a complete form', () => {
  assert.deepEqual(issues(adminPortalRegisterSchema, valid), {});
});

test('registration schema enforces 12 characters, confirmation and setup key', () => {
  assert.equal(portal.ADMIN_PASSWORD_MIN_LENGTH, 12);
  const short = { ...valid, password: 'abcdefghijk', confirmPassword: 'abcdefghijk' };
  assert.equal(issues(adminPortalRegisterSchema, short).password, 'adminPortal.validation.passwordTooShort');
  assert.deepEqual(issues(adminPortalRegisterSchema, { ...short, password: 'abcdefghijkl', confirmPassword: 'abcdefghijkl' }), {});
  assert.equal(issues(adminPortalRegisterSchema, { ...valid, confirmPassword: 'autre-mot-de-passe' }).confirmPassword,
    'adminPortal.validation.passwordMismatch');
  assert.equal(issues(adminPortalRegisterSchema, { ...valid, setupKey: '' }).setupKey, 'adminPortal.validation.setupKeyRequired');
  assert.equal(issues(adminPortalRegisterSchema, { ...valid, email: 'pas-un-email' }).email, 'adminPortal.validation.emailInvalid');
});

test('login schema requires an email and a password', () => {
  assert.deepEqual(issues(adminPortalLoginSchema, { email: 'admin@predistock.test', password: 'x' }), {});
  const errors = issues(adminPortalLoginSchema, { email: '', password: '' });
  assert.equal(errors.email, 'adminPortal.validation.emailRequired');
  assert.equal(errors.password, 'adminPortal.validation.passwordRequired');
});

test('server field errors map to form fields, first message only', () => {
  const mapped = portal.mapServerFieldErrors({
    email: ['Cette adresse e-mail est déjà utilisée.'],
    password_confirm: ['Les mots de passe ne correspondent pas.', 'second'],
    first_name: 'Requis',
    unknown: ['ignoré'],
  });
  assert.deepEqual(mapped, {
    email: 'Cette adresse e-mail est déjà utilisée.',
    confirmPassword: 'Les mots de passe ne correspondent pas.',
    firstName: 'Requis',
  });
  assert.equal(portal.firstErrorField(mapped), 'firstName');
  assert.equal(portal.firstErrorField({}), null);
  assert.deepEqual(portal.mapServerFieldErrors(null), {});
});

test('responses are interpreted without leaking account details', () => {
  const interpret = portal.interpretAdminPortalResponse;
  assert.deepEqual(interpret(200, { success: true, data: { user: { id: 1 } } }), { ok: true, data: { user: { id: 1 } } });
  assert.equal(interpret(401, { message: 'Email ou mot de passe incorrect.' }).reason, 'invalidCredentials');
  assert.equal(interpret(409, {}).reason, 'locked');
  assert.equal(interpret(429, { detail: 'Request was throttled.' }).reason, 'tooManyAttempts');
  assert.equal(interpret(404, { detail: 'Not found.' }).reason, 'disabled');
  assert.equal(interpret(500, null).reason, 'unavailable');
  const badKey = interpret(403, { data: { setup_key: ["Clé d'installation invalide."] } });
  assert.equal(badKey.reason, 'invalidKey');
  assert.deepEqual(Object.keys(badKey.fieldErrors), ['setupKey']);
  // 403 sans erreur de clé = refus CSRF, pas une mauvaise clé.
  assert.equal(interpret(403, { detail: 'CSRF Failed' }).reason, 'unavailable');
  assert.deepEqual(interpret(400, { data: { email: ['Déjà utilisée.'] } }).fieldErrors, { email: 'Déjà utilisée.' });
});

test('every validation and error key exists in both locales', () => {
  const locales = ['fr', 'en'].map(lang => JSON.parse(fs.readFileSync(path.join(__dirname, `../locales/${lang}/translation.json`), 'utf8')));
  const sources = ['lib/validations/auth.ts', 'pages/AdminPortal.tsx']
    .map(file => fs.readFileSync(path.join(__dirname, '../src', file), 'utf8')).join('\n');
  const keys = new Set([...sources.matchAll(/"(adminPortal\.[a-zA-Z.]+)"/g)].map(match => match[1]));
  for (const reason of ['invalidCredentials', 'invalidKey', 'locked', 'tooManyAttempts', 'disabled', 'validation', 'unavailable']) {
    keys.add(`adminPortal.errors.${reason}`);
  }
  assert.ok(keys.size > 20);
  for (const locale of locales) {
    for (const key of keys) {
      const value = key.split('.').reduce((node, part) => node?.[part], locale);
      assert.equal(typeof value, 'string', `clé manquante : ${key}`);
    }
  }
});
