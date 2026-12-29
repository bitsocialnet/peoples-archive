// Appearance settings open beside the app, so every change shows at once.
import type { ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { noChoices } from '../lib/library.ts';
import { MAX_CUSTOM, coloursOf, customTheme, isDark, options, palette, swatches, themeOf, themes } from '../lib/look.ts';
import type { Colours, CustomTheme, LayoutName, Look, NavName, Theme } from '../lib/look.ts';
import { app, commit, restyle, useApp } from '../store.ts';
import { Act } from './act.tsx';
import { Dialog } from './dialogs.tsx';
import { Icon } from './graphics.tsx';
import { Background } from './people.tsx';
import { layoutNames } from './results.tsx';

type Part = 'part' | 'panel' | 'key';
const Box = ({ at: [x, y, width, height], part = 'part' }: { at: [number, number, number, number]; part?: Part }) => (
  <rect className={part} x={x} y={y} width={width} height={height} rx='1' />
);
type GridProps = { at: [number, number]; columns?: number; rows?: number; size: [number, number]; step: [number, number] };
const Grid = ({ at: [x, y], columns = 1, rows = 1, size, step: [dx, dy] }: GridProps) =>
  Array.from({ length: columns * rows }, (_, i) => <Box key={i} at={[x + (i % columns) * dx, y + Math.floor(i / columns) * dy, ...size]} />);
const Thumb = ({ children }: { children: ReactNode }) => (
  <svg className='thumb' viewBox='0 0 72 48' aria-hidden='true'>
    {children}
  </svg>
);
const layoutDrawings: Record<LayoutName, ReactNode> = {
  covers: (
    <>
      <Grid at={[5, 6]} columns={4} rows={2} size={[7, 11]} step={[10, 18]} />
      <Box at={[48, 0, 24, 48]} part='panel' />
      <Box at={[52, 6, 8, 12]} part='key' />
      <Grid at={[52, 23]} rows={4} size={[15, 2]} step={[0, 5]} />
    </>
  ),
  conversation: (
    <>
      <Box at={[0, 0, 22, 48]} part='panel' />
      <Grid at={[4, 6]} rows={4} size={[14, 6]} step={[0, 10]} />
      <Box at={[27, 6, 8, 12]} part='key' />
      <Grid at={[39, 8]} rows={3} size={[26, 2]} step={[0, 4]} />
      <Grid at={[27, 25]} rows={3} size={[38, 4]} step={[0, 7]} />
    </>
  ),
  list: (
    <>
      <Box at={[0, 0, 18, 48]} part='panel' />
      <Grid at={[4, 7]} rows={6} size={[10, 2]} step={[0, 6]} />
      <Grid at={[23, 6]} rows={3} size={[7, 10]} step={[0, 14]} />
      <Grid at={[34, 8]} rows={3} size={[22, 2]} step={[0, 14]} />
      <Grid at={[34, 12]} rows={3} size={[14, 2]} step={[0, 14]} />
    </>
  ),
  table: (
    <>
      <Box at={[5, 6, 62, 2]} part='key' />
      <Grid at={[5, 12]} rows={4} size={[62, 2]} step={[0, 5]} />
      <Box at={[0, 33, 72, 15]} part='panel' />
      <Box at={[5, 36, 6, 9]} part='key' />
      <Grid at={[15, 37]} columns={3} rows={2} size={[14, 2]} step={[18, 5]} />
    </>
  ),
  shelves: (
    <>
      <Box at={[0, 0, 72, 22]} part='panel' />
      <Box at={[6, 6, 30, 4]} part='key' />
      <Box at={[6, 13, 18, 2]} />
      <Box at={[54, 4, 10, 14]} part='key' />
      <Grid at={[6, 28]} columns={6} size={[7, 11]} step={[10.5, 0]} />
    </>
  ),
};
const navs: Record<NavName, [name: string, drawing: ReactNode]> = {
  rail: [
    'Sidebar',
    <>
      <Box at={[0, 0, 10, 48]} part='key' />
      <Grid at={[15, 6]} columns={5} rows={3} size={[7, 10]} step={[11, 14]} />
    </>,
  ],
  sidebar: [
    'Wide sidebar',
    <>
      <Box at={[0, 0, 22, 48]} part='key' />
      <Grid at={[27, 6]} columns={4} rows={3} size={[7, 10]} step={[11, 14]} />
    </>,
  ],
  top: [
    'Top bar',
    <>
      <Box at={[0, 0, 72, 9]} part='key' />
      <Grid at={[6, 15]} columns={6} rows={2} size={[7, 11]} step={[10.5, 16]} />
    </>,
  ],
};

type Setting = 'layout' | 'nav' | 'mode' | 'size' | 'covers' | 'theme';
function Pick<K extends Setting>({ name, value, drawing, children }: { name: K; value: Look[K]; drawing?: ReactNode; children: ReactNode }) {
  const chosen = useApp((s) => s.look[name]);
  const choose = () => {
    if (name === 'layout') {
      // Conversation starts with the latest messages, unless another order was chosen.
      const { sort, look } = app();
      if (value === 'conversation' && sort === 'grouped') commit({ sort: 'talk' });
      else if (look.layout === 'conversation' && sort === 'talk') commit({ sort: 'grouped' });
      commit({ choices: noChoices, opened: false });
    }
    restyle({ [name]: value });
  };
  return (
    <label className='pick'>
      <input type='radio' name={name} value={value} checked={chosen === value} onChange={choose} />
      {drawing}
      <span>{children}</span>
    </label>
  );
}
function Segments<K extends 'mode' | 'size' | 'covers'>({
  name,
  legend,
  entries,
  disabled,
}: {
  name: K;
  legend: string;
  entries: [Look[K], string][];
  disabled?: boolean;
}) {
  return (
    <fieldset className='segments' id={'set-' + name} disabled={disabled}>
      <legend>{legend}</legend>
      <div>
        {entries.map(([value, label]) => (
          <Pick key={value} name={name} value={value}>
            {label}
          </Pick>
        ))}
      </div>
    </fieldset>
  );
}

function ThemePick({ theme, dark }: { theme: Theme | CustomTheme; dark: boolean }) {
  const [band, ground, panel, ink, accent] = coloursOf(theme, dark);
  const swatch = (
    <svg className='swatch' viewBox='0 0 72 40' aria-hidden='true'>
      <rect width='72' height='40' fill={ground} />
      <rect width='20' height='40' fill={band} />
      <rect x='50' width='22' height='40' fill={panel} />
      <path d='M26 10h18M26 16h12' stroke={ink} strokeWidth='2.500' />
      <rect x='26' y='25' width='16' height='7' rx='1.500' fill={accent} />
    </svg>
  );
  return (
    <Pick name='theme' value={theme.id} drawing={swatch}>
      {theme.name}
    </Pick>
  );
}

function newTheme() {
  const { look, dark } = app();
  const id = 'custom-' + (1 + Math.max(0, ...look.custom.map((t) => Number(t.id.slice(7)))));
  const name = 'My theme' + (look.custom.length ? ' ' + (look.custom.length + 1) : '');
  const colours = coloursOf(themeOf(look), isDark(look, dark));
  flushSync(() => restyle({ custom: [...look.custom, { id, name, colours }], theme: id }));
  const field = document.getElementById('theme-name');
  if (field instanceof HTMLInputElement) field.select();
}
function deleteTheme() {
  const { look } = app();
  flushSync(() => restyle({ custom: look.custom.filter((t) => t.id !== look.theme), theme: themes[0].id }));
  document.querySelector<HTMLElement>('#themes :checked')?.focus();
}
function Editor({ theme }: { theme: CustomTheme }) {
  const change = (next: Partial<CustomTheme>) => {
    const { custom } = app().look;
    restyle({ custom: custom.map((t) => (t.id === theme.id ? { ...t, ...next } : t)) });
  };
  const paint = (i: number, colour: string) => change({ colours: theme.colours.map((c, at) => (at === i ? colour : c)) as unknown as Colours });
  return (
    <fieldset id='editor'>
      <legend>Your theme</legend>
      <label className='field'>
        Name
        <input
          id='theme-name'
          maxLength={40}
          spellCheck={false}
          autoComplete='off'
          defaultValue={theme.name}
          onChange={({ target }) => change({ name: target.value.trim() || 'My theme' })}
        />
      </label>
      {swatches.map((label, i) => (
        <label key={label} className='colour'>
          <input type='color' value={theme.colours[i]} onChange={({ target }) => paint(i, target.value)} />
          <span>{label}</span>
          <code>{theme.colours[i]}</code>
        </label>
      ))}
      {palette(theme.colours).adjusted && (
        <p id='adjusted' className='hint'>
          Some of these are hard to read together, so the app uses a slightly stronger version.
        </p>
      )}
      <button type='button' className='link' onClick={deleteTheme}>
        Delete this theme
      </button>
    </fieldset>
  );
}

function Preferences() {
  const look = useApp((s) => s.look);
  const system = useApp((s) => s.dark);
  const mac = useApp((s) => s.mac);
  const people = useApp((s) => s.library?.people);
  const own = customTheme(look);
  return (
    <>
      <header>
        <h2>Settings</h2>
        <Act className='icon' aria-label='Close settings' on='close-settings'>
          <Icon name='close' />
        </Act>
      </header>
      <fieldset className='layouts'>
        <legend>Browse layout</legend>
        {options.layout.map((id) => (
          <Pick key={id} name='layout' value={id} drawing={<Thumb>{layoutDrawings[id]}</Thumb>}>
            <b>{layoutNames[id][0]}</b>
            <small>{layoutNames[id][1]}</small>
          </Pick>
        ))}
      </fieldset>
      <Segments
        name='size'
        legend='Cover size'
        entries={[
          ['small', 'Small'],
          ['medium', 'Medium'],
          ['large', 'Large'],
        ]}
      />
      <Segments
        name='covers'
        legend='Pictures of covers'
        entries={[
          ['all', 'Show'],
          ['none', 'Hide'],
        ]}
      />
      <p className='hint'>
        {look.covers === 'all'
          ? 'Covers and file sizes come straight from archive.org, which sees your IP address and which files you look at.'
          : 'Every file gets a plain cover, and archive.org isn’t asked about what you look at.'}
      </p>
      <fieldset className='three'>
        <legend>Navigation</legend>
        {options.nav.map((id) => (
          <Pick key={id} name='nav' value={id} drawing={<Thumb>{navs[id][1]}</Thumb>}>
            {navs[id][0]}
          </Pick>
        ))}
      </fieldset>
      <fieldset className='three'>
        <legend>Theme</legend>
        <div id='themes'>
          {[...themes, ...look.custom].map((theme) => (
            <ThemePick key={theme.id} theme={theme} dark={isDark(look, system)} />
          ))}
          <button type='button' className='pick add' onClick={newTheme} disabled={look.custom.length >= MAX_CUSTOM}>
            <span className='swatch'>
              <Icon name='plus' />
            </span>
            <span>New theme</span>
          </button>
        </div>
      </fieldset>
      {own && <Editor key={own.id} theme={own} />}
      <Segments
        name='mode'
        legend='Light or dark'
        disabled={!!own}
        entries={[
          ['system', mac ? 'Match Mac' : 'Match system'],
          ['light', 'Light'],
          ['dark', 'Dark'],
        ]}
      />
      {own && (
        <p id='mode-note' className='hint'>
          Your own theme looks the same in light and dark.
        </p>
      )}
      {people && (
        <section className='more'>
          <h3>In the background</h3>
          <Background people={people} />
        </section>
      )}
      <section className='more'>
        <h3>Connections</h3>
        <p className='hint'>The servers that help the app find communities and other people.</p>
        <Act className='secondary' on='connections'>
          Change connections
        </Act>
        {mac && (
          <Act className='link' on='connect'>
            Use my own Bitsocial node
          </Act>
        )}
      </section>
      <section className='more'>
        <h3>Keep it alive</h3>
        <p className='hint'>{mac ? 'Put up a copy of the website, or share a source.' : 'Install the app, put up a copy, or share a source.'}</p>
        <Act className='secondary' on='keep' value=''>
          See how
        </Act>
      </section>
      <section className='more'>
        <h3>Forum sections and voting</h3>
        <p className='hint'>Where Forum sections come from, and voting on them. Most people never need this.</p>
        <Act className='secondary' on='topics'>
          Open Forum sections
        </Act>
      </section>
    </>
  );
}
export function Settings() {
  const open = useApp((s) => s.settings);
  const close = () => commit({ settings: false });
  return (
    <Dialog
      id='prefs'
      aria-label='Settings'
      open={open}
      onClose={close}
      // The dialog itself is only clicked outside its content.
      onClick={({ target, currentTarget }) => {
        if (target === currentTarget) close();
      }}
    >
      <div id='prefs-content'>{open && <Preferences />}</div>
    </Dialog>
  );
}
