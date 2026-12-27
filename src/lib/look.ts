// The reader's choices: browse layout, navigation and colours. They are applied
// before the page is drawn, so the first frame already has them.
export type LayoutName = 'covers' | 'conversation' | 'list' | 'table' | 'shelves';
export type NavName = 'rail' | 'sidebar' | 'top';
// Navigation, page, panels, text, then buttons and links. Everything else is derived from them.
export type Colours = readonly [string, string, string, string, string];
export type Theme = { id: string; name: string; light: Colours; dark: Colours; cloth: readonly string[] };
export type CustomTheme = { id: string; name: string; colours: Colours };
export type Look = {
  layout: LayoutName;
  nav: NavName;
  mode: 'system' | 'light' | 'dark';
  size: 'small' | 'medium' | 'large';
  // Which pictures of covers to show: any, only those that came with a list, or none.
  covers: 'all' | 'packed' | 'none';
  theme: string;
  custom: CustomTheme[];
};

export const themes: readonly Theme[] = [
  {
    id: 'oxblood',
    name: 'Oxblood',
    light: ['#4c0f1f', '#ffffff', '#f6f2f2', '#1c1114', '#7d1a34'],
    dark: ['#2c0913', '#171012', '#221819', '#f3eaea', '#e59aa9'],
    cloth: ['#6a1b2d', '#26364a', '#3c4a3c', '#7d7059', '#43393c', '#9b948d'],
  },
  {
    id: 'lapis',
    name: 'Lapis',
    light: ['#16294d', '#ffffff', '#f1f4f8', '#0f1a2c', '#1f4690'],
    dark: ['#0a1428', '#0e1420', '#171f2e', '#e8edf5', '#9bb9ee'],
    cloth: ['#1d3a6e', '#5f2a31', '#39505a', '#877a58', '#2a2f3a', '#98a0ab'],
  },
  {
    id: 'ink',
    name: 'Ink',
    light: ['#0c0c0c', '#ffffff', '#f4f4f4', '#0c0c0c', '#0c0c0c'],
    dark: ['#000000', '#0e0e0e', '#1a1a1a', '#f2f2f2', '#f2f2f2'],
    cloth: ['#1c1c1c', '#4d4d4d', '#6f6f6f', '#343434', '#8d8d8d', '#a9a9a9'],
  },
  {
    id: 'pine',
    name: 'Pine',
    light: ['#10211c', '#ffffff', '#eff3f1', '#10201a', '#1f5a45'],
    dark: ['#0a1511', '#10201b', '#182c25', '#e9f0ec', '#a3ccb8'],
    cloth: ['#1f4d3d', '#5a2a2a', '#2c3f52', '#7a7150', '#34423c', '#94a39b'],
  },
  {
    id: 'stone',
    name: 'Stone',
    light: ['#1a1a19', '#e3e4e2', '#f1f1ef', '#141413', '#141413'],
    dark: ['#0b0b0a', '#1b1b1a', '#272725', '#ededea', '#ededea'],
    cloth: ['#57202a', '#20344a', '#2f4638', '#6d5c3b', '#3b3a39', '#85837c'],
  },
  {
    id: 'slate',
    name: 'Slate',
    light: ['#26323a', '#ffffff', '#f1f3f5', '#141a1e', '#2f5468'],
    dark: ['#141b20', '#12171b', '#1c2328', '#e9eef1', '#9cc0d2'],
    cloth: ['#2f4a5a', '#5b2b2b', '#46523f', '#7c6d52', '#383d42', '#929a9f'],
  },
  {
    id: 'bronze',
    name: 'Bronze',
    light: ['#33261a', '#ffffff', '#f5f3f0', '#1d1611', '#75501c'],
    dark: ['#1b130c', '#16120e', '#211b15', '#f1ebe3', '#d6b27c'],
    cloth: ['#5f431f', '#2d3a45', '#5a2424', '#3f4a3a', '#3d352e', '#988c7c'],
  },
  {
    id: 'porphyry',
    name: 'Porphyry',
    light: ['#35172f', '#ffffff', '#f5f1f4', '#1c1019', '#6a2a5b'],
    dark: ['#1e0c1a', '#170f15', '#22181f', '#f2eaf0', '#d8a8cb'],
    cloth: ['#54224a', '#2b3550', '#5e2630', '#6f6554', '#3a333c', '#978e97'],
  },
];
export const swatches = ['Navigation', 'Page', 'Panels', 'Text', 'Buttons and links'];
export const options = {
  layout: ['covers', 'conversation', 'list', 'table', 'shelves'],
  nav: ['rail', 'sidebar', 'top'],
  mode: ['system', 'light', 'dark'],
  size: ['small', 'medium', 'large'],
  covers: ['all', 'packed', 'none'],
} as const;
export const MAX_CUSTOM = 24;

