'use strict';
// Five ways to browse the same rows. Each returns markup for #results. The
// details of the selected edition are the same everywhere and styled per layout.
const layoutNames = {
  covers: ['Covers and details', 'Every cover, with the chosen book beside them'],
  conversation: ['Conversation', 'What people say about each book'],
  list: ['List with filters', 'Search results you can narrow down'],
  table: ['Table', 'One line per edition, sorted by any column'],
  shelves: ['Shelves', 'One large book, then a shelf per indexer'],
};
const listedBy = (b) => (b.item ? 'Built-in catalogue' : 'Listed by ' + plural(b.sources.length, 'indexer'));
const byline = (b) => (b.author ? esc(b.author) + ', ' : '') + b.year;
const languages = new Intl.DisplayNames('en', { type: 'language' });
const languageName = (code) => {
  try {
    return languages.of(code);
  } catch {
    return code;
  }
};
// The same four periods as the catalogue search.
const periodNames = ['Before 1800', '1800 to 1849', '1850 to 1899', 'From 1900'];
const periodOf = (year) => (year < 1800 ? 0 : year < 1850 ? 1 : year < 1900 ? 2 : 3);
const kindOf = (b) =>
  b.item
    ? [b.volume && 'Volume ' + b.volume.replace(/^v(?:ol)?\.?\s*/i, ''), b.language && languageName(b.language)]
        .filter(Boolean)
        .join(', ') || 'Scanned book'
    : `Plain text, ${bytes(b.bytes)}, Gutenberg #${b.pg}`;
// A person stands for an indexer that lists the book. The built-in list is not one.
const people = (n) =>
  `<span class="people">${mark().repeat(Math.min(n, 5))}${n > 5 ? `<small>+${n - 5}</small>` : ''}</span>`;
