// Draws every icon file from the logo in public/mark.svg. Run `yarn icons`
// after changing it. The Mac app's own icon is in desktop/Archive.icon, which
// Apple's Icon Composer can open.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const folder = resolve(import.meta.dirname, '../public');
const [, color, reader] = /fill="(#[a-f0-9]{6})"[^]*fill="#ffffff" d="([^"]+)"/.exec(readFileSync(join(folder, 'mark.svg'), 'utf8')) ?? [];
if (!reader) throw Error('Unexpected logo');

// `side` is the coloured square and `mark` the reader inside it, on a canvas of 1024.
export function drawing({ side, radius, mark }: { side: number; radius: number; mark: number }): string {
  const [edge, scale] = [(1024 - side) / 2, mark / 100];
  // The reader's own drawing is centred a little below the middle of its 100 units.
  const place = `translate(${512 - 50 * scale} ${512 - 51.5 * scale}) scale(${scale})`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
<rect x="${edge}" y="${edge}" width="${side}" height="${side}" rx="${radius}" fill="${color}"/>
<path transform="${place}" fill="#ffffff" d="${reader}"/>
</svg>
`;
}
// The reader alone, for the menu bar. macOS gives it the right colour.
export const silhouette = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 100 100"><path d="${reader}"/></svg>`;
// macOS turns the drawings into pictures, so this needs a Mac.
export function draw(svg: string, sizes: { size: number; to: string }[]): void {
  const temp = mkdtempSync(join(tmpdir(), 'pa-icons-'));
  try {
    const source = join(temp, 'icon.svg');
    writeFileSync(source, svg);
    for (const { size, to } of sizes) execFileSync('/usr/bin/sips', ['-s', 'format', 'png', '-Z', String(size), source, '--out', to], { stdio: 'ignore' });
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}
// An .ico file is a short index followed by ordinary PNG pictures.
function ico(pictures: { size: number; data: Buffer }[]): Buffer {
  const index = Buffer.alloc(6 + 16 * pictures.length);
  index.writeUInt16LE(1, 2);
  index.writeUInt16LE(pictures.length, 4);
  let offset = index.length;
  pictures.forEach(({ size, data }, i) => {
    const at = 6 + 16 * i;
    index.writeUInt8(size, at);
    index.writeUInt8(size, at + 1);
    index.writeUInt16LE(1, at + 4);
    index.writeUInt16LE(32, at + 6);
    index.writeUInt32LE(data.length, at + 8);
    index.writeUInt32LE(offset, at + 12);
    offset += data.length;
  });
  return Buffer.concat([index, ...pictures.map(({ data }) => data)]);
}

if (import.meta.main) {
  const temp = mkdtempSync(join(tmpdir(), 'pa-icons-'));
  try {
    // Browsers show these small, so the square fills the canvas and the reader most of the square.
    const small = [16, 32, 48].map((size) => ({ size, to: join(temp, size + '.png') }));
    draw(drawing({ side: 1024, radius: 200, mark: 760 }), small);
    writeFileSync(join(folder, 'favicon.ico'), ico(small.map(({ size, to }) => ({ size, data: readFileSync(to) }))));
    draw(drawing({ side: 1024, radius: 225, mark: 690 }), [
      { size: 192, to: join(folder, 'icon-192.png') },
      { size: 512, to: join(folder, 'icon-512.png') },
    ]);
    // Phones cut these to their own shape. Android may keep only the middle 80%.
    draw(drawing({ side: 1024, radius: 0, mark: 660 }), [{ size: 180, to: join(folder, 'apple-touch-icon.png') }]);
    draw(drawing({ side: 1024, radius: 0, mark: 560 }), [{ size: 512, to: join(folder, 'icon-maskable-512.png') }]);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}
