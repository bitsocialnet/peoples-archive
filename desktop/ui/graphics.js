// Original cloth binding artwork. Derive variations from the file digest so
// the same edition looks the same everywhere, without loading remote covers.
const paths = {
  books: 'M4 4v16m4-16v16m4-16v16m3-15 4-1 3 15-4 1z',
  mac: 'M4 17V6a1 1 0 0 1 1-1h14a1 1 0 0 1 1 1v11M2 18h20l-1 2H3z',
  nodes:
    'M12 8a3 3 0 1 0 0-6 3 3 0 1 0 0 6ZM6 21a3 3 0 1 0 0-6 3 3 0 1 0 0 6Zm12 0a3 3 0 1 0 0-6 3 3 0 1 0 0 6Zm-6-13v4m-6 3v-3h12v3',
  search: 'M18 10.5A7.5 7.5 0 1 1 3 10.5a7.5 7.5 0 0 1 15 0Zm-2.2 5.3L21 21',
  refresh: 'M21 5v6h-6m6 0a9 9 0 0 0-17-3M3 19v-6h6m-6 0a9 9 0 0 0 17 3',
  sort: 'M4 6h16M4 12h11M4 18h6',
  down: 'm6 9 6 6 6-6',
  right: 'm9 6 6 6-6 6',
  back: 'm14 6-6 6 6 6',
  close: 'm6 6 12 12M6 18 18 6',
  download: 'M12 3v12m-5-5 5 5 5-5M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4',
  upload: 'M12 16V4m-5 5 5-5 5 5M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4',
  info: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 11v5m0-9v.4',
  check: 'm4 12 5 5L20 6',
  verified: 'm12 2 8 3v6q0 7-8 11-8-4-8-11V5zM8 12l3 3 5-6',
  book: 'M12 6q-4-3-10-2v15q6-1 10 2 4-3 10-2V4q-6-1-10 2Zm0 0v15',
  tune: 'M3 7h6m4 0h8M3 17h10m4 0h4M9 5v4m8 6v4M9 7h4m0 10h4',
  folder: 'M3 7V5q0-1 1-1h5l2 3h9q1 0 1 1v10q0 1-1 1H4q-1 0-1-1zM3 10h18',
  stop: 'M5 5h14v14H5Z',
  offline: 'M3 3l18 18M9 5a8 8 0 0 1 10 10M5 9a8 8 0 0 0 10 10',
};
function icon(name) {
  return (
    '<svg class="glyph" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="' +
    paths[name] +
    '"/></svg>'
  );
}
function esc(value) {
  return String(value).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
}

