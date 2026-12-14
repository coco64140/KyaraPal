import React from 'react';
import ReactDOM from 'react-dom/client';
import '@fontsource-variable/rubik';
import { App } from './App';
import './styles/base.css';
import './styles/screens.css';
import './styles/dialogs.css';

// The main process passes the stored theme in the hash, so the first paint already has it.
if (window.location.hash === '#light') document.documentElement.dataset.theme = 'light';

async function bootstrap(): Promise<void> {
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
