const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const i18nStub = require('./i18n-stub.cjs');

function load(relative, dependencies, apiUrl) {
  const source = fs.readFileSync(path.join(__dirname, '..', relative), 'utf8')
    .replaceAll('import.meta.env.VITE_API_URL', apiUrl === undefined ? 'undefined' : JSON.stringify(apiUrl));
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, esModuleInterop: true } }).outputText;
  const exports = {};
  new Function('require', 'exports', code)(name => name === 'i18next' ? i18nStub : dependencies(name), exports);
  return exports;
}
const connectivity = { failures: 0, reachable: 0 };
connectivity.reportNetworkFailure = () => { connectivity.failures++ };
connectivity.reportServerReachable = () => { connectivity.reachable++ };
function clientFixture(apiUrl) {
  let responseHandler, responseErrorHandler, requestHandler, body;
  const client = { interceptors: { request: { use(fn) { requestHandler = fn; } }, response: { use(fn, onError) { responseHandler = fn; responseErrorHandler = onError; } } } };
  client.get = client.post = async () => responseHandler({ data: body, headers: { 'content-type': 'application/json' }, config: {} });
  const api = load('src/lib/api-client.ts', name => name === 'axios'
    ? { __esModule: true, default: { create: () => client } }
    : name === './connectivity' ? connectivity : { toast: { error() {} } }, apiUrl);
  return { api, setBody(value) { body = value; }, request(config) { return requestHandler(config); }, reject(error) { return responseErrorHandler(error); } };
}

test('only a current unauthorized API request expires the session', async () => {
  const fixture = clientFixture();
  let expired = 0;
  const unsubscribe = fixture.api.onSessionExpired(() => expired++);
  const config = url => ({ url, method: 'get', headers: { get() {}, delete() {} } });
  const old = config('/catalogue/products/');
  await fixture.request(old);
  fixture.api.advanceSession();
  await assert.rejects(fixture.reject({ config: old, response: { status: 401 } }));
  const forbidden = config('/catalogue/products/');
  await fixture.request(forbidden);
  await assert.rejects(fixture.reject({ config: forbidden, response: { status: 403 } }));
  const login = config('/accounts/login/');
  await fixture.request(login);
  await assert.rejects(fixture.reject({ config: login, response: { status: 401 } }));
  assert.equal(expired, 0);
  const current = config('/catalogue/products/');
  await fixture.request(current);
  await assert.rejects(fixture.reject({ config: current, response: { status: 401 } }));
  assert.equal(expired, 1);
  unsubscribe();
});

test('native requests expire session on 401 but not on 403 or failed login', async () => {
  const originalFetch = global.fetch;
  try {
    const fixture = clientFixture();
    let expired = 0;
    fixture.api.onSessionExpired(() => expired++);
    global.fetch = async () => new Response('{}', { status: 403 });
    await fixture.api.apiFetch('stock/mouvements/');
    global.fetch = async () => new Response('{}', { status: 401 });
    await fixture.api.apiFetch('accounts/login/');
    assert.equal(expired, 0);
    await fixture.api.apiFetch('stock/mouvements/');
    assert.equal(expired, 1);
  } finally { global.fetch = originalFetch; }
});

test('API base URL has exactly one /api suffix', () => {
  const { api } = clientFixture();
  for (const value of ['https://inventory.example', 'https://inventory.example/', 'https://inventory.example/api/'])
    assert.equal(api.normalizeApiUrl(value), 'https://inventory.example/api');
});

