import { useState } from 'react';
import type { Profile } from '../../profiles/profile.ts';
import { useCover } from '../lib/covers.ts';
import { isPublic, kindAs } from '../lib/library.ts';
import type { Book } from '../lib/library.ts';

const paths = {
  menu: 'M4 6.500h16M4 12h16M4 17.500h16',
  home: 'M4 11 12 4l8 7v9h-5v-6H9v6H4z',
  books: 'M4 4v16m4-16v16m4-16v16m3-15 4-1 3 15-4 1z',
  research: 'M6 3h8l4 4v14H6zM14 3v4h4M9 12h6m-6 4h6',
  music: 'M9 18V5l10-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0Zm10-2a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
  film: 'M4 5h16v14H4zM8 5v14m8-14v14M4 9.700h4m-4 4.600h4m8-4.600h4m-4 4.600h4',
  images: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15.500 9h.1',
  software: 'm8 7-5 5 5 5m8-10 5 5-5 5M13.500 5l-3 14',
  // Every kind of file at once.
  all: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  play: 'M7 4.500v15L19.500 12Z',
  // A disk, for what is kept in this browser.
  saved: 'M6 3h12v18l-6-4.500L6 21z',
  mac: 'M4 17V6a1 1 0 0 1 1-1h14a1 1 0 0 1 1 1v11M2 18h20l-1 2H3z',
  nodes: 'M12 8a3 3 0 1 0 0-6 3 3 0 1 0 0 6ZM6 21a3 3 0 1 0 0-6 3 3 0 1 0 0 6Zm12 0a3 3 0 1 0 0-6 3 3 0 1 0 0 6Zm-6-13v4m-6 3v-3h12v3',
  search: 'M18 10.5A7.5 7.5 0 1 1 3 10.5a7.5 7.5 0 0 1 15 0Zm-2.2 5.3L21 21',
  refresh: 'M21 5v6h-6m6 0a9 9 0 0 0-17-3M3 19v-6h6m-6 0a9 9 0 0 0 17 3',
  sort: 'M4 6h16M4 12h11M4 18h6',
  down: 'm6 9 6 6 6-6',
  up: 'm6 15 6-6 6 6',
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
  talk: 'M4 5h16v11h-9l-5 4v-4H4z',
  signal: 'M5 15a8.500 8.500 0 1 1 14 0M8.500 13a4.500 4.500 0 1 1 7 0M12 11v10',
  plus: 'M12 5v14M5 12h14',
  person: 'M12 11.500a4.250 4.250 0 1 0 0-8.500 4.250 4.250 0 0 0 0 8.500ZM4 21a8 8 0 0 1 16 0',
  // A rosette, for the Curator Pass.
  pass: 'M12 14.500a6 6 0 1 0 0-12 6 6 0 0 0 0 12ZM8.500 13.500 7 21.500l5-2.500 5 2.500-1.500-8',
  phone: 'M7 3h10a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Zm4 15h2',
  globe: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM3 12h18M12 3q8 9 0 18M12 3q-8 9 0 18',
  // For sources. Like a feed, somebody else keeps adding to one, and it only says where things are.
  feed: 'M4 11a9 9 0 0 1 9 9M4 4a16 16 0 0 1 16 16M5.500 17a1.500 1.500 0 1 0 0 3 1.500 1.500 0 0 0 0-3Z',
  layers: 'm12 3 9 5-9 5-9-5zM3 12.500l9 5 9-5M3 17l9 5 9-5',
  // Three circles, because a dot as thin as the other lines is hard to see.
  more: 'M5 11a1 1 0 1 0 0 2 1 1 0 0 0 0-2ZM12 11a1 1 0 1 0 0 2 1 1 0 0 0 0-2ZM19 11a1 1 0 1 0 0 2 1 1 0 0 0 0-2Z',
  copy: 'M9 9h10v10H9zM5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1',
  flag: 'M5 21V4m0 0h11l-2 4 2 4H5',
  vote: 'M9 12l2 2 4-4M5 4h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1Z',
};
export type IconName = keyof typeof paths;
export const Icon = ({ name }: { name: IconName }) => (
  <svg className='glyph' aria-hidden='true' viewBox='0 0 24 24' fill='none' stroke='currentColor' strokeWidth='1.6' strokeLinecap='round' strokeLinejoin='round'>
    <path d={paths[name]} />
  </svg>
);

// Each section of the Forum has the picture of what it is about.
const sectionIcons: Record<string, IconName> = {
  books: 'books',
  research: 'research',
  music: 'music',
  film: 'film',
  images: 'images',
  software: 'software',
  sources: 'feed',
  preservation: 'verified',
  requests: 'flag',
  meta: 'talk',
};

const iconForSection = (code: string, kind?: string): IconName =>
  sectionIcons[code] ??
  (kind === 'paper' ? 'research' : kind === 'audio' ? 'music' : kind === 'video' ? 'film' : kind === 'image' ? 'images' : kind === 'software' ? 'software' : 'talk');
export const SectionIcon = ({ slot: { code, kind } }: { slot: { code: string; kind?: string } }) => <Icon name={iconForSection(code, kind)} />;

