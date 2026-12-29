import assert from 'node:assert/strict';
import test from 'node:test';
import {
  bucketDaysSince,
  captureCampaignAttribution,
  consumeVisitEvent,
  evaluateVisit,
  extractCampaignFromUrl,
  sanitizeCampaignValue,
} from '../src/lib/analytics/campaign.ts';
import { getAnalyticsPage, sanitizeAnalyticsEvent, sanitizeAnalyticsUrl, sanitizeSpeedInsightsEvent } from '../src/lib/analytics/client.ts';
import { isAnalyticsEnabled, isAnalyticsHostname } from '../src/lib/analytics/shared.ts';

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
  };
}

test('analytics runs strictly on production https peoples-archive.org web builds', () => {
  assert.equal(isAnalyticsHostname('peoples-archive.org'), true);
  assert.equal(isAnalyticsHostname('www.peoples-archive.org'), true);
  assert.equal(isAnalyticsHostname('PEOPLES-ARCHIVE.ORG'), true);
  assert.equal(isAnalyticsHostname('localhost'), false);
  assert.equal(isAnalyticsHostname('mirror.example.org'), false);
  assert.equal(isAnalyticsHostname('peoples-archive.org.evil.com'), false);

  assert.equal(isAnalyticsEnabled({ isProd: true, isDesktop: false, protocol: 'https:', hostname: 'peoples-archive.org' }), true);
  assert.equal(isAnalyticsEnabled({ isProd: true, isDesktop: false, protocol: 'https:', hostname: 'www.peoples-archive.org' }), true);
  assert.equal(isAnalyticsEnabled({ isProd: false, isDesktop: false, protocol: 'https:', hostname: 'peoples-archive.org' }), false);
  assert.equal(isAnalyticsEnabled({ isProd: true, isDesktop: true, protocol: 'https:', hostname: 'peoples-archive.org' }), false);
  assert.equal(isAnalyticsEnabled({ isProd: true, isDesktop: false, protocol: 'http:', hostname: 'peoples-archive.org' }), false);
  assert.equal(isAnalyticsEnabled({ isProd: true, isDesktop: false, protocol: 'file:', hostname: '' }), false);
  assert.equal(isAnalyticsEnabled({ isProd: true, isDesktop: false, protocol: 'https:', hostname: 'ipfs.io' }), false);
});

test('route sanitizer strips community keys, CIDs, profile addresses, and unknown sections', () => {
  assert.deepEqual(getAnalyticsPage('home'), { path: '/', route: 'home' });
  assert.deepEqual(getAnalyticsPage('browse'), { path: '/browse', route: 'browse' });
  assert.deepEqual(getAnalyticsPage('browse', 'paper'), { path: '/browse/research', route: 'browse_kind' });
  assert.deepEqual(getAnalyticsPage('sources'), { path: '/sources', route: 'sources' });
  assert.deepEqual(getAnalyticsPage('about'), { path: '/about', route: 'about' });
  assert.deepEqual(getAnalyticsPage('faq'), { path: '/faq', route: 'faq' });
  assert.deepEqual(getAnalyticsPage('keep'), { path: '/keep', route: 'keep' });

  // Built-in Forum sections are preserved; custom section codes collapse to /forum/s/custom.
  assert.deepEqual(getAnalyticsPage('forum', '', { tab: 'sections' }), { path: '/forum', route: 'forum_sections' });
  assert.deepEqual(getAnalyticsPage('forum', '', { tab: 'sections', section: 'preservation' }), { path: '/forum/s/preservation', route: 'forum_section' });
  assert.deepEqual(getAnalyticsPage('forum', '', { tab: 'sections', section: 'secret-private-board' }), { path: '/forum/s/custom', route: 'forum_section' });

  // Exact community addresses, thread CIDs, and profile keys are never emitted.
  assert.deepEqual(getAnalyticsPage('forum', '', { tab: 'communities', community: '12D3KooWSecretCommunityKey12345678901234567890' }), {
    path: '/forum/community',
    route: 'forum_community',
  });
  assert.deepEqual(getAnalyticsPage('forum', '', { tab: 'communities', community: 'private.bso', thread: 'QmSecretCid123' }), {
    path: '/forum/thread',
    route: 'forum_thread',
  });
  assert.deepEqual(getAnalyticsPage('profile', ''), { path: '/profile', route: 'profile' });
  assert.deepEqual(getAnalyticsPage('forum', '', { tab: 'pass' }), { path: '/forum/pass', route: 'forum_pass' });
});