function repeat(n, f) {
  return Array.from({ length: n }, (_, i) => f(i)).join('');
}
function rays(r, n) {
  return repeat(
    n,
    (i) =>
      '<path transform="rotate(' +
      (360 * i) / n +
      ' 100 149)" d="M100 ' +
      (149 - r) +
      'v-' +
      (i % 2 ? 7 : 12) +
      '"/>',
  );
}
function fir(x, y, h) {
  return (
    '<path transform="translate(' +
    x +
    ' ' +
    y +
    ') scale(' +
    h / 40 +
    ')" fill="currentColor" stroke="none" d="M-1 0v-5h-9l6-11h-4l6-11h-3l5-13 5 13h-3l6 11h-4l6 11h-9v5z"/>'
  );
}
function printArt(theme) {
  const sun = '<circle cx="100" cy="149" r="13"/>' + rays(17, 32);
  const clouds = repeat(
    8,
    (i) =>
      '<path d="M' +
      (44 + (i % 3) * 6) +
      ' ' +
      (140 + i * 4) +
      'h' +
      (18 - i) +
      'm' +
      (68 + i * 2) +
      ' 0h' +
      (18 - i) +
      '"/>',
  );
  const hills =
    '<path d="M40 190l18-21 7 7 12-18 8 7 9-3 15 14 15-22 8 12 5-4 23 25 M40 200l24-15 11 4 15-11 20 8 8-7 13-9 29 18 M54 195l24-29-4 16 11-11m30 7 9-18 5 8-3 4m15-3 12 16"/>';
  const lines = repeat(
    8,
    (i) => '<path d="M' + (48 + i * 2) + ' ' + (208 + i * 3) + 'l15-3 10 2 15-1 18 4 16-2 10 2 13-5"/>',
  );
  const woods = repeat(18, (i) =>
    fir(45 + i * 6.4, 204 - (i % 4), 12 + ((i * 7) % 12) + Math.abs(9 - i) * 2),
  );
  if (theme === 1) return clouds + sun + hills + woods + lines;
  if (theme === 2)
    return (
      '<circle cx="100" cy="155" r="26"/>' +
      rays(32, 40) +
      '<path d="M42 195q16-10 33-1t33 1 50-2m-65-5 6-37v37zm11-4v-41l19 35zm-14 3h37l-7 6H96z"/>' +
      lines +
      repeat(
        4,
        (i) => '<path d="M' + (44 + i * 4) + ' ' + (199 + i * 4) + 'q10-6 20 0t20 0 20 0 20 0 20 0"/>',
      )
    );
  return (
    sun +
    clouds +
    hills +
    lines +
    fir(57, 207, 48) +
    fir(48, 209, 29) +
    fir(141, 205, 36) +
    fir(151, 207, 51) +
    '<path d="M63 200q27-9 61-1l13-3M73 204l12-3 17 1 12-1"/>'
  );
}
function cover(book) {
  const theme = parseInt(book.sha256.slice(3, 5), 16) % 3;
  const [ink, foil] = [
    ['#153d51', '#f6d79a'],
    ['#305844', '#f3d9a1'],
    ['#803e37', '#f7dda4'],
  ][theme];
  const title = book.title.toUpperCase().slice(0, 43);
  const words = title.split(/\s+/);
  const lines = [''];
  for (const word of words) {
    if (lines.at(-1) && lines.at(-1).length + word.length > 14 && lines.length < 3) lines.push('');
    lines[lines.length - 1] = (lines.at(-1) + ' ' + word).trim();
  }
  const titles = lines
    .map(
      (t, i) =>
        '<text x="100" y="' +
        (81 + (i - (lines.length - 1) / 2) * 17) +
        '" font-size="' +
        Math.min(16, 190 / t.length) +
        '">' +
        esc(t) +
        '</text>',
    )
    .join('');
  const stars = repeat(
    5,
    (i) =>
      '<path transform="translate(' +
      (64 + 18 * i) +
      ' 40) scale(' +
      (i === 2 ? 1.5 : 0.65) +
      ')" d="M0-5L1-1 4 0 1 1 0 5-1 1-4 0-1-1Z" fill="' +
      foil +
      '"/>',
  );
  return (
    '<span class="cover" aria-hidden="true"><svg viewBox="0 0 192 286" xmlns="http://www.w3.org/2000/svg"><rect width="192" height="286" fill="' +
    ink +
    '"/><g stroke="' +
    foil +
    '" fill="none" stroke-width="1"><path d="M25 14h150v258H25zm4 4h142v250H29z"/><path d="M29 33q14 0 14-15m114 0q0 15 14 15M29 253q14 0 14 15m114 0q0-15 14-15"/>' +
    stars +
    '<path d="M74 108h22m8 0h22m-29 0 3-3 3 3-3 3Z"/><g color="' +
    foil +
    '" stroke-width=".92">' +
    printArt(theme) +
    '</g></g><g text-anchor="middle" fill="' +
    foil +
    '" font-family="Georgia,serif" letter-spacing=".8">' +
    titles +
    '<text x="100" y="249" font-size="10" letter-spacing="3">' +
    book.year +
    '</text></g></svg></span>'
  );
}
