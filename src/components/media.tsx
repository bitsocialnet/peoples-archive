// A saved recording, film or picture, on its own page. Only the web app plays them:
// on a Mac the reader's own programs open the files.
import { useEffect, useState } from 'react';
import { mediaTypes } from '../lib/formats.ts';
import type { PublicRow } from '../lib/library.ts';
import { bridge } from '../store.ts';
import { Icon } from './graphics.tsx';

// Browsers differ in what they can play.
const plays = (type: string) => type.startsWith('image/') || !!document.createElement(type.startsWith('video/') ? 'video' : 'audio').canPlayType(type);
export const playable = (copy: PublicRow) => copy.formats.find((f) => copy.files?.[f] && mediaTypes[f] && plays(mediaTypes[f]));

export function Media({ copy }: { copy: PublicRow }) {
  const format = playable(copy);
  const type = (format && mediaTypes[format]) ?? '';
  const isPicture = type.startsWith('image/');
  const [asked, setAsked] = useState(false);
  const [url, setUrl] = useState('');
  const [failed, setFailed] = useState(false);
  const { item } = copy;
  // A film can be large, so nothing is read before somebody wants to see it.
  const wanted = !!format && (isPicture || asked);
  useEffect(() => {
    if (!wanted || !bridge.browser) return undefined;
    let address = '';
    let ended = false;
    void bridge.browser.file(item, format).then((data) => {
      if (ended) return;
      if (data) setUrl((address = URL.createObjectURL(data)));
      else setFailed(true);
    });
    return () => {
      ended = true;
      if (address) URL.revokeObjectURL(address);
    };
  }, [item, format, wanted]);
  if (!format) return null;
  if (failed)
    return (
      <p className='error' role='alert'>
        This browser can’t show the file. Save it, and open it in another program.
      </p>
    );
  if (!wanted)
    return (
      <button type='button' className='primary' onClick={() => setAsked(true)}>
        <Icon name='play' />
        Play
      </button>
    );
  if (!url) return <p className='hint'>Opening…</p>;
  const props = { src: url, onError: () => setFailed(true) };
  if (isPicture) return <img className='media' alt={copy.title} {...props} />;
  return type.startsWith('video/') ? <video className='media' controls autoPlay playsInline {...props} /> : <audio className='media' controls autoPlay {...props} />;
}
