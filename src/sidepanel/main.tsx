import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App';
import './App.css';
import { initDevPreviewIfNeeded } from './dev-preview';

initDevPreviewIfNeeded();

// KyaraPal Desktop passes the theme chosen in its menu; the extension stays dark.
if (new URLSearchParams(window.location.search).get('theme') === 'light') document.documentElement.dataset.theme = 'light';

const rootEl = document.getElementById('root');
if (rootEl) {
  const root = ReactDOM.createRoot(rootEl);
  root.render(
    <React.StrictMode>
      <App />
    </React.StrictMode>
  );
}
