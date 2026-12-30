// Privacy-sanitized Vercel Web Analytics client for peoples-archive.org.
// Strips all queries, book IDs, community keys, CIDs, profile addresses, and custom source names.
import { inject, pageview, track } from '@vercel/analytics';
import type { BeforeSendEvent } from '@vercel/analytics';
import type { Kind } from '../../../catalogue/format.ts';
import { shippedDefaults } from '../../../directories/shipped.ts';
import type { ForumView } from '../address.ts';
import { kindNames } from '../kinds.ts';
import type { Route } from '../library.ts';
import { captureCampaignAttribution, consumeVisitEvent, getAnalyticsCampaignAttribution } from './campaign.ts';
import { captureInitialLandingUrl, getInitialLandingUrl, isAnalyticsEnabled } from './shared.ts';

const BUILT_IN_SECTIONS = new Set(Object.keys(shippedDefaults.directories));
const ALLOWED_EVENT_VALUES = /^[a-z0-9._:/ -]{1,64}$/i;

export type AnalyticsPage = {
  path: string;
  route: string;
};

export type PostingFailureEvent = 'post_challenge_failed' | 'post_publish_failed' | 'post_cancelled';
export type PostingFailureProps = {
  surface: 'forum' | 'book' | 'share' | 'report';
  kind: 'topic' | 'reply' | 'source' | 'report' | 'vote';
  reason: string;
};

export type ArchiveActionEvent = 'catalogue_load_rest' | 'source_added' | 'file_action' | 'keep_action' | 'bug_report_outcome';
export type ArchiveActionProps = Record<string, string | number | boolean | undefined>;

let injected = false;
let lastPagePath = '';

export function getAnalyticsPage(route: Route, kind: Kind | '' = '', forum?: ForumView): AnalyticsPage {
  if (route === 'home') return { path: '/', route: 'home' };
  if (route === 'browse') {
    if (kind && kind in kindNames) return { path: `/browse/${kindNames[kind].page}`, route: 'browse_kind' };
    return { path: '/browse', route: 'browse' };
  }
  if (route === 'saved') return { path: '/saved', route: 'saved' };
  if (route === 'sources') return { path: '/sources', route: 'sources' };
  if (route === 'profile') return { path: '/profile', route: 'profile' };
  if (route === 'about') return { path: '/about', route: 'about' };
  if (route === 'faq') return { path: '/faq', route: 'faq' };
  if (route === 'keep') return { path: '/keep', route: 'keep' };
  if (route === 'forum') {
    if (!forum || forum.tab === 'sections') {
      if (forum?.section) {
        const code = BUILT_IN_SECTIONS.has(forum.section) ? forum.section : 'custom';
        return { path: `/forum/s/${code}`, route: 'forum_section' };
      }
      return { path: '/forum', route: 'forum_sections' };
    }
    if (forum.tab === 'latest') return { path: '/forum/latest', route: 'forum_latest' };
    if (forum.tab === 'pass') return { path: '/forum/pass', route: 'forum_pass' };
    if (forum.community && forum.thread) return { path: '/forum/thread', route: 'forum_thread' };
    if (forum.community) return { path: '/forum/community', route: 'forum_community' };
    return { path: '/forum/communities', route: 'forum_communities' };
  }
  return { path: '/', route: 'home' };
}

export function sanitizeAnalyticsUrl(rawUrl: string, eventType: 'pageview' | 'event' = 'pageview'): string {
  if (!rawUrl || !URL.canParse(rawUrl)) return '/';
  const url = new URL(rawUrl);
  if (eventType === 'event') return `${url.origin}/`;
  const cleanPath = url.pathname.replace(/\/+$/, '') || '/';
  return `${url.origin}${cleanPath}`;
}

export function sanitizeAnalyticsEvent(event: BeforeSendEvent, webdriver = typeof navigator !== 'undefined' && Boolean(navigator.webdriver)): BeforeSendEvent | null {
  if (webdriver) return null;
  return {
    ...event,
    url: sanitizeAnalyticsUrl(event.url, event.type),
  };
}

export function sanitizeSpeedInsightsEvent<T extends { url: string }>(event: T, webdriver = typeof navigator !== 'undefined' && Boolean(navigator.webdriver)): T | null {
  if (webdriver) return null;
  return {
    ...event,
    url: sanitizeAnalyticsUrl(event.url, 'pageview'),
  };
}

function cleanProperties(props: Record<string, string | number | boolean | undefined>): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined) continue;
    if (typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value))) {
      out[key] = value;
      continue;
    }
    const text = String(value).trim().slice(0, 64);
    if (text && ALLOWED_EVENT_VALUES.test(text)) out[key] = text;
  }
  return out;
}

export function initAnalytics(): void {
  if (injected || !isAnalyticsEnabled()) return;
  if (typeof navigator !== 'undefined' && navigator.webdriver) return;
  captureInitialLandingUrl();
  const attribution = captureCampaignAttribution(getInitialLandingUrl());
  injected = true;
  inject({
    mode: 'production',
    disableAutoTrack: true,
    beforeSend: (event) => sanitizeAnalyticsEvent(event),
  });
  void consumeVisitEvent().then((visit) => {
    if (!visit) return;
    if (visit.name === 'first_visit') track('first_visit', cleanProperties(attribution));
    else track('return_visit', cleanProperties({ ...attribution, days_since_last_visit: visit.days_since_last_visit }));
  });
}

export function trackPageView(page: AnalyticsPage): void {
  if (!isAnalyticsEnabled()) return;
  if (typeof navigator !== 'undefined' && navigator.webdriver) return;
  initAnalytics();
  if (page.path === lastPagePath) return;
  lastPagePath = page.path;
  pageview({ path: page.path, route: page.route });
}

export function trackPostingEvent(name: PostingFailureEvent, props: PostingFailureProps): void {
  if (!isAnalyticsEnabled()) return;
  if (typeof navigator !== 'undefined' && navigator.webdriver) return;
  initAnalytics();
  const attribution = getAnalyticsCampaignAttribution();
  track(name, cleanProperties({ ...attribution, ...props }));
}

export function trackArchiveEvent(name: ArchiveActionEvent, props: ArchiveActionProps = {}): void {
  if (!isAnalyticsEnabled()) return;
  if (typeof navigator !== 'undefined' && navigator.webdriver) return;
  initAnalytics();
  const attribution = getAnalyticsCampaignAttribution();
  track(name, cleanProperties({ ...attribution, ...props }));
}
