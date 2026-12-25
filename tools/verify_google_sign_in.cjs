const assert = require('node:assert/strict');
const { createHash, webcrypto } = require('node:crypto');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const origin = 'https://dictionary.example.test';
const provider = 'https://auth.example.test';
const account = { id: 'test-account', email: 'learner@example.test' };
const attemptKey = 'smd21_google_attempt';

class Storage {
  data = new Map();
  getItem(key) { return this.data.get(key) ?? null; }
  setItem(key, value) { this.data.set(key, String(value)); }
  removeItem(key) { this.data.delete(key); }
}

const config = {
  enabled: true,
  supabaseUrl: provider,
  publishableKey: 'test-publishable-key',
  redirectPath: '/dictionary/auth-callback.html',
  security: { allowServiceRoleInBrowser: false }
};

function loadTab(file, { local = new Storage(), session = new Storage(), issuedCodes = new Map() } = {}) {
  const location = new URL(file, origin + '/dictionary/');
  const authorization = [];
  const exchanges = [];
  const context = vm.createContext({
    URL, URLSearchParams, TextEncoder, btoa, crypto: webcrypto,
    localStorage: local, sessionStorage: session, location,
    history: { replaceState(_data, _title, target) { location.href = new URL(target, location).href; } },
    fetch: async (input, options = {}) => {
      if (!String(input).startsWith('https:')) return Response.json(config);
      const request = new URL(input);
      if (request.pathname.endsWith('/user')) return Response.json(account);
      if (request.searchParams.get('grant_type') !== 'pkce') throw Error('Unexpected auth request');
      assert.equal(options.method, 'POST');
      assert.equal(options.headers.apikey, config.publishableKey);
      const { auth_code, code_verifier } = JSON.parse(options.body);
      exchanges.push(auth_code);
      const challenge = createHash('sha256').update(code_verifier).digest('base64url');
      if (issuedCodes.get(auth_code) !== challenge) return Response.json({}, { status: 400 });
      return Response.json({ access_token: 'test-access', refresh_token: 'test-refresh', user: account });
    }
  });
  context.window = context;
  location.assign = (value) => authorization.push(new URL(value));
  for (const script of ['auth.js', 'cloud-auth.js']) {
    vm.runInContext(fs.readFileSync(path.join(root, 'assets/js', script), 'utf8'), context);
  }
  return { ...context, authorization, exchanges };
}

async function main() {
  const login = loadTab('index.html');
  await assert.rejects(() => login.SMD21CloudAuth.startGoogleSignIn(), /start sign-in from the app/);
  await login.SMD21CloudAuth.startGoogleSignIn('anatomy.html?mode=skeleton', {
    acceptTerms: true,
    chooseAnother: true
  });
  assert.equal(login.SMD21Auth.getConsent(), null);
  const authUrl = login.authorization[0];
  assert.equal(authUrl.pathname, '/auth/v1/authorize');
  assert.equal(authUrl.searchParams.get('code_challenge_method'), 's256');
  assert.equal(authUrl.searchParams.get('prompt'), 'select_account');
  assert.equal(authUrl.searchParams.get('redirect_to'), origin + '/dictionary/auth-callback.html');

  // A tab change can discard session storage without discarding the signed-in origin.
  const code = 'google-return-after-tab-change';
  const issuedCodes = new Map([[code, authUrl.searchParams.get('code_challenge')]]);
  const callback = loadTab('auth-callback.html?code=' + code, { local: login.localStorage, issuedCodes });
  const result = await callback.SMD21CloudAuth.handleCallback();
  assert.equal(result.returnTo, 'anatomy.html?mode=skeleton');
  assert.equal(result.sessionOnly, false);
  assert.equal(callback.SMD21Auth.getConsent().privacy, true);
  assert.equal(callback.SMD21Auth.getConsent().terms, true);
  assert.equal(callback.SMD21Auth.getAccount().email, account.email);
  assert.equal(callback.SMD21CloudAuth.sessionSource(), 'persistent');
  assert.equal(callback.localStorage.getItem(attemptKey), null);
  assert.equal(callback.location.search, '');

  // A separate app/browser has neither storage copy. It must start its own attempt.
  const handoff = loadTab('auth-callback.html?code=' + code, { issuedCodes });
  await assert.rejects(() => handoff.SMD21CloudAuth.handleCallback(), { code: 'restart' });
  assert.equal(handoff.exchanges.length, 0);
  assert.equal(handoff.SMD21Auth.getAccount(), null);
  await handoff.SMD21CloudAuth.startGoogleSignIn('app.html#dictionary', { acceptTerms: true });
  const retry = handoff.authorization[0];
  assert.notEqual(retry.searchParams.get('code_challenge'), authUrl.searchParams.get('code_challenge'));
  assert.equal(retry.searchParams.has('prompt'), false);
  issuedCodes.set('retry-code', retry.searchParams.get('code_challenge'));
  const recovered = loadTab('auth-callback.html?code=retry-code', { local: handoff.localStorage, issuedCodes });
  await recovered.SMD21CloudAuth.handleCallback();
  assert.equal(recovered.SMD21Auth.isReady(), true);

  // A cached older page can still send an implicit redirect. It gets recovery instead
  // of setting a public account from an unbound bearer token.
  const oldCallback = loadTab('auth-callback.html#access_token=legacy');
  await assert.rejects(() => oldCallback.SMD21CloudAuth.handleCallback(), { code: 'restart' });
  assert.equal(oldCallback.location.hash, '');
  assert.equal(oldCallback.SMD21CloudAuth.session(), null);

  const admin = loadTab('auth-callback.html#access_token=admin&refresh_token=admin-refresh');
  admin.SMD21Auth.saveConsent();
  admin.sessionStorage.setItem('smd21_cloud_session_scope', 'session');
  admin.sessionStorage.setItem('smd_private_admin_oauth_pending_v3:medical-dictionary', 'medical-dictionary');
  admin.sessionStorage.setItem('smd21_oauth_return', '/dictionary/admin-login.html?oauth=return');
  const ownerResult = await admin.SMD21CloudAuth.handleCallback();
  assert.equal(ownerResult.sessionOnly, true);
  assert.equal(admin.SMD21CloudAuth.sessionSource(), 'session');
  assert.equal(admin.SMD21Auth.getAccount(), null);

  console.log('PASS Google sign-in code exchange, tab handoff, browser recovery, persistent profile, and owner callback');
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