test('configured API URL is shared by the legacy account service', async () => {
  const originalFetch = global.fetch;
  const originalStorage = global.localStorage;
  const calls = [];
  try {
    global.localStorage = { getItem() { return null; } };
    global.fetch = async (url, options) => {
      calls.push({ url: String(url), options });
      return new Response(JSON.stringify({ success: true, data: [] }), { status: 200 });
    };
    const fixture = clientFixture('https://inventory.example/api/');
    const service = load('src/services/api.ts', name => name.includes('api-client')
      ? fixture.api : { ToastService: { success() {}, error() {} } });
    assert.equal(fixture.api.API_BASE_URL, 'https://inventory.example/api');
    assert.deepEqual(await service.UserService.getUsers(), []);
    assert.equal(calls[0].url, 'https://inventory.example/api/accounts/users/');
    assert.equal(calls[0].options.credentials, 'include');
  } finally {
    global.fetch = originalFetch;
    global.localStorage = originalStorage;
  }
});
test('error toasts show the server message, never the raw response envelope', async () => {
  const toasts = [];
  const service = load('src/services/api.ts', name => name.includes('api-client')
    ? clientFixture().api : { ToastService: { success() {}, error(message) { toasts.push(message); } } });
  const fail = async (status, body) => {
    toasts.length = 0;
    await assert.rejects(service.handleHttpErrors(new Response(JSON.stringify(body), { status })));
    return toasts[0];
  };
  // Envelope without details: only the message.
  assert.equal(await fail(401, { success: false, message: 'Email ou mot de passe incorrect.', data: null }),
    'Non autorisé - Email ou mot de passe incorrect.');
  // Envelope with field errors: message, then one line per field.
  assert.equal(await fail(400, { success: false, message: 'Données invalides.', data: { email: ['Déjà utilisé.'] } }),
    'Données invalides.\nemail: Déjà utilisé.');
  // Raw DRF error: the detail is the message, not repeated as a field.
  assert.equal(await fail(400, { detail: 'Requête refusée.' }), 'Requête refusée.');
});
test('account creation can leave its messages to the page', async () => {
  const originalFetch = global.fetch;
  const toasts = [];
  try {
    const service = load('src/services/api.ts', name => name.includes('api-client')
      ? { API_BASE_URL: 'https://inventory.example/api', apiFetch: (url, options) => global.fetch(url, options) }
      : { ToastService: { success(message) { toasts.push(message); }, error(message) { toasts.push(message); } } });
    const reply = (status, body) => { global.fetch = async () => new Response(JSON.stringify(body), { status }); };
    reply(400, { success: false, message: 'Données invalides.', data: { email: ['Existe déjà.'] } });
    await assert.rejects(service.UserService.createUser({}, { notifySuccess: false, notifyError: false }), /email: Existe déjà\./);
    reply(201, { success: true, message: 'Utilisateur créé avec succès.', data: { user: { id: 1 } } });
    await service.UserService.createUser({}, { notifySuccess: false, notifyError: false });
    assert.deepEqual(toasts, []);
    // Default (Register page): toasts as before.
    await service.UserService.createUser({});
    assert.deepEqual(toasts, ['Utilisateur créé avec succès.']);
  } finally { global.fetch = originalFetch; }
});
test('chat text survives the actual HTTP response interceptor', async () => {
  const fixture = clientFixture();
  fixture.setBody({ success: true, data: { user_friendly_response: 'Stock réel : 100', source: 'PrediStock', as_of: '2026-11-03T12:00:00Z' } });
  const service = load('src/services/chatbotService.ts', () => fixture.api);
  const result = await service.sendChatMessage('stock');
  assert.equal(result.success, true);
  assert.match(result.data, /Stock réel : 100/);
  assert.match(result.data, /Source : PrediStock/);
});
test('prediction and recommendation arrays survive unwrapping', async () => {
  const fixture = clientFixture();
  const service = load('src/services/recommendationService.ts', name => name.includes('jobService') ? {} : fixture.api).default;
  fixture.setBody([{ id: 1, stock_prevu: 90 }]);
  assert.deepEqual(await service.getPredictions(), [{ id: 1, stock_prevu: 90 }]);
  fixture.setBody({ success: true, data: [{ id: 2 }] });
  assert.deepEqual(await service.getAll(), [{ id: 2 }]);
});
test('business failure cannot be returned as a successful chat', async () => {
  const fixture = clientFixture();
  fixture.setBody({ success: false, error: 'Données indisponibles' });
  const service = load('src/services/chatbotService.ts', () => fixture.api);
  const result = await service.sendChatMessage('stock');
  assert.equal(result.success, false);
  assert.equal(result.error, 'Données indisponibles');
});
test('binary responses keep data and headers', async () => {
  const fixture = clientFixture();
  const blob = new Blob(['report']); fixture.setBody(blob);
  const response = await fixture.api.api.get('/core/pdf/');
  assert.equal(response.data, blob);
  assert.equal(response.headers['content-type'], 'application/json');
});
test('unsafe requests explicitly seed and send CSRF without exposing an auth token', async () => {
  const originalFetch = global.fetch;
  try {
    global.fetch = async () => new Response(JSON.stringify({ data: { csrfToken: 'csrf-test' } }), { status: 200 });
    const fixture = clientFixture(); const headers = new Map();
    await fixture.request({ method: 'post', headers: { set: (k,v) => headers.set(k,v), get: k => headers.get(k), delete: k => headers.delete(k) }, data: {} });
    assert.equal(headers.get('X-CSRFToken'), 'csrf-test');
    assert.equal(headers.has('Authorization'), false);
    assert.equal(fixture.api.getAuthToken(), null);
  } finally { global.fetch = originalFetch; }
});


