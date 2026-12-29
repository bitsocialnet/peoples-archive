// Session-scoped UTM campaign attribution (with PII/key scrubbing) and
// anonymous date-only return-visit buckets (matching 5chan & bitsocial-about).
import { ANALYTICS_REFERRAL_STORAGE_KEY, ANALYTICS_VISITED_STORAGE_KEY } from './shared.ts';

const CAMPAIGN_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'] as const;
const MAX_PARAM_LENGTH = 64;
const ALLOWED_PARAM_CHARS = /^[a-z0-9._:/-]+$/i;
// Drop any campaign value that looks like an email, Ethereum address, or Bitsocial peer key.
const IDENTIFYING_VALUE = /@|0x[0-9a-f]{40}|12D3KooW[1-9A-HJ-NP-Za-km-z]{20,}/i;
const VISIT_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const VISIT_TRACK_LOCK_NAME = 'peoples-archive:analytics-visit-track';
const MS_PER_DAY = 86_400_000;

type CampaignKey = (typeof CAMPAIGN_KEYS)[number];
export type CampaignAttribution = Partial<Record<CampaignKey, string>>;
export type ReturnVisitBucket = '1' | '2-7' | '8-14' | '15-30' | '31-60' | '61+';
export type VisitEvent = { name: 'first_visit' } | { name: 'return_visit'; days_since_last_visit: ReturnVisitBucket };

let trackedVisitInSession = false;

export function sanitizeCampaignValue(raw: string | null | undefined): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim().slice(0, MAX_PARAM_LENGTH);
  if (!trimmed || !ALLOWED_PARAM_CHARS.test(trimmed) || IDENTIFYING_VALUE.test(trimmed)) return undefined;
  return trimmed;
}

export function extractCampaignFromUrl(rawUrl: string): CampaignAttribution {
  if (!rawUrl || !URL.canParse(rawUrl)) return {};
  const url = new URL(rawUrl);
  const sources = [url.searchParams];
  const hashQueryIndex = url.hash.indexOf('?');
  if (hashQueryIndex >= 0) sources.push(new URLSearchParams(url.hash.slice(hashQueryIndex + 1)));

  const attribution: CampaignAttribution = {};
  for (const params of sources) {
    for (const key of CAMPAIGN_KEYS) {
      if (attribution[key]) continue;
      const clean = sanitizeCampaignValue(params.get(key));
      if (clean) attribution[key] = clean;
    }
  }
  return attribution;
}

function readStoredAttribution(storage?: Pick<Storage, 'getItem'>): CampaignAttribution {
  try {
    const raw = (storage ?? window.sessionStorage).getItem(ANALYTICS_REFERRAL_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const clean: CampaignAttribution = {};
    for (const key of CAMPAIGN_KEYS) {
      const value = typeof parsed[key] === 'string' ? sanitizeCampaignValue(parsed[key]) : undefined;
      if (value) clean[key] = value;
    }
    return clean;
  } catch {
    return {};
  }
}

export function captureCampaignAttribution(rawUrl: string, storage?: Pick<Storage, 'getItem' | 'setItem'>): CampaignAttribution {
  const incoming = extractCampaignFromUrl(rawUrl);
  const existing = readStoredAttribution(storage);
  const merged: CampaignAttribution = { ...existing, ...incoming };
  if (Object.keys(incoming).length > 0) {
    try {
      (storage ?? window.sessionStorage).setItem(ANALYTICS_REFERRAL_STORAGE_KEY, JSON.stringify(merged));
    } catch {}
  }
  return merged;
}

export function getAnalyticsCampaignAttribution(storage?: Pick<Storage, 'getItem'>): CampaignAttribution {
  return readStoredAttribution(storage);
}

const formatUtcDay = (date = new Date()): string => date.toISOString().slice(0, 10);

export function bucketDaysSince(days: number): ReturnVisitBucket {
  if (days <= 1) return '1';
  if (days <= 7) return '2-7';
  if (days <= 14) return '8-14';
  if (days <= 30) return '15-30';
  if (days <= 60) return '31-60';
  return '61+';
}

export function evaluateVisit(lastDay: string | null, today = formatUtcDay()): VisitEvent | null {
  if (!lastDay || !VISIT_DATE_PATTERN.test(lastDay)) return { name: 'first_visit' };
  if (lastDay === today) return null;
  const lastMs = Date.parse(`${lastDay}T00:00:00Z`);
  const todayMs = Date.parse(`${today}T00:00:00Z`);
  if (!Number.isFinite(lastMs) || !Number.isFinite(todayMs) || todayMs <= lastMs) return null;
  const days = Math.round((todayMs - lastMs) / MS_PER_DAY);
  return { name: 'return_visit', days_since_last_visit: bucketDaysSince(days) };
}

export async function consumeVisitEvent(storage?: Pick<Storage, 'getItem' | 'setItem'>, today = formatUtcDay()): Promise<VisitEvent | null> {
  if (trackedVisitInSession && !storage) return null;
  const run = (): VisitEvent | null => {
    const store = storage ?? window.localStorage;
    try {
      const previous = store.getItem(ANALYTICS_VISITED_STORAGE_KEY);
      const event = evaluateVisit(previous, today);
      if (event) store.setItem(ANALYTICS_VISITED_STORAGE_KEY, today);
      if (!storage) trackedVisitInSession = true;
      return event;
    } catch {
      return null;
    }
  };
  if (!storage && typeof navigator !== 'undefined' && navigator.locks?.request) {
    try {
      return await navigator.locks.request(VISIT_TRACK_LOCK_NAME, () => run());
    } catch {
      return run();
    }
  }
  return run();
}
