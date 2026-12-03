import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/inter/700.css';
import '@fontsource/silkscreen/400.css';
import '@fontsource/space-mono/400.css';
import '@fontsource/space-mono/700.css';

import React from 'react';
import { createRoot } from 'react-dom/client';
import { hydrateKvStore } from '../shims/kv-store';
import { App } from './App';
import './styles.css';

const kvReady = hydrateKvStore();

async function start() {
  await kvReady;
  const rootEl = document.getElementById('root');
  if (!rootEl) return;
  createRoot(rootEl).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  );
}

void start();
