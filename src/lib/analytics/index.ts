// Lazy-loaded analytics entry point so @vercel/analytics stays completely out of
// startup, desktop Electron builds, offline mirrors, and localhost sessions.
import type { Kind } from '../../../catalogue/format.ts';
import type { ForumView } from '../address.ts';
import type { Route } from '../library.ts';
import type { ArchiveActionEvent, ArchiveActionProps, PostingFailureEvent, PostingFailureProps } from './client.ts';
import { captureInitialLandingUrl, isAnalyticsEnabled } from './shared.ts';

export { captureInitialLandingUrl, isAnalyticsEnabled };

let clientPromise: Promise<typeof import('./client.ts')> | undefined;
const loadClient = () => (clientPromise ??= import('./client.ts'));

export function initWebAnalytics(): void {
  if (!isAnalyticsEnabled()) return;
  captureInitialLandingUrl();
  void loadClient()
    .then((m) => m.initAnalytics())
    .catch(() => {});
}

export function trackWebPageView(route: Route, kind: Kind | '' = '', forum?: ForumView): void {
  if (!isAnalyticsEnabled()) return;
  void loadClient()
    .then((m) => m.trackPageView(m.getAnalyticsPage(route, kind, forum)))
    .catch(() => {});
}

export function trackPostingFailure(name: PostingFailureEvent, props: PostingFailureProps): void {
  if (!isAnalyticsEnabled()) return;
  void loadClient()
    .then((m) => m.trackPostingEvent(name, props))
    .catch(() => {});
}

export function trackArchiveAction(name: ArchiveActionEvent, props?: ArchiveActionProps): void {
  if (!isAnalyticsEnabled()) return;
  void loadClient()
    .then((m) => m.trackArchiveEvent(name, props))
    .catch(() => {});
}
