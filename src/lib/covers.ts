// The picture for a book's cover. For the archive's own books it is a plain image
// link, which the browser loads, keeps and forgets as on any other website. The
// archive sees the reader's IP address and which covers are on the screen.
// Other books can have one that came with their list.
import { useEffect, useState } from 'react';
import type { SyntheticEvent } from 'react';
import { SAMPLE, imageType, isWhitePage, pictureAt } from '../../catalogue/covers.ts';
import { bridge, useApp } from '../store.ts';
import { isPublic, kindAs } from './library.ts';
import type { Book } from './library.ts';

// Whether a picture is worth showing, once it has loaded.
const looked = new Map<string, boolean>();
function isCover(image: HTMLImageElement): boolean {
  const pen = new OffscreenCanvas(SAMPLE, SAMPLE).getContext('2d');
  pen?.drawImage(image, 0, 0, SAMPLE, SAMPLE);
  return !pen || !isWhitePage(pen.getImageData(0, 0, SAMPLE, SAMPLE).data);
}

function says(book: Book, image: HTMLImageElement): boolean {
  const kind = kindAs(book);
  // An empty page says nothing about a book. The first page of a paper is meant to be white.
  if (kind === 'book') return isCover(image);
  // For a recording without a picture, the archive draws its sound waves. Those are much wider than a sleeve.
  return kind !== 'music' || image.naturalWidth < image.naturalHeight * 1.6;
}

type Picture = { src: string; shown: boolean; onLoad: (event: SyntheticEvent<HTMLImageElement>) => void; onError: () => void };
export function useCover(book: Book): Picture | undefined {
  const on = useApp((s) => s.look.covers === 'all');
  const [, look] = useState(0);
  const [packed, setPacked] = useState<{ id: string; url: string }>();
  const [failed, setFailed] = useState('');
  // A program looks like nothing in particular, and JSTOR put the same notice in front of all its articles.
  const wanted = on && isPublic(book) && book.kind !== 'software' && !book.item.startsWith('jstor-') ? book : undefined;
  const id = wanted?.id ?? '';
  const link = wanted && pictureAt(wanted.item);
  useEffect(() => {
    if (link || !wanted?.list || !wanted.n) return undefined;
    let ended = false;
    let url = '';
    const show = async (list: string, n: number) => {
      const data = await bridge.cover(list, n);
      const type = data && imageType(data);
      if (!type || ended) return;
      url = URL.createObjectURL(new Blob([data], { type }));
      setPacked({ id, url });
    };
    show(wanted.list, wanted.n).catch(() => {});
    return () => {
      ended = true;
      if (url) URL.revokeObjectURL(url);
    };
    // The same book can arrive as a new object. Only another book asks again.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [id, link]);
  const src = link ?? (wanted && packed?.id === id ? packed.url : undefined);
  if (!src || failed === src || looked.get(id) === false) return undefined;
  return {
    src,
    shown: looked.get(id) === true,
    onLoad: ({ currentTarget }) => {
      if (!looked.has(id)) looked.set(id, says(book, currentTarget));
      look((n) => n + 1);
    },
    onError: () => setFailed(src),
  };
}
