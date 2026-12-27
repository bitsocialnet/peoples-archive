// Pure text normalization helpers for titles, authors, and ISO 639-2 language codes.
// Runs in both Node and browsers with zero platform dependencies.
export type Field = string | number | readonly (string | number)[] | undefined;

const first = (v: Field): string | number => (typeof v === 'object' ? v[0] : v) ?? '';
export const tidy = (v: Field) =>
  String(first(v))
    .normalize('NFC')
    .replace(/[\p{Cc}\p{Cs}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
export const clip = (v: string, max: number) =>
  v.length <= max
    ? v
    : v
        .slice(0, max - 1)
        .replace(/[\uD800-\uDBFF]$/, '')
        .trimEnd() + '…';

// Library records end titles with cataloguing punctuation: "Emma /", "Faust ;".
export const title = (v: Field) =>
  clip(
    tidy(v)
      .replace(/^\[(.+)\]$/, '$1')
      .replace(/(?:[\s/:;,=]|\s\.{2,})+$/, '')
      .replace(/^[\s/:;,=]+/, ''),
    300,
  );

// "Shelley, Mary Wollstonecraft, 1797-1851" becomes "Mary Wollstonecraft Shelley".
export function author(v: Field): string {
  const name = tidy(v)
    .replace(/\s*\([^)]*\)/g, '')
    .replace(/,?\s*(?:(?:b|d|fl|ca)\.?\s*)?\d{3,4}\??\s*(?:-\s*(?:\d{3,4}\??)?)?.*$/, '')
    .replace(/[\s.,;:/]+$/, '');
  const dotted = (s: string) => s.replace(/(?<=^|[\s.])\p{Lu}$/u, '$&.');
  const [last, given, ...more] = name.split(/\s*,\s*/).filter(Boolean);
  if (!given || given === last) return clip(last ?? '', 200);
  // A peer is filed under the title: "Tennyson, Alfred Tennyson, Baron".
  const full = given.endsWith(' ' + last) ? given : dotted(given) + ' ' + last;
  const ranks = /^(?:lord|lady|baron|baroness|earl|count|duke|duchess|prince|princess|king|queen|emperor|empress|pope|bishop|saint|mrs|jr|sr)\b/i;
  if (ranks.test(given)) return clip([last, given].join(', '), 200);
  const sir = more.some((s) => /^sir$/i.test(s)) ? 'Sir ' : '';
  return clip([sir + full, ...more.filter((s) => ranks.test(s))].join(', '), 200);
}

const named: Record<string, string> = {
  english: 'eng',
  german: 'ger',
  deutsch: 'ger',
  french: 'fre',
  francais: 'fre',
  spanish: 'spa',
  italian: 'ita',
  latin: 'lat',
  dutch: 'dut',
  portuguese: 'por',
  russian: 'rus',
  greek: 'gre',
  hebrew: 'heb',
  arabic: 'ara',
  swedish: 'swe',
  danish: 'dan',
  norwegian: 'nor',
  polish: 'pol',
  chinese: 'chi',
  japanese: 'jpn',
  welsh: 'wel',
};
const twoLetter: Record<string, string> = {
  en: 'eng',
  de: 'ger',
  fr: 'fre',
  es: 'spa',
  it: 'ita',
  la: 'lat',
  nl: 'dut',
  pt: 'por',
  ru: 'rus',
};
export function language(v: Field): string {
  const code = tidy(v).toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
  const known = named[code] ?? twoLetter[code];
  if (known) return known;
  return /^[a-z]{3}$/.test(code) && !['und', 'mul', 'zxx', 'mis'].includes(code) ? code : '';
}
