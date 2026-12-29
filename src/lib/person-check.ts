// Cloudflare's check that a person is asking, for account services that want one.
// Its script only loads when somebody signs up there. The Mac app can't load it.
const SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
const LOADING = 15_000;
const THINKING = 30_000;
// Once it asks something, the reader gets longer.
const ANSWERING = 120_000;

type Turnstile = { render: (at: HTMLElement, options: Record<string, unknown>) => string | null | undefined; remove: (widget: string) => void };
const loaded = () => (window as Window & { turnstile?: Turnstile }).turnstile;

async function load(): Promise<Turnstile> {
  const ready = loaded();
  if (ready) return ready;
  const script = document.createElement('script');
  try {
    await new Promise((resolve, reject) => {
      script.addEventListener('load', resolve);
      script.addEventListener('error', reject);
      setTimeout(reject, LOADING);
      script.src = SCRIPT;
      document.head.append(script);
    });
  } catch {}
  const turnstile = loaded();
  if (turnstile) return turnstile;
  script.remove();
  throw Error('check');
}

// Gives an answer that counts once. `at` stays empty unless there is something to click.
export async function checkPerson(sitekey: string, at: HTMLElement, dark: boolean): Promise<string> {
  const turnstile = await load();
  let widget: string | null | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await new Promise<string>((resolve, reject) => {
      const fail = () => {
        reject(Error('check'));
        return true;
      };
      const within = (ms: number) => {
        clearTimeout(timer);
        timer = setTimeout(fail, ms);
      };
      within(THINKING);
      widget = turnstile.render(at, {
        sitekey,
        action: 'signup',
        appearance: 'interaction-only',
        theme: dark ? 'dark' : 'light',
        retry: 'never',
        'refresh-expired': 'never',
        'response-field': false,
        callback: resolve,
        'error-callback': fail,
        'expired-callback': fail,
        'timeout-callback': fail,
        'unsupported-callback': fail,
        'before-interactive-callback': () => within(ANSWERING),
      });
      if (!widget) fail();
    });
  } finally {
    clearTimeout(timer);
    if (widget) turnstile.remove(widget);
    at.replaceChildren();
  }
}
