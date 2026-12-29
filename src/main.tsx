import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { listen } from './actions.ts';
import { App } from './app.tsx';
import type { Bridge } from './bridge.ts';
import { captureInitialLandingUrl } from './lib/analytics/index.ts';
import { applyLook } from './lib/look.ts';
import { app, start } from './store.ts';
import './style.css';

if (import.meta.env.DEV) void import('./lib/dev-tools.ts');
if (!window.archive) captureInitialLandingUrl();

// The Mac app offers its own bridge. The web app answers from a worker, which
// the Mac build leaves out.
async function connect(): Promise<Bridge> {
  if (window.archive) return window.archive;
  if (import.meta.env.MODE === 'desktop') throw Error('The desktop interface only runs inside the Mac app');
  return (await import('./web/library.ts')).openLibrary();
}

document.documentElement.dataset.app = app().mac ? 'mac' : 'web';
applyLook(app().look, app().dark);
const root = document.getElementById('root');
if (!root) throw Error('Missing root');
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
await start(await connect());
listen();