test('beforeSend blocks automated browsers and strips query/hash secrets from URLs', () => {
  assert.equal(
    sanitizeAnalyticsUrl('https://peoples-archive.org/forum/s/books?secret=1#forum/c/private.bso/t/Qm123', 'pageview'),
    'https://peoples-archive.org/forum/s/books',
  );
  assert.equal(sanitizeAnalyticsUrl('https://peoples-archive.org/forum/thread?q=hello#hash', 'event'), 'https://peoples-archive.org/');

  const event = { type: 'pageview' as const, url: 'https://peoples-archive.org/browse?q=sensitive#secret' };
  assert.equal(sanitizeAnalyticsEvent(event, true), null);
  assert.deepEqual(sanitizeAnalyticsEvent(event, false), { type: 'pageview', url: 'https://peoples-archive.org/browse' });

  const speed = { url: 'https://peoples-archive.org/sources#sources/private.bso' };
  assert.equal(sanitizeSpeedInsightsEvent(speed, true), null);
  assert.deepEqual(sanitizeSpeedInsightsEvent(speed, false), { url: 'https://peoples-archive.org/sources' });
});

test('campaign attribution scrubs emails, wallets, and peer keys while preserving safe UTMs', () => {
  assert.equal(sanitizeCampaignValue('mental-outlaw'), 'mental-outlaw');
  assert.equal(sanitizeCampaignValue('user@example.com'), undefined);
  assert.equal(sanitizeCampaignValue('0x1234567890abcdef1234567890abcdef12345678'), undefined);
  assert.equal(sanitizeCampaignValue('12D3KooW' + 'A'.repeat(44)), undefined);
  assert.equal(sanitizeCampaignValue('has spaces!'), undefined);

  const extracted = extractCampaignFromUrl('https://peoples-archive.org/?utm_source=youtube&utm_campaign=launch_2026&utm_term=user@example.com#about?utm_medium=video');
  assert.deepEqual(extracted, { utm_source: 'youtube', utm_campaign: 'launch_2026', utm_medium: 'video' });

  const store = memoryStorage();
  const captured = captureCampaignAttribution('https://peoples-archive.org/?utm_source=hn&utm_medium=social', store);
  assert.deepEqual(captured, { utm_source: 'hn', utm_medium: 'social' });
  // Subsequent navigation without UTMs retains session attribution.
  assert.deepEqual(captureCampaignAttribution('https://peoples-archive.org/#forum', store), { utm_source: 'hn', utm_medium: 'social' });
});

test('visit lifecycle emits first_visit and bucketed return_visit without timestamps', async () => {
  assert.equal(bucketDaysSince(1), '1');
  assert.equal(bucketDaysSince(5), '2-7');
  assert.equal(bucketDaysSince(10), '8-14');
  assert.equal(bucketDaysSince(25), '15-30');
  assert.equal(bucketDaysSince(45), '31-60');
  assert.equal(bucketDaysSince(90), '61+');

  assert.deepEqual(evaluateVisit(null, '2026-12-29'), { name: 'first_visit' });
  assert.equal(evaluateVisit('2026-12-29', '2026-12-29'), null);
  assert.deepEqual(evaluateVisit('2026-12-25', '2026-12-29'), { name: 'return_visit', days_since_last_visit: '2-7' });

  const store = memoryStorage();
  assert.deepEqual(await consumeVisitEvent(store, '2026-12-20'), { name: 'first_visit' });
  assert.equal(await consumeVisitEvent(store, '2026-12-20'), null);
  assert.deepEqual(await consumeVisitEvent(store, '2026-12-29'), { name: 'return_visit', days_since_last_visit: '8-14' });
});
