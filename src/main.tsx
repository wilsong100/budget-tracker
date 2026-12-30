import { render } from 'preact';
import { buildTarget } from './build-target';
import { isStandalone } from './pwa/install';
import { requestPersistentStorage } from './storage';
import { App } from './ui/App';
import { keepLinkedBackupFresh } from './ui/backup';
import { startRouter } from './ui/router';
import { phase, start } from './ui/state';
import { startSync, takeSignInReturn } from './ui/sync';
import './ui/styles.css';

const root = document.getElementById('app');
if (root) {
  document.body.dataset['build'] = buildTarget();
  const signInReturn = takeSignInReturn();
  startRouter();
  render(<App />, root);
  void start().then(() => {
    if (phase.value !== 'unavailable') {
      keepLinkedBackupFresh();
      void startSync(signInReturn);
    }
    // Ask again once installed: browsers grant persistent storage more readily then.
    if (phase.value === 'ready' && isStandalone()) void requestPersistentStorage();
    document.body.dataset['ready'] = 'true';
  });
  window.addEventListener('appinstalled', () => void requestPersistentStorage());
  // Built web app only: the offline file is already offline, and dev must never serve stale files.
  if (import.meta.env.PROD && buildTarget() === 'web' && 'serviceWorker' in navigator) {
    void navigator.serviceWorker
      .register(`${import.meta.env.BASE_URL}sw.js`)
      .catch(() => undefined);
  }
}
