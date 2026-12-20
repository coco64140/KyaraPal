import React from 'react';
import ReactDOM from 'react-dom/client';
import '@fontsource-variable/rubik';
import '@fontsource-variable/archivo/wdth.css';
import { App } from './App';
import { installAndroidHost } from './android-host';
import { storedUi } from './ui-choice';
import './styles/base.css';
import './styles/screens.css';
import './styles/dialogs.css';
import './styles/phone.css';
import './styles/next.css';
import './styles/home.css';

// The main process passes the stored theme in the hash, so the first paint already has it.
if (window.location.hash === '#light') document.documentElement.dataset.theme = 'light';
document.documentElement.dataset.ui = storedUi() ?? 'classic';

async function bootstrap(): Promise<void> {
  if (window.KyaraPalHost && !window.kyaraDesktop) installAndroidHost(window.KyaraPalHost);
  if (import.meta.env.DEV) {
    const { installDevPreviewIfNeeded } = await import('./dev-preview');
    installDevPreviewIfNeeded();
  }
  const rootEl = document.getElementById('root');
  if (rootEl) {
    ReactDOM.createRoot(rootEl).render(
      <React.StrictMode>
        <App />
      </React.StrictMode>
    );
  }
}

void bootstrap();
