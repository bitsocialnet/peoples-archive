// Installing the web app. Chrome and its relatives offer a button for it. In
// other browsers it is in a menu, so there the app says where.
import { create } from 'zustand';

type Offer = Event & { prompt: () => Promise<unknown> };
const isInstalled = () => window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
export const useInstall = create<{ offer: Offer | null; installed: boolean }>(() => ({ offer: null, installed: isInstalled() }));

// The browser makes its offer once, early, so this listens from the start.
if (!window.archive) {
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    useInstall.setState({ offer: event as Offer });
  });
  window.addEventListener('appinstalled', () => useInstall.setState({ offer: null, installed: true }));
}
export async function install(): Promise<void> {
  const { offer } = useInstall.getState();
  // An offer can only be used once.
  useInstall.setState({ offer: null });
  await offer?.prompt();
}

const agent = navigator.userAgent;
const isTouchApple = /iPhone|iPad|iPod/.test(agent) || (/Macintosh/.test(agent) && navigator.maxTouchPoints > 1);
export const howToInstall = isTouchApple
  ? 'Tap Share, then Add to Home Screen. Open it from there once while this website works, so it can keep its own copy.'
  : /Firefox/.test(agent)
    ? /Android/.test(agent)
      ? 'Open the browser’s menu and choose Install or Add to Home screen.'
      : 'Firefox may not offer this on your computer. Bookmark this page instead. It opens without the website too.'
    : /Safari/.test(agent) && !/Chrom|Edg/.test(agent)
      ? 'In the File menu, choose Add to Dock. Open it from there once while this website works, so it can keep its own copy.'
      : 'Open the browser’s menu and look for Install. If it isn’t there, the app may already be installed.';
