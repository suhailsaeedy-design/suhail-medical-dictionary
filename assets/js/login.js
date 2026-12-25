(() => {
  const returnTarget = SMD21Auth.safeReturn(new URLSearchParams(location.search).get('return'));
  if (SMD21Auth.isReady()) {
    location.replace(returnTarget);
    return;
  }

  const form = document.getElementById('signInForm');
  const button = document.getElementById('signInBtn');
  const buttonLabel = button.querySelector('.signin-button-label') || button;
  const emailField = document.getElementById('localEmailField');
  const email = document.getElementById('otherEmail');
  const status = document.getElementById('authModeStatus');
  const text = (value) => window.SMD21I18N?.translateExact(value) || value;
  let cloudReady = false;
  let initialized = false;

  async function initialize() {
    const config = await SMD21CloudAuth.config();
    cloudReady = SMD21CloudAuth.configured(config);
    emailField.hidden = cloudReady;
    email.disabled = cloudReady;
    email.required = !cloudReady;
    initialized = true;
    updateLabels();
    button.disabled = false;
  }

  function updateLabels() {
    if (!initialized) return;
    buttonLabel.textContent = text(cloudReady ? 'Continue with Google' : 'Continue locally');
    status.textContent = cloudReady ? '' : text('This profile is saved on this device.');
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (button.disabled) return;
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    try {
      if (cloudReady) {
        await SMD21CloudAuth.startGoogleSignIn(returnTarget, {chooseAnother: true, acceptTerms: true});
        return;
      }
      SMD21Auth.saveConsent();
      SMD21Auth.saveAccount(email.value.trim(), 'local');
      location.replace(returnTarget);
    } catch {
      status.textContent = text('Sign-in could not start. Please try again.');
      button.removeAttribute('aria-busy');
      button.disabled = false;
    }
  });

  window.addEventListener('smd21:languagechange', updateLabels);
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) {
      if (SMD21Auth.isReady()) location.replace(returnTarget);
      button.removeAttribute('aria-busy');
      button.disabled = !initialized;
    }
  });
  window.addEventListener('storage', (event) => {
    if (event.key === SMD21Auth.ACCOUNT && SMD21Auth.isReady()) location.replace(returnTarget);
  });
  initialize();
})();
