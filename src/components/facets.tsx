// Filters for the list. Counts ignore the filter's own choice, so another value can be picked directly.
import type { Format } from '../../catalogue/format.ts';
import { languageName, number } from '../lib/format.ts';
import { formatNames } from '../lib/formats.ts';
import { matchedBooks, messagesOn, periodNames, savedCopy } from '../lib/library.ts';
import type { Book, Choices, Skip } from '../lib/library.ts';
import { toTop } from '../actions.ts';
import { commit, useApp } from '../store.ts';
import type { Shown } from '../store.ts';

type Facet = 'filter' | keyof Choices;
type Entry = { facet: Facet; value: string; label: string; count: number | '' };

function pick(facet: Facet, value: string) {
  toTop();
  const change = facet === 'filter' ? { filter: value } : { choices: { ...useApp.getState().choices, [facet]: facet === 'local' || facet === 'talk' ? !!value : value } };
  commit({ ...change, source: '' });
}
function Group({ label, entries }: { label: string; entries: Entry[] }) {
  const filter = useApp((s) => s.filter);
  const choices = useApp((s) => s.choices);
  if (!entries.length) return null;
  const isOn = ({ facet, value }: Entry) => {
    const now = facet === 'filter' ? filter : choices[facet];
    return typeof now === 'boolean' ? now : now === value;
  };
  return (
    <fieldset>
      <legend>{label}</legend>
      {entries.map((entry) => (
        <label key={entry.value + entry.facet}>
          <input
            type='checkbox'
            data-facet={entry.facet}
            value={entry.value}
            checked={isOn(entry)}
            onChange={({ target }) => pick(entry.facet, target.checked ? entry.value : '')}
          />
          <span>{entry.label}</span>
          <small>{entry.count === '' ? '' : number(entry.count)}</small>
        </label>
      ))}
    </fieldset>
  );
}

export function Facets({ shown }: { shown: Shown }) {
  const { library, messages, route, choices, found, searched } = shown;
  const count = (skip: Skip, test: (book: Book) => boolean) => matchedBooks(shown, skip).filter(test).length;
  const groups = searched ? found.groups : undefined;
  const authors = new Map<string, number>();
  for (const { author } of matchedBooks(shown, 'author')) authors.set(author, 1 + (authors.get(author) ?? 0));
  for (const [name, n] of groups?.author ?? []) authors.set(String(name), n + (authors.get(String(name)) ?? 0));
  if (choices.author && !authors.has(choices.author)) authors.set(choices.author, 0);
  const top = [...authors].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 12);
  const show: Entry[] = [
    { facet: 'local', value: '1', label: 'Saved', count: count('local', (b) => !!savedCopy(library, b.id)) },
    { facet: 'talk', value: '1', label: 'With messages', count: count('talk', (b) => messagesOn(messages, b).length > 0) },
  ];
  const listedBy = (key: string) => {
    const isSearched = route === 'browse' && library.lists.some((l) => l.key === key);
    if (isSearched) return groups?.list?.find(([list]) => list === key)?.[1] ?? '';
    return count('filter', (b) => b.sources.some((s) => s.key === key));
  };
  return (
    <>
      <Group label='Show' entries={show.filter(({ facet }) => (facet === 'local' ? route !== 'saved' : library.connected || library.talk.length > 0))} />
      <Group
        label='Collection'
        entries={library.indexes.filter((i) => i.available).map(({ key, name }) => ({ facet: 'filter', value: key, label: name, count: listedBy(key) }))}
      />
      <Group
        label='Format'
        entries={(groups?.format ?? []).map(([name, n]) => ({
          facet: 'format',
          value: String(name),
          label: formatNames[name as Format][name === 'text' ? 1 : 0],
          count: n,
        }))}
      />
      <Group
        label='Language'
        entries={(groups?.language ?? []).map(([code, n]) => ({ facet: 'language', value: String(code), label: languageName(String(code)), count: n }))}
      />
      <Group label='Published' entries={(groups?.period ?? []).map(([i, n]) => ({ facet: 'period', value: String(i), label: periodNames[Number(i)], count: n }))} />
      <Group label='Author' entries={top.map(([name, n]) => ({ facet: 'author', value: name, label: name, count: n }))} />
    </>
  );
}