const kept = (b) => (saved(b.id) ? `<span class="kept">${icon('check')}Saved</span>` : '');
const listers = (b) => (b.item ? '' : people(b.sources.length));
const about = (b) => [b.title, b.author, b.year, listedBy(b), saved(b.id) && 'Saved'].filter(Boolean).join(', ');
const messagesOn = (b) => messages.get(b.pg) ?? [];
const writer = (m) => (m.alias ? esc(m.alias) : 'Reader');
const day = (seconds) =>
  new Date(seconds * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
// Signed text stays text. Only an exact edition link turns into a control of our own.
const said = (text, pg) =>
  esc(text).replace(/https:\/\/www\.gutenberg\.org\/ebooks\/([1-9]\d{0,8})(?!\S*[/?#\d])/g, (_, id) =>
    +id !== pg && state.rows.some((b) => b.pg === +id)
      ? `<button class="link" data-action="edition" data-value="${id}">Gutenberg #${id}</button>`
      : 'Gutenberg #' + id,
  );
const summary = (m) => esc(m.text || m.title).replace(/https:\/\/www\.gutenberg\.org\/ebooks\//g, 'Gutenberg #');
const pressed = (id) => `data-value="${id}" aria-pressed="false"`;

const tile = (b) =>
  `<button class="tile book" data-action="select" ${pressed(b.id)} aria-label="${esc(about(b))}">${cover(b)}<strong>${esc(b.title)}</strong><span>${esc(b.author)}</span><small>${b.year}${listers(b)}${kept(b)}</small></button>`;

const layouts = {
  covers: (rows) => `<div class="tiles">${rows.map(tile).join('')}</div>`,

  conversation: (rows) =>
    rows
      .map((b) => {
        const last = messagesOn(b).at(-1);
        return `<button class="topic book" data-action="select" ${pressed(b.id)}>${cover(b)}<span><strong>${esc(b.title)}</strong><span>${byline(b)}</span><small>${last ? `${writer(last)}: ${summary(last)}` : b.item ? esc(kindOf(b)) : state.connected ? 'No messages yet' : listedBy(b)}</small></span>${kept(b)}</button>`;
      })
      .join(''),

  list: (rows) =>
    rows
      .map((b) => {
        const last = messagesOn(b).at(-1);
        const local = saved(b.id);
        const [action, verb] = !local
          ? ['get', 'Download']
          : local.files && !local.files.text
            ? ['open-pdf', 'Open PDF']
            : ['read', 'Read'];
        return `<article class="result"><span class="jacket">${cover(b)}</span><div><small>${esc(kindOf(b))}</small>
          <button class="book" data-action="open" ${pressed(b.id)}>${esc(b.title)}</button><p>${byline(b)}</p>
          ${last ? `<p class="quote">${icon('talk')}<span>${writer(last)}: ${summary(last)}</span></p>` : ''}</div>
          <div class="holders">${b.item ? '' : `${people(b.sources.length)}<small>${listedBy(b)}</small>`}</div>
          <button class="secondary" data-action="${action}" data-value="${b.id}" aria-label="${verb} ${esc(b.title)}, ${b.year}">${verb}</button></article>`;
      })
      .join(''),

  table(rows) {
    const order = $('sort').value;
    const columns = [
      ['title', 'Title'],
      ['author', 'Author'],
      [order === 'old' ? 'new' : 'old', 'Year', ['old', 'new'].includes(order)],
      ['size', 'Size'],
      ['', 'Listed by'],
      ['talk', 'Messages'],
      ['', 'On this Mac'],
    ];
    const head = ([key, label, on = order === key]) =>
      `<th scope="col"${on ? ` aria-sort="${['new', 'talk'].includes(order) ? 'descending' : 'ascending'}"` : ''}>${key ? `<button data-action="sort" data-value="${key}">${label}</button>` : label}</th>`;
    return `<table><thead><tr>${columns.map(head).join('')}</tr></thead><tbody>${rows
      .map(
        (b) =>
          `<tr data-row="${b.id}"><td><button class="book" data-action="select" ${pressed(b.id)}>${esc(b.title)}</button></td><td>${esc(b.author)}</td><td>${b.year}</td><td>${b.bytes ? bytes(b.bytes) : '–'}</td><td>${listers(b)}<span class="names">${esc(b.sources.map((s) => s.name).join(', '))}</span></td><td>${messagesOn(b).length || '–'}</td><td>${kept(b) || '–'}</td></tr>`,
      )
      .join('')}</tbody></table>`;
  },

  shelves(rows) {
    const shelf = (name, note, list) =>
      list.length
        ? `<section class="shelf"><h2>${name}</h2><p>${note}</p><div>${list.map(tile).join('')}</div></section>`
        : '';
    if (route === 'saved' || filter || $('query').value) return layouts.covers(rows);
    return [
      shelf(
        'On this Mac',
        'Ready to read offline.',
        rows.filter((b) => saved(b.id)),
      ),
      shelf(
        'People are talking about',
        'Editions with messages on Bitsocial.',
        rows.filter((b) => messagesOn(b).length),
      ),
      ...state.indexes.map((i) =>
        shelf(
          esc(i.name),
          i.key === BUILT_IN ? 'Most used first.' : `${labels[i.status]}, ${plural(i.available, 'edition')}.`,
          rows.filter((b) => b.sources.some((s) => s.key === i.key)),
        ),
      ),
    ].join('');
  },
};

function conversation(b) {
  const list = messagesOn(b);
  const under = (m) => m.cid !== m.thread && list.some((other) => other.cid === m.thread);
  const thread = list.map(
    (m) =>
      `<li${under(m) ? ' class="reply"' : ''}>${mark()}<div><p class="by"><b>${writer(m)}</b><code title="Signed by ${esc(m.author)}">…${esc(m.author.slice(-6))}</code><time>${day(m.timestamp)}</time></p>${m.cid === m.thread ? (m.title ? `<h4>${esc(m.title)}</h4>` : '') : under(m) ? '' : `<p class="to">In reply to “${esc(m.title || 'a post')}”</p>`}${m.text ? `<p>${said(m.text, b.pg)}</p>` : ''}</div></li>`,
  );
  const empty = !state.connected
    ? 'Connect to Bitsocial to see what people say about this edition.'
    : `Nobody has written about this edition yet. Posts in ${esc(state.title || 'this community')} appear here when they link to Gutenberg #${b.pg}.`;
  return `<section class="talk"><h3>What readers say${list.length ? ` <small>${list.length}</small>` : ''}</h3>${list.length ? `<ul>${thread.join('')}</ul>` : `<p class="hint">${empty}</p>`}</section>`;
}

// Filters for the list. Counts ignore the filter's own choice, so another value can be picked directly.
function drawFacets() {
  const count = (key, test) => matched(key).filter(test).length;
  const group = (label, entries) =>
    entries.length
      ? `<fieldset><legend>${label}</legend>${entries
          .map(
            ([key, value, text, on, n]) =>
              `<label><input type="checkbox" data-facet="${key}" value="${esc(value)}"${on ? ' checked' : ''}><span>${esc(text)}</span><small>${n.toLocaleString('en-US')}</small></label>`,
          )
          .join('')}</fieldset>`
      : '';
  const authors = new Map();
  for (const b of matched('author')) authors.set(b.author, 1 + (authors.get(b.author) ?? 0));
  const groups = wantsCatalogue() ? found.groups : null;
  for (const [name, n] of groups?.author ?? []) authors.set(name, n + (authors.get(name) ?? 0));
  if (facets.author && !authors.has(facets.author)) authors.set(facets.author, 0);
  const top = [...authors].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 12);
  const local = [
    ['local', '1', 'Saved', facets.local, count('local', (b) => saved(b.id))],
    ['talk', '1', 'With messages', facets.talk, count('talk', (b) => messagesOn(b).length)],
  ];
  paint(
    $('facets'),
    group('Show', route === 'saved' ? local.slice(1) : local) +
      group(
        'Indexer',
        state.indexes
          .filter((i) => i.available)
          .map((i) => [
            'filter',
            i.key,
            i.name,
            filter === i.key,
            i.key === BUILT_IN && wantsCatalogue()
              ? found.total
              : // With another indexer chosen, the catalogue has not been searched.
                i.key === BUILT_IN && route === 'browse' && filter
                ? ''
                : count('filter', (b) => b.sources.some((s) => s.key === i.key)),
          ]),
      ) +
      group(
        'Language',
        (groups?.language ?? []).map(([code, n]) => ['language', code, languageName(code), facets.language === code, n]),
      ) +
      group(
        'Published',
        (groups?.period ?? []).map(([i, n]) => ['period', i, periodNames[i], facets.period === String(i), n]),
      ) +
      group(
        'Author',
        top.map(([name, n]) => ['author', name, name, facets.author === name, n]),
      ),
  );
}
