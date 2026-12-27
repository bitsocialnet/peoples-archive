// Loads covers for the books on the screen, a few at a time and newest first. A
// book that leaves the screen before its turn is not asked for.
import { useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { SAMPLE, imageType, isWhitePage } from '../../catalogue/covers.ts';
import { bridge, useApp } from '../store.ts';
import { isPublic } from './library.ts';
import type { Book, PublicRow } from './library.ts';

const AT_ONCE = 6;
const KEPT = 500;
const pictures = new Map<string, string>();
type Wanted = { book: PublicRow; archive: boolean; show: Set<(url: string) => void> };
const waiting = new Map<string, Wanted>();
const loading = new Map<string, Wanted>();

function next(): void {
  if (loading.size >= AT_ONCE) return;
  const [id, wanted] = [...waiting].at(-1) ?? [];
  if (!id || !wanted) return;
  waiting.delete(id);
  loading.set(id, wanted);
  const { item, list, n } = wanted.book;
  void bridge
    .cover(item, list && n ? { list, n } : undefined, wanted.archive)
    .catch(() => undefined)
    .then(async (data) => {
      const url = data && (await picture(data).catch(() => undefined));
      if (url) {
        pictures.set(id, url);
        for (const show of wanted.show) show(url);
        const [oldest] = pictures;
        if (pictures.size > KEPT) {
          URL.revokeObjectURL(oldest[1]);
          pictures.delete(oldest[0]);
        }
      }
      loading.delete(id);
      next();
    });
  next();
}
async function picture(data: Uint8Array<ArrayBuffer>): Promise<string | undefined> {
  const type = imageType(data);
  if (!type) return undefined;
  const blob = new Blob([data], { type });
  const image = await createImageBitmap(blob);
  const pen = new OffscreenCanvas(SAMPLE, SAMPLE).getContext('2d');
  pen?.drawImage(image, 0, 0, SAMPLE, SAMPLE);
  image.close();
  return pen && isWhitePage(pen.getImageData(0, 0, SAMPLE, SAMPLE).data) ? undefined : URL.createObjectURL(blob);
}
function want(book: PublicRow, archive: boolean, show: (url: string) => void): () => void {
  const wanted = loading.get(book.id) ?? waiting.get(book.id) ?? { book, archive, show: new Set() };
  wanted.show.add(show);
  if (!loading.has(book.id)) {
    waiting.delete(book.id);
    waiting.set(book.id, wanted);
    next();
  }
  return () => {
    wanted.show.delete(show);
    if (!wanted.show.size) waiting.delete(book.id);
  };
}

export function useCover(book: Book): [RefObject<HTMLSpanElement | null>, string | undefined] {
  const from = useApp((s) => s.look.covers);
  const box = useRef<HTMLSpanElement>(null);
  const [picture, setPicture] = useState<{ id: string; url: string }>();
  const wanted = from !== 'none' && isPublic(book) ? book : undefined;
  const known = wanted && (pictures.get(wanted.id) ?? (picture?.id === wanted.id ? picture.url : undefined));
  const id = wanted?.id;
  useEffect(() => {
    const node = box.current;
    if (!node || !wanted || known) return undefined;
    let cancel: (() => void) | undefined;
    const observer = new IntersectionObserver(([entry]) => {
      cancel?.();
      cancel = entry.isIntersecting ? want(wanted, from === 'all', (url) => setPicture({ id: wanted.id, url })) : undefined;
    });
    observer.observe(node);
    return () => {
      observer.disconnect();
      cancel?.();
    };
    // The same book can arrive as a new object. Only another book asks again.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [id, from, !known]);
  return [box, known];
}