test('native compatibility calls use the configured origin, credentials and CSRF', async () => {
  const originalFetch = global.fetch;
  const calls = [];
  try {
    global.fetch = async (url, options) => {
      calls.push({ url: String(url), options });
      return new Response(JSON.stringify({ data: { csrfToken: 'csrf-native' } }), { status: 200 });
    };
    const fixture = clientFixture();
    await fixture.api.apiFetch('stock/mouvements/', { method: 'POST', body: '{}', headers: { Authorization: 'Bearer null' } });
    const call = calls.at(-1);
    assert.equal(call.url, 'http://localhost:8000/api/stock/mouvements/');
    assert.equal(call.options.credentials, 'include');
    assert.equal(call.options.headers.get('X-CSRFToken'), 'csrf-native');
    assert.equal(call.options.headers.has('Authorization'), false);
    await assert.rejects(() => fixture.api.apiFetch('https://untrusted.invalid/api'), /Origine API/);
  } finally { global.fetch = originalFetch; }
});

test('a partial background result cannot show a successful import', async () => {
  const service = load('src/services/jobService.ts', name => name === 'sonner'
    ? { toast: { dismiss() {}, loading() {} } }
    : { __esModule: true, default: { get: async () => ({ data: { status: 'PARTIAL', error: '', result: { message: 'Une ligne rejetée', data: { fail: 1 } } } }) } });
  await assert.rejects(() => service.waitForJob('partial-job'), /Une ligne rejetée.*1 erreur/);
});

test('forecast completion is read from the durable job before announcing success', async () => {
  const calls = [];
  const service = load('src/services/jobService.ts', name => name === 'sonner'
    ? { toast: { dismiss() {}, loading() {} } }
    : { __esModule: true, default: {
      post: async () => ({ data: { job_id: 'forecast-job' } }),
      get: async url => { calls.push(url); return { data: { status: 'DONE', result: {} } }; }
    } });
  assert.deepEqual(await service.runForecast(), { message: 'Prévisions calculées.' });
  assert.deepEqual(calls, ['/core/jobs/forecast-job/']);
});

test('product image upload counts one success and one rejected image', async () => {
  const originalFile = global.File;
  const originalLog = console.log;
  const originalWarn = console.warn;
  const warnings = [];
  const uploads = [];
  try {
    global.File = global.File || require('node:buffer').File;
    console.log = () => {};
    console.warn = (...args) => warnings.push(args.join(' '));
    const service = load('src/components/productApi.ts', () => ({
      API_BASE_URL: 'https://inventory.example/api', getAuthHeaders: () => ({}),
      apiFetch: async (url, options) => {
        if (!url.includes('/upload_image/'))
          return new Response(JSON.stringify({ success: true, data: { id: 7 } }), { status: 201 });
        uploads.push(options.body.get('product_img').name);
        return new Response('{}', { status: uploads.length === 1 ? 200 : 400 });
      }
    }));
    const form = new FormData();
    form.append('name', 'Produit test');
    form.append('product_img', new File(['first'], 'first.png', { type: 'image/png' }));
    form.append('product_img', new File(['second'], 'second.png', { type: 'image/png' }));
    assert.deepEqual(await service.saveProduct(form), { id: 7 });
    assert.deepEqual(uploads, ['first.png', 'second.png']);
    assert.ok(warnings.some(message => /1 image.*non uploadée.*1 réussie/.test(message)));
  } finally {
    global.File = originalFile;
    console.log = originalLog;
    console.warn = originalWarn;
  }
});

test('network failures and answers are reported to the connectivity store', async () => {
  const fixture = clientFixture();
  const config = { url: '/catalogue/products/', method: 'get', headers: { get() {}, delete() {} } };
  await fixture.request(config);
  const before = { ...connectivity };
  await assert.rejects(fixture.reject({ config, code: 'ERR_NETWORK' }));
  assert.equal(connectivity.failures, before.failures + 1, 'no response: server unreachable');
  await assert.rejects(fixture.reject({ config, code: 'ERR_CANCELED' }));
  assert.equal(connectivity.failures, before.failures + 1, 'a cancelled request says nothing about the server');
  await assert.rejects(fixture.reject({ config, response: { status: 400 } }));
  assert.equal(connectivity.reachable, before.reachable + 1, 'any HTTP answer means the server is back');
});
