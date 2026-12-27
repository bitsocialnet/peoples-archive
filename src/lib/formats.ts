// What the app calls each format, in full and in short.
import type { Format } from '../../catalogue/format.ts';

export const formatNames: Record<Format, [short: string, long: string]> = {
  epub: ['EPUB', 'E-book (EPUB)'],
  pdf: ['PDF', 'Pages (PDF)'],
  text: ['Text', 'Plain text'],
  mobi: ['MOBI', 'Kindle (MOBI)'],
  azw3: ['AZW3', 'Kindle (AZW3)'],
  djvu: ['DjVu', 'Scanned pages (DjVu)'],
  cbz: ['CBZ', 'Comic (CBZ)'],
  cbr: ['CBR', 'Comic (CBR)'],
  fb2: ['FB2', 'E-book (FB2)'],
  daisy: ['DAISY', 'For screen readers (DAISY)'],
};
