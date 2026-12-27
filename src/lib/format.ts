export const bytes = (n: number): string => (n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(1) + ' KB' : (n / 1048576).toFixed(1) + ' MB');
export const short = (hash: string): string => hash.slice(0, 9) + '…' + hash.slice(-6);
export const number = (n: number): string => n.toLocaleString('en-US');
export const plural = (n: number, thing: string): string => number(n) + ' ' + thing + (n === 1 ? '' : 's');
const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });
export const brief = (n: number): string => compact.format(n);
export const day = (seconds: number): string => new Date(seconds * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
// Search ignores case, accents and punctuation.
export const clean = (text: string): string =>
  text
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
const languages = new Intl.DisplayNames('en', { type: 'language' });
export function languageName(code: string): string {
  try {
    return languages.of(code) ?? code;
  } catch {
    return code;
  }
}
