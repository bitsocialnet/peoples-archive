/// <reference types="vite/client" />
import type { ElementInfo } from 'element-source';
import type { Bridge } from './bridge.ts';

// What element-source resolves a DOM node to: the library's ElementInfo plus a flag saying whether
// anything was resolved, or a message explaining why nothing was.
type ElementSourceResult = (ElementInfo & { available: boolean }) | { error: string };

interface ElementSourceApi {
  ready: boolean;
  error: string | null;
  resolve: (node: unknown) => Promise<ElementSourceResult>;
  resolveBySelector: (selector: string) => Promise<ElementSourceResult>;
  resolveAtPoint: (x: number, y: number) => Promise<ElementSourceResult>;
  formatStack: (stack: unknown, maxLines?: number) => string;
}

declare global {
  interface ImportMetaEnv {
    // Other trackers, separated by spaces, or none at all. See src/lib/network.ts.
    readonly VITE_TRACKERS?: string;
    readonly VITE_STUN?: string;
    // Another account service to offer first, by its host name. See talk/me.ts.
    readonly VITE_ACCOUNT_SERVICE?: string;
  }
  interface Window {
    // Only inside the Mac app, from desktop/src/preload.ts.
    archive?: Bridge;
    // Dev-only tooling; profiling sessions set this flag before navigation.
    __PROFILING__?: boolean;
    __ELEMENT_SOURCE__?: ElementSourceApi;
  }
}

export {};