// The logo is an A for Archive with a person standing in its door. On its own, the
// same person counts who has a book in a private trial.
const marks = {
  logo: 'M35 5H65L97 95H70.1L64.1 70.5C62.18 62.66 57.9 56.5 50 56.5C42.1 56.5 37.82 62.66 35.9 70.5L29.9 95H3ZM38 37.5a12 12 0 1 0 24 0a12 12 0 1 0-24 0Z',
  person:
    'M50 5a15.54 15.54 0 1 0 0 31.08a15.54 15.54 0 1 0 0-31.08ZM76.03 95L68.26 63.27C65.77 53.12 60.23 45.14 50 45.14C39.77 45.14 34.23 53.12 31.74 63.27L23.97 95Z',
};
export const Mark = ({ name = 'person' }: { name?: keyof typeof marks }) => (
  <svg className={name} aria-hidden='true' viewBox='0 0 100 100' fill='currentColor'>
    <path d={marks[name]} />
  </svg>
);
// The name, with the logo as its A. The logo never stands next to it: it would read as one more letter.
export const Wordmark = () => (
  <span className='wordmark' role='img' aria-label='People’s Archive'>
    <span aria-hidden='true'>
      People’s {/* The letter itself can't be seen. It is there for copying the name. */}
      <i>A</i>
      <svg viewBox='0 0 90 100' fill='currentColor'>
        <path d='M30.500 0H59.500L90 100H64L58.340 69.250C56.750 60.630 52.470 54.880 45 54.880C37.530 54.880 33.250 60.630 31.660 69.250L26 100H0ZM33.500 35.880a11.500 11.500 0 1 0 23 0a11.500 11.500 0 1 0-23 0Z' />
      </svg>
      rchive
    </span>
  </span>
);
// A collection has a small cloth binding with its initial, and a person a round one.
// The key picks the cloth, so two people with the same name still look different.
export function Badge({ name, id, round }: { name: string; id: string; round?: boolean }) {
  const cloth = [...id].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7) % 6;
  return (
    <span className={`badge cloth-${cloth}${round ? ' round' : ''}`} aria-hidden='true'>
      {/[\p{L}\p{N}]/u.exec(name)?.[0].toUpperCase() ?? '?'}
    </span>
  );
}
// The picture that somebody chose for their profile. It is on a site of theirs, which sees who looks at it,
// so only the profile itself shows it, and everywhere else they have their badge.
export function Portrait({ profile: { key, name, picture } }: { profile: Pick<Profile, 'key' | 'name' | 'picture'> }) {
  const [failed, setFailed] = useState('');
  if (!picture || failed === picture) return <Badge name={name} id={key} round />;
  return <img className='badge round' src={picture} alt='' referrerPolicy='no-referrer' decoding='async' draggable={false} onError={() => setFailed(picture)} />;
}
export const Dot = ({ status }: { status: string }) => <span className={'dot ' + status} aria-hidden='true' />;

// The file's own picture, if there is one. Until it has loaded, and otherwise, a plain
// shape that says what kind of file it is: a cloth binding, a sheet of paper, a record in its
// sleeve, a frame of film, a photograph or a print-out. The file digest picks one of the
// theme's six cloths, so an edition keeps its place in the set.
const Title = ({ book, title }: { book: Book; title: string }) => (
  <span>
    <b>{title}</b>
    <i>{book.author}</i>
    <i>{book.year || ''}</i>
  </span>
);
export function Cover({ book }: { book: Book }) {
  const kind = kindAs(book);
  const picture = useCover(book);
  // Old title pages run on for lines. A binding shows the part before the first colon.
  const [main] = book.title.split(/\s*[:;]\s|,\s(?:or|by|with|being|containing)\b/i);
  const title = main.length > 64 ? main.slice(0, 62).replace(/\s+\S*$/, '') + '…' : main;
  // The longest word decides the size of the title.
  const longest = Math.max(...title.split(/[\s-]/).map((word) => word.length));
  const size = Math.max(5, Math.min(title.length > 34 ? 9 : title.length > 20 ? 11 : 14, Math.floor(134 / longest)));
  const cloth = parseInt((isPublic(book) ? book.btih || book.id.replace(/[^a-f0-9]/g, '') : book.sha256).slice(3, 8), 16) % 6 || 0;
  const shown = picture?.shown;
  const image = picture && (
    <img
      key={picture.src}
      src={picture.src}
      onLoad={picture.onLoad}
      onError={picture.onError}
      crossOrigin='anonymous'
      referrerPolicy='no-referrer'
      loading='lazy'
      decoding='async'
      alt=''
      draggable={false}
    />
  );
  if (kind === 'book')
    return (
      <span className={shown ? 'cover pictured' : `cover cloth-${cloth} type-${size}`} aria-hidden='true'>
        {image}
        {!shown && <Title book={book} title={title} />}
      </span>
    );
  return (
    <span className={`cover of-${kind} type-${size}${shown ? ' pictured' : ''}`} aria-hidden='true'>
      {/* The sleeve is the only part in the theme's cloth. */}
      <span className={kind === 'music' ? `face cloth-${cloth}` : 'face'}>
        {image}
        {!shown && <Title book={book} title={title} />}
      </span>
    </span>
  );
}
