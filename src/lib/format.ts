export const bytes = (n: number): string => (n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(1) + ' KB' : (n / 1048576).toFixed(1) + ' MB');
export const short = (hash: string): string => hash.slice(0, 9) + '…' + hash.slice(-6);
export const number = (n: number): string => n.toLocaleString('en-US');
export const plural = (n: number, thing: string): string => number(n) + ' ' + thing + (n === 1 ? '' : 's');
export const people = (n: number): string => number(n) + (n === 1 ? ' person' : ' people');
const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });
export const brief = (n: number): string => compact.format(n);
export const day = (seconds: number): string => new Date(seconds * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
// A service can send any number, and one that is too high is not a date.
export const isTime = (v: unknown): v is number => typeof v === 'number' && v > 0 && !Number.isNaN(new Date(v * 1000).getTime());
// The same with the time, for something that can happen later today.
export const moment = (seconds: number): string => day(seconds) + ', ' + new Date(seconds * 1000).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
// A node signs a new version of a profile every few minutes. Nothing here needs to be more exact than an hour.
export function lastSeen(seconds: number, now = Date.now() / 1000): string {
  const hours = Math.floor((now - seconds) / 3600);
  if (hours < 1) return 'Online within the last hour';
  if (hours < 48) return `Last online ${plural(hours, 'hour')} ago`;
  if (hours < 24 * 60) return `Last online ${plural(Math.floor(hours / 24), 'day')} ago`;
  return 'Last online ' + day(seconds);
}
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
