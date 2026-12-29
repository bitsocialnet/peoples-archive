// Strict production hostname gate for optional, privacy-sanitized Vercel Analytics.
// Disabled on the Mac desktop app, localhost, IPFS gateways, offline files, and third-party mirrors.

const ANALYTICS_HOSTNAMES = new Set(['peoples-archive.org', 'www.peoples-archive.org']);
export const ANALYTICS_REFERRAL_STORAGE_KEY = 'peoples-archive:analytics-referral';
export const ANALYTICS_VISITED_STORAGE_KEY = 'peoples-archive:analytics-visited';

export type AnalyticsEnv = {
  isProd?: boolean;
  isDesktop?: boolean;
  protocol?: string;
  hostname?: string;
};

let initialLandingUrl: string | null = null;

export const isAnalyticsHostname = (hostname: string): boolean => ANALYTICS_HOSTNAMES.has(hostname.trim().toLowerCase());

export function isAnalyticsEnabled(env?: AnalyticsEnv): boolean {
  const metaEnv = (import.meta as { env?: { PROD?: boolean } }).env;
  const isProd = env?.isProd ?? Boolean(metaEnv?.PROD);
  if (!isProd) return false;
  if (typeof window === 'undefined' && !env) return false;
  const isDesktop = env?.isDesktop ?? Boolean(typeof window !== 'undefined' && (window as { archive?: unknown }).archive);
  if (isDesktop) return false;
  const protocol = env?.protocol ?? window.location.protocol;
  const hostname = env?.hostname ?? window.location.hostname;
  return protocol === 'https:' && isAnalyticsHostname(hostname);
}

export function captureInitialLandingUrl(): void {
  if (initialLandingUrl !== null || typeof window === 'undefined') return;
  initialLandingUrl = window.location.href;
}

export function getInitialLandingUrl(): string {
  if (initialLandingUrl !== null) return initialLandingUrl;
  return typeof window !== 'undefined' ? window.location.href : '';
}
