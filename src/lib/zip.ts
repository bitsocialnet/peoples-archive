// Writes a zip file without compressing anything. Nearly all of the site is
// compressed already.
const table = Uint32Array.from({ length: 256 }, (_, i) => {
  let value = i;
  for (let bit = 0; bit < 8; bit++) value = value & 1 ? (value >>> 1) ^ 0xedb88320 : value >>> 1;
  return value;
});
function crc32(data: Uint8Array): number {
  let crc = ~0;
  for (const byte of data) crc = table[(crc ^ byte) & 255] ^ (crc >>> 8);
  return ~crc >>> 0;
}

export type Packed = { path: string; data: Uint8Array<ArrayBuffer> };
export function zip(files: readonly Packed[], made = new Date()): Blob {
  const day = ((made.getFullYear() - 1980) << 9) | ((made.getMonth() + 1) << 5) | made.getDate();
  const time = (made.getHours() << 11) | (made.getMinutes() << 5) | (made.getSeconds() >> 1);
  const parts: Uint8Array<ArrayBuffer>[] = [];
  const directory: Uint8Array<ArrayBuffer>[] = [];
  let offset = 0;
  const fields = (length: number, values: [at: number, size: 2 | 4, value: number][], name = new Uint8Array()) => {
    const data = new Uint8Array(length + name.length);
    const view = new DataView(data.buffer);
    for (const [at, size, value] of values) {
      if (size === 2) view.setUint16(at, value, true);
      else view.setUint32(at, value, true);
    }
    data.set(name, length);
    return data;
  };
  for (const { path, data } of files) {
    const name = new TextEncoder().encode(path);
    // Version 2.0, names in UTF-8, stored as they are.
    const shared = (at: number): [number, 2 | 4, number][] => [
      [at, 2, 20],
      [at + 2, 2, 0x800],
      [at + 6, 2, time],
      [at + 8, 2, day],
      [at + 10, 4, crc32(data)],
      [at + 14, 4, data.length],
      [at + 18, 4, data.length],
      [at + 22, 2, name.length],
    ];
    const head = fields(30, [[0, 4, 0x04034b50], ...shared(4)], name);
    directory.push(fields(46, [[0, 4, 0x02014b50], [4, 2, 20], ...shared(6), [42, 4, offset]], name)); // prettier-ignore
    parts.push(head, data);
    offset += head.length + data.length;
  }
  const size = directory.reduce((n, d) => n + d.length, 0);
  const end = fields(22, [[0, 4, 0x06054b50], [8, 2, files.length], [10, 2, files.length], [12, 4, size], [16, 4, offset]]); // prettier-ignore
  return new Blob([...parts, ...directory, end], { type: 'application/zip' });
}