const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const mix = (a: string, b: string, part: number) => {
  const other = channels(b);
  const sum = channels(a).map((v, i) => Math.round(v * part + other[i] * (1 - part)));
  return '#' + sum.map((v) => v.toString(16).padStart(2, '0')).join('');
};
const luminance = (hex: string) => {
  const [r, g, b] = channels(hex).map((v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (high + 0.05) / (low + 0.05);
};
const extreme = (ground: string) => (contrast('#ffffff', ground) >= contrast('#000000', ground) ? '#ffffff' : '#000000');
const best = (ground: string, ...inks: string[]) => inks.find((c) => contrast(c, ground) >= 4.5) ?? extreme(ground);
// Keep a chosen colour if it can be read on every ground, else move it only as far as needed.
function readable(colour: string, grounds: string[], least = 4.5) {
  for (let part = 20; part >= 0; part--) {
    const next = mix(colour, extreme(grounds[0]), part / 20);
    if (grounds.every((ground) => contrast(next, ground) >= least)) return next;
  }
  return extreme(grounds[0]);
}

export function palette([band, ground, panel, text, link]: Colours, cloth?: readonly string[]) {
  const ink = readable(text, [ground]);
  // Backgrounds give way towards the page colour until text can be read on them.
  const under = (colour: string) => {
    let next = colour;
    for (let part = 19; part >= 0 && contrast(ink, next) < 4.5; part--) next = mix(colour, ground, part / 20);
    return next;
  };
  const surface = under(panel);
  const accent = readable(link, [ground, surface]);
  const chosen = under(mix(accent, ground, 0.12));
  const covers = cloth ?? [
    mix(accent, '#000000', 0.8),
    band,
    mix(accent, '#4a4a4a', 0.45),
    mix(band, '#8a8478', 0.35),
    mix(accent, '#2a2a2a', 0.25),
    mix(accent, '#9a968e', 0.2),
  ];
  return {
    dark: luminance(ground) < 0.18,
    adjusted: ink !== text || surface !== panel || accent !== link,
    vars: {
      band,
      'on-band': best(band, ground, ink, surface),
      ground,
      surface,
      ink,
      accent,
      'on-accent': best(accent, ground, surface, ink),
      chosen,
      muted: readable(mix(ink, ground, 0.68), [ground, surface, chosen]),
      rule: mix(ink, ground, 0.15),
      line: mix(ink, ground, 0.42),
      error: readable('#a8322a', [ground, surface]),
      ...Object.fromEntries(
        covers.flatMap((c, i) => [
          ['cloth-' + i, c],
          ['foil-' + i, best(c, '#fbf7f0', '#141414')],
        ]),
      ),
    },
  };
}

const isColours = (list: unknown): list is Colours =>
  Array.isArray(list) && list.length === swatches.length && list.every((c) => typeof c === 'string' && /^#[0-9a-f]{6}$/.test(c));
const isCustom = (theme: unknown): theme is CustomTheme => {
  const { id, name, colours } = (theme ?? {}) as Partial<Record<keyof CustomTheme, unknown>>;
  return typeof id === 'string' && /^custom-\d+$/.test(id) && typeof name === 'string' && isColours(colours);
};
const oneOf = <T extends string>(values: readonly T[], value: unknown, otherwise: T): T => values.find((v) => v === value) ?? otherwise;

export function restoreLook(): Look {
  let stored: Partial<Record<keyof Look, unknown>> = {};
  try {
    stored = (JSON.parse(localStorage.getItem('look') ?? 'null') ?? {}) as typeof stored;
  } catch {
    // Unreadable preferences fall back to the defaults below.
  }
  const custom = (Array.isArray(stored.custom) ? stored.custom : [])
    .filter(isCustom)
    .slice(0, MAX_CUSTOM)
    .map(({ id, name, colours }) => ({ id, name: name.slice(0, 40), colours }));
  return {
    layout: oneOf(options.layout, stored.layout, 'covers'),
    nav: oneOf(options.nav, stored.nav, 'rail'),
    mode: oneOf(options.mode, stored.mode, 'system'),
    size: oneOf(options.size, stored.size, 'medium'),
    covers: oneOf(options.covers, stored.covers, 'all'),
    theme: [...themes, ...custom].find((t) => t.id === stored.theme)?.id ?? themes[0].id,
    custom,
  };
}
export const saveLook = (look: Look): void => localStorage.setItem('look', JSON.stringify(look));

export const systemDark = matchMedia('(prefers-color-scheme: dark)');
export const customTheme = (look: Look): CustomTheme | undefined => look.custom.find((t) => t.id === look.theme);
export const isDark = (look: Look, system: boolean): boolean => (look.mode === 'system' ? system : look.mode === 'dark');
export const coloursOf = (theme: Theme | CustomTheme, dark: boolean): Colours => ('colours' in theme ? theme.colours : theme[dark ? 'dark' : 'light']);
export const themeOf = (look: Look): Theme | CustomTheme => customTheme(look) ?? themes.find((t) => t.id === look.theme) ?? themes[0];

export function applyLook(look: Look, system: boolean): void {
  const root = document.documentElement;
  const theme = themeOf(look);
  const { dark, vars } = palette(coloursOf(theme, isDark(look, system)), 'cloth' in theme ? theme.cloth : undefined);
  for (const [name, value] of Object.entries(vars)) root.style.setProperty('--' + name, value);
  root.style.colorScheme = dark ? 'dark' : 'light';
  root.dataset.nav = look.nav;
  root.dataset.size = look.size;
}
