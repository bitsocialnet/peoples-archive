// Mounts privacy-sanitized Vercel Web Analytics & Speed Insights strictly on peoples-archive.org.
import { lazy, Suspense, useEffect } from 'react';
import { initWebAnalytics, isAnalyticsEnabled, trackWebPageView } from '../lib/analytics/index.ts';
import { useApp } from '../store.ts';

const LazySpeedInsights = lazy(async () => {
  const [{ SpeedInsights }, { getAnalyticsPage, sanitizeSpeedInsightsEvent }] = await Promise.all([
    import('@vercel/speed-insights/react'),
    import('../lib/analytics/client.ts'),
  ]);
  return {
    default: function SanitizedSpeedInsights() {
      const route = useApp((s) => s.route);
      const kind = useApp((s) => s.kind);
      const forum = useApp((s) => s.forum);
      const page = getAnalyticsPage(route, kind, forum);
      return <SpeedInsights route={page.path} beforeSend={(event) => sanitizeSpeedInsightsEvent(event)} />;
    },
  };
});

export function WebAnalytics() {
  const enabled = isAnalyticsEnabled();
  const route = useApp((s) => s.route);
  const kind = useApp((s) => s.kind);
  const forum = useApp((s) => s.forum);

  useEffect(() => {
    if (!enabled) return;
    initWebAnalytics();
  }, [enabled]);

  useEffect(() => {
    if (!enabled) return;
    trackWebPageView(route, kind, forum);
  }, [enabled, route, kind, forum]);

  if (!enabled) return null;
  return (
    <Suspense fallback={null}>
      <LazySpeedInsights />
    </Suspense>
  );
}
