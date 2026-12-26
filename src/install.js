// DTF Layout phone installation guide.
// Uses the native Android/Chromium install prompt when it is available.
// On iOS, installation is browser-managed: Share > Add to Home Screen.
// No account, push notifications, API token, analytics or background services.
const card = document.getElementById('installCard');
const action = document.getElementById('installAction');
const dismiss = document.getElementById('installDismiss');
const dialog = document.getElementById('installHelpDialog');
const iphoneSteps = document.getElementById('installIphoneSteps');
const androidSteps = document.getElementById('installAndroidSteps');

const VERSION = 'phone-install-v1';
const DISMISSED_KEY = 'dtf-install-invitation';
const REMIND_AFTER_MS = 7 * 24 * 60 * 60 * 1000;
const ua = navigator.userAgent || '';
const isApple = /iPhone|iPad|iPod/i.test(ua) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isAndroid = /Android/i.test(ua);
const isPhone = isApple || isAndroid || /Mobile/i.test(ua);

let deferredInstallPrompt = null;
let installedThisVisit = false;

function standalone() {
  return installedThisVisit ||
    (window.matchMedia?.('(display-mode: standalone)')?.matches ?? false) ||
    (window.matchMedia?.('(display-mode: fullscreen)')?.matches ?? false) ||
    navigator.standalone === true;
}

function readDismissal() {
  try {
    const stored = JSON.parse(localStorage.getItem(DISMISSED_KEY) || 'null');
    return stored?.version === VERSION && Number.isFinite(stored.time) &&
      Date.now() - stored.time < REMIND_AFTER_MS;
  } catch (_) {
    return false; // private browsing still allows a one-time invitation
  }
}

function rememberDismissal() {
  try {
    localStorage.setItem(DISMISSED_KEY, JSON.stringify({
      version: VERSION,
      time: Date.now()
    }));
  } catch (_) { /* storage may be disabled; app still works */ }
}

function hideCard(remember = false) {
  if (remember) rememberDismissal();
  card.hidden = true;
}

function setButtonText() {
  action.textContent = isApple
    ? 'How to add'
    : (deferredInstallPrompt || typeof navigator.install === 'function')
      ? 'Install app' : 'How to install';
}

function offerInstall() {
  if (!isPhone || standalone() || readDismissal()) {
    card.hidden = true;
    return;
  }
  setButtonText();
  card.hidden = false;
}

function showSteps() {
  iphoneSteps.hidden = !isApple;
  androidSteps.hidden = isApple;
  document.getElementById('installHelpTitle').textContent =
    isApple ? 'Add DTF Layout to iPhone' : 'Add DTF Layout to Android';
  if (!dialog.open) dialog.showModal();
}

async function handleInstall() {
  // Calling prompt() within this click gesture is required by Chromium.
  if (!isApple && deferredInstallPrompt && !standalone()) {
    const event = deferredInstallPrompt;
    deferredInstallPrompt = null;
    setButtonText();
    try {
      const response = event.prompt();
      const choice = await (event.userChoice || response);
      if (choice?.outcome === 'accepted') {
        installedThisVisit = true;
        hideCard();
      } else if (choice?.outcome === 'dismissed') {
        hideCard(true);
      } else {
        // Some engines resolve undefined when they hand over to the native UI.
        hideCard();
      }
      return;
    } catch (_) {
      // Some Android variants don't support a programmatic install prompt.
      showSteps();
      return;
    }
  }

  if (!isApple && typeof navigator.install === 'function' && !standalone()) {
    try {
      const result = navigator.install();
      await result;
      installedThisVisit = true;
      hideCard();
      return;
    } catch (_) {
      showSteps();
      return;
    }
  }
  // iPhone, Firefox Android, and browsers that don't expose a native prompt.
  showSteps();
}

// Some browsers emit this only after the user has engaged with the page.
window.addEventListener('beforeinstallprompt', event => {
  if (!isPhone || isApple || standalone()) return;
  event.preventDefault();
  deferredInstallPrompt = event;
  setButtonText();
  offerInstall();
});

window.addEventListener('appinstalled', () => {
  installedThisVisit = true;
  deferredInstallPrompt = null;
  hideCard();
});

window.matchMedia?.('(display-mode: standalone)')?.addEventListener?.('change', () => {
  if (standalone()) hideCard();
});

action.addEventListener('click', handleInstall);
dismiss.addEventListener('click', () => hideCard(true));
document.getElementById('installHelpClose').addEventListener('click', () => dialog.close());
document.getElementById('installHelpDone').addEventListener('click', () => {
  dialog.close();
  hideCard(true);
});

// The DTF artwork editor takes priority over installation suggestions.
window.setTimeout(offerInstall, 1800);
