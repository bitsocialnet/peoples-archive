'use strict';
const $ = (id) => document.getElementById(id);
const api = window.archive;
const bytes = (n) =>
  n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(1) + ' KB' : (n / 1048576).toFixed(1) + ' MB';
const short = (hash) => hash.slice(0, 9) + '…' + hash.slice(-6);
const plural = (n, s) => n.toLocaleString('en-US') + ' ' + s + (n === 1 ? '' : 's');
const brief = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });
const clean = (s) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
const disabled = (b) => (b ? ' disabled' : '');
const steps = {
  directory: 'Starting the Bitsocial community',
  publish: 'Publishing the original catalogue',
  acquire: 'Preserving a copy over BitTorrent',
  index: 'Publishing independent catalogues',
  retire: 'Taking the original offline',
  reader: 'Connecting a fresh reader',
};
const labels = {
  verified: 'Available',
  unavailable: 'Unavailable',
  checking: 'Checking',
  cached: 'Saved index',
  invalid: 'Invalid catalogue',
  conflict: 'Conflicting revisions',
  included: 'Included with the app',
};
// The catalogue inside the app. It has no publisher key, so it gets a fixed one.
const BUILT_IN = 'archive.org';
const builtIn = (c) => ({
  key: BUILT_IN,
  name: 'Internet Archive',
  status: 'included',
  available: c.ready,
  count: c.count,
});
const formats = { pdf: 'Scanned pages (PDF)', text: 'Plain text' };
const ROW_LIMIT = 1200;
let state,
  route = 'browse',
  filter = '',
  selection = '',
  sourceKey = '',
  visible = [],
  opened = false,
  facets = {},
  messages = new Map(),
  reading = null;
// Rows of the built-in catalogue for the search in `key`, and how many match.
let found = { key: '', rows: [], total: 0 },
  asking = '',
  format = localStorage.getItem('format') === 'text' ? 'text' : 'pdf';
const saved = (id) => state.saved.find((r) => r.id === id);
const busy = () => state.job && ['starting', 'connecting', 'seeding', 'stopping'].includes(state.job.phase);
const clearFacets = () => {
  facets = { author: '', local: false, talk: false, language: '', period: '' };
  opened = false;
};
clearFacets();
const indexFor = (key) => state.indexes.find((x) => x.key === key);
function receive(next) {
  state = next;
  if (state.catalogue) state.indexes.push(builtIn(state.catalogue));
  for (const row of [...state.rows, ...state.saved]) if (row.item) complete(row);
}
// Catalogue rows arrive without the parts that every row in the interface has.
function complete(row) {
  row.sources = [{ key: BUILT_IN, name: 'Internet Archive' }];
  if (row.files) row.bytes = Object.values(row.files).reduce((n, f) => n + f.bytes, 0);
  return row;
}
const wantsCatalogue = () =>
  !!state.catalogue &&
  !state.catalogue.failed &&
  route === 'browse' &&
  (!filter || filter === BUILT_IN) &&
  !facets.talk &&
  !facets.local;
const question = () => ({
  text: $('query').value.trim(),
  language: facets.language,
  period: facets.period === '' ? '' : +facets.period,
  author: facets.author,
  order: { title: 'title', author: 'author', new: 'new', old: 'old' }[$('sort').value] ?? 'used',
});
// Books load most used first. A full first page in that order only needs a new
// total at the end. Other lists are asked for again as more books arrive.
const questionKey = () => {
  const asked = question();
  const { ready, complete } = state.catalogue;
  const full = found.rows.length >= 60 && asked.order === 'used';
  return JSON.stringify([asked, found.rows.length > 60 ? found.stamp : full ? complete : ready]);
};
async function ask() {
  const key = questionKey();
  if (asking === key) return;
  asking = key;
  const asked = question();
  const { ready, complete: whole } = state.catalogue;
  const result = await api.search(asked);
  if (asking !== key) return;
  asking = '';
  const { rows, total } = result || { rows: [], total: 0 };
  found = { ...found, rows: rows.map(complete), total, failed: !result };
  found.stamp = rows.length >= 60 && asked.order === 'used' ? whole : ready;
  found.key = JSON.stringify([asked, found.stamp]);
  render();
}
// The filters' counts can take longer than the books, so they follow separately.
async function count() {
  const { key } = found;
  if (found.counted === key) return;
  found.counted = key;
  const groups = await api.facets(question());
  if (found.key !== key || !groups) return;
  found.groups = groups;
  render();
}
async function more() {
  const { key, rows, total } = found;
  if (asking || !wantsCatalogue() || rows.length >= Math.min(total, ROW_LIMIT)) return;
  asking = key;
  const result = await api.search({ ...question(), offset: rows.length });
  if (asking !== key) return;
  asking = '';
  if (!result?.rows.length) return;
  found.rows = [...rows, ...result.rows.map(complete)];
  found.total = result.total;
  render();
}

document.querySelectorAll('[data-icon]').forEach((n) => (n.innerHTML = icon(n.dataset.icon)));
document.querySelectorAll('[data-mark]').forEach((n) => (n.innerHTML = mark('logo')));
// Redraw only what changed, and keep keyboard focus on the same control.
function paint(node, html) {
  if (node.painted === html) return;
  const { action, value } = node.contains(document.activeElement) ? document.activeElement.dataset : {};
  node.innerHTML = html;
  node.painted = html;
  if (action)
    [...node.querySelectorAll(`[data-action="${action}"]`)]
      .find((n) => n.dataset.value === value)
      ?.focus({ preventScroll: true });
}
function dot(status) {
  return `<span class="dot ${status}" aria-hidden="true"></span>`;
}
function nav() {
  const offline = state.indexes.filter((i) => !i.available && !['checking', 'included'].includes(i.status)).length;
  paint(
    $('nav'),
    [
      ['browse', 'books', 'Browse', brief.format(state.rows.length + (state.catalogue?.ready ?? 0))],
      ['saved', 'mac', 'On this Mac', state.saved.length],
      ['indexes', 'nodes', 'Indexers', state.indexes.length],
    ]
      .map(
        ([key, image, label, count]) =>
          `<button data-action="route" data-value="${key}" aria-current="${route === key && !filter ? 'page' : 'false'}">${icon(image)}<span>${label}</span><small>${count}</small>${key === 'indexes' && offline ? `<em title="${plural(offline, 'catalogue')} unavailable"></em>` : ''}</button>`,
      )
      .join(''),
  );
  paint(
    $('publishers'),
    state.indexes
      .map(
        (i) =>
          `<button data-action="filter" data-value="${i.key}" class="publisher" aria-current="${filter === i.key ? 'page' : 'false'}" title="${esc(i.name)} · ${labels[i.status]} · ${i.key}">${dot(i.status)}<span>${esc(i.name)}</span><small>${i.available ? brief.format(i.available) : '–'}</small></button>`,
      )
      .join('') || '<p>No active catalogues</p>',
  );
  const job = state.job;
  const working = !busy()
    ? ''
    : job.phase === 'stopping'
      ? 'Stopping…'
      : job.action === 'seed'
        ? 'Sharing'
        : 'Downloading';
  paint(
    $('activity'),
    working &&
      `<button data-action="active" title="Show this transfer">${icon(job.action === 'seed' ? 'upload' : 'download')}<span>${working}</span></button>`,
  );
  const network = steps[state.trial]
    ? 'Starting private trial'
    : {
        syncing: 'Checking indexers',
        online: 'Bitsocial connected',
        cached: 'Offline catalogues',
        offline: 'Connect to Bitsocial',
      }[state.status];
  paint($('network'), `${icon('signal')}${dot(state.status)}<span>${network}</span>`);
  $('network').title = network + '. Connection settings';
  $('network').disabled = !!steps[state.trial];
  $('refresh').disabled = state.status === 'syncing' || !!busy() || !!steps[state.trial];
  $('refresh').classList.toggle('loading', state.status === 'syncing');
}

// Every row that fits the search and the filters, except the one filter named here.
function matched(skip) {
  const terms = clean($('query').value).split(' ');
  const indexes = route === 'indexes';
  const own = facets.local ? state.saved.filter((b) => b.item) : [];
  const rows = indexes ? state.indexes : route === 'saved' ? state.saved : [...state.rows, ...own];
  const results = rows.filter((b) => {
    if (filter && skip !== 'filter' && !b.sources.some((s) => s.key === filter)) return false;
    if (facets.author && skip !== 'author' && b.author !== facets.author) return false;
    if (facets.local && skip !== 'local' && !saved(b.id)) return false;
    if (facets.language && skip !== 'language' && b.language !== facets.language) return false;
    if (facets.period !== '' && skip !== 'period' && periodOf(b.year) !== +facets.period) return false;
    if (facets.talk && skip !== 'talk' && !messages.has(b.pg)) return false;
    const search = clean(
      indexes
        ? [b.name, b.key, b.cid, labels[b.status]].join(' ')
        : [
            b.title,
            b.author,
            b.year,
            ...(b.item ? [b.item, b.volume] : [b.pg, 'gutenberg pg txt', b.sha256]),
            ...b.sources.map((s) => s.name),
          ].join(' '),
    );
    return terms.every((t) => search.includes(t));
  });
  if (indexes) return results;
  const sizes = new Map();
  for (const book of results) sizes.set(book.title, 1 + (sizes.get(book.title) || 0));
  const order = $('sort').value;
  return results.sort((a, b) => {
    if (order === 'new') return b.year - a.year;
    if (order === 'old') return a.year - b.year;
    if (order === 'size') return a.bytes - b.bytes;
    if (order === 'author') return a.author.localeCompare(b.author) || a.year - b.year;
    if (order === 'talk') {
      const [last, other] = [a, b].map((x) => messages.get(x.pg)?.at(-1).timestamp ?? 0);
      if (last !== other) return other - last;
    }
    if (order === 'grouped' && sizes.get(a.title) !== sizes.get(b.title))
      return sizes.get(b.title) - sizes.get(a.title);
    return a.title.localeCompare(b.title) || b.year - a.year;
  });
}

function publisher(i) {
  return `<button class="entry${i.available ? '' : ' away'}" data-action="select" ${pressed(i.key)}>${mark()}
    <span><strong>${esc(i.name)}</strong><small>${dot(i.status)}${labels[i.status]}</small><code>${i.key === BUILT_IN ? i.key : short(i.key)}</code></span>
    <span class="tag">${plural(i.available, i.key === BUILT_IN ? 'book' : 'edition')}</span></button>`;
}
function blank(heading, description, action = '', label = '', symbol = 'book') {
  return `<div class="blank">${icon(symbol)}<h3>${heading}</h3><p>${description}</p>${action ? `<button class="secondary" data-action="${action}">${label}</button>` : ''}</div>`;
}

function render() {
  if (filter && !indexFor(filter)) filter = '';
  messages = new Map();
  for (const m of state.talk) for (const pg of m.about) messages.set(pg, [...(messages.get(pg) ?? []), m]);
  nav();
  const notices = [];
  if (state.problem === 'trial')
    notices.push('The private trial stopped. Check local prerequisites or retry.');
  if (state.trial === 'idle' && state.status === 'cached' && route !== 'saved')
    notices.push('Showing saved catalogues. Start a new trial to discover current sources.');
  if (state.status === 'online' && state.indexes.some((i) => i.status === 'cached'))
    notices.push('A catalogue is temporarily unavailable. Showing its last verified copy.');
  if (state.problem === 'connection')
    notices.push('Couldn’t reach the local Bitsocial node. Check connection settings.');
  if (state.problem === 'cache') notices.push('This catalogue could not be saved for offline use.');
  if (state.damaged) notices.push('A saved copy failed verification. Download it again to replace it.');
  if (state.rejected) notices.push('Skipped ' + plural(state.rejected, 'invalid announcement') + '.');
  if (state.limited) notices.push('Showing a limited selection from this directory.');
  $('notice').hidden = !notices.length;
  $('notice').textContent = notices.join(' ');
  const indexes = route === 'indexes';
  const library = wantsCatalogue();
  if (library && found.key !== questionKey()) {
    ask();
    // The answer takes a few milliseconds. Keep the last one on screen until then.
    if (found.key) return;
  }
  $('heading').textContent = indexes
    ? 'Indexers'
    : route === 'saved'
      ? 'On this Mac'
      : filter
        ? indexFor(filter).name
        : state.catalogue
          ? 'All books'
          : 'All editions';
  $('query').placeholder = indexes
    ? 'Search indexers'
    : state.catalogue
      ? 'Search title, author or year'
      : 'Search title, author, year or book ID';
  $('query').setAttribute('aria-label', indexes ? 'Search indexers' : 'Search books');
  $('sort').parentElement.hidden = indexes;
  for (const option of $('sort').options) {
    if (option.value === 'grouped') option.textContent = library ? 'Most used' : 'By work';
    if (['talk', 'size'].includes(option.value)) option.hidden = library && !state.rows.length;
  }
  visible = matched();
  const { text, language, period, author } = question();
  const everything = !text && !language && period === '' && !author;
  const matches = visible.length + (!library ? 0 : everything ? state.catalogue.ready : found.total);
  if (library) visible.push(...found.rows);
  $('count').textContent = plural(matches, indexes ? 'indexer' : state.catalogue ? 'book' : 'edition');
  const id = (b) => (indexes ? b.key : b.id);
  const current = visible.find((b) => id(b) === selection) ?? visible[0];
  selection = current ? id(current) : '';
  const view = $('view').dataset;
  view.view = steps[state.trial] || !current ? 'blank' : indexes ? 'indexes' : opened ? 'record' : look.layout;
  view.filters = String(
    !indexes && look.layout === 'list' && !opened && (library || state.rows.length + state.saved.length > 0),
  );
  if (steps[state.trial]) {
    paint(
      $('results'),
      `<div class="blank welcome">${mark('logo')}<h2>${steps[state.trial]}</h2><p>Temporary peers run only on this Mac.</p>
        <ol>${Object.entries(steps)
          .map(
            ([step, label], i) =>
              `<li class="${step === state.trial ? 'now' : i < Object.keys(steps).indexOf(state.trial) ? 'done' : ''}">${icon('check')}${label}</li>`,
          )
          .join('')}</ol></div>`,
    );
    paint($('detail'), '');
  } else if (current) {
    paint($('results'), indexes ? visible.map(publisher).join('') : layouts[look.layout](visible) + ending(library));
    markSelection();
    if (view.filters === 'true') {
      drawFacets();
      if (library) count();
    }
    if (indexes) indexDetail(current);
    else bookDetail(current);
  } else {
    let empty;
    if (library && !state.catalogue.ready)
      empty = blank('Opening the library', 'The first books appear in a moment.');
    else if (library && found.failed)
      empty = blank('Search stopped', 'Quit the app and open it again.');
    else if ($('query').value || Object.values(facets).some((v) => v !== '' && v !== false))
      empty = blank(
        'No matches',
        library && !state.catalogue.complete
          ? 'The catalogue is still loading. More books become searchable every second.'
          : state.catalogue
            ? 'Try fewer words, or only a title or an author.'
            : 'Try fewer words, a year or a Gutenberg number.',
        'clear',
        'Clear search and filters',
        'search',
      );
    else if (route === 'saved')
      empty = blank(
        'Your books live here',
        'Download an edition to read it offline.',
        'browse',
        'Browse editions',
        'mac',
      );
    else if (state.status === 'syncing')
      empty = blank(
        'Finding catalogues',
        'Checking signed announcements through Bitsocial.',
        '',
        '',
        'nodes',
      );
    else if (!state.connected && state.trial === 'idle')
      empty = `<div class="blank welcome">${mark('logo')}<h2>A library kept by its readers</h2>
        <p>Start three indexers on this Mac. The original goes offline before you search. Find a surviving copy and download it with BitTorrent.</p>
        <button class="primary" data-action="trial">Start private trial ${icon('right')}</button>
        <button class="link" data-action="connect">Use my own Bitsocial node</button></div>`;
    else if (!state.connected)
      empty = blank(
        'Find a library',
        'Connect your local Bitsocial node to a directory of independent indexers.',
        'connect',
        'Connect to Bitsocial',
        'nodes',
      );
    else
      empty = blank(
        'No catalogues available',
        'Try another directory or refresh in a moment.',
        'refresh',
        'Refresh catalogues',
        'nodes',
      );
    paint($('results'), empty);
    paint($('detail'), '');
    if (view.filters === 'true') drawFacets();
  }
  const signed = state.indexes.filter((x) => x.key !== BUILT_IN);
  const available = signed.filter((x) => x.available).length;
  const loading = state.catalogue && !state.catalogue.complete && !state.catalogue.failed;
  paint(
    $('footer'),
    loading
      ? `${icon('refresh')} Loading the catalogue: ${plural(state.catalogue.ready, 'book')} of ${state.catalogue.count.toLocaleString('en-US')}`
      : route === 'saved'
      ? `${icon('mac')}${bytes(state.saved.reduce((n, b) => n + b.bytes, 0))} on this Mac`
      : state.status === 'syncing'
        ? `${icon('refresh')} Checking signed catalogues…`
        : available
          ? `${icon('verified')}${available} of ${signed.length} catalogues ${state.status === 'cached' ? 'cached' : 'verified'}<button class="link" data-action="route" data-value="indexes">View indexers ${icon('right')}</button>`
          : state.catalogue
            ? `${icon('books')}${plural(state.catalogue.count, 'book')}. Your searches stay on this Mac.`
            : `${icon('nodes')}Local search · Bitsocial discovery`,
  );
}
function ending(library) {
  if (!library || found.total <= found.rows.length) return '';
  const shown = found.rows.length.toLocaleString('en-US');
  return found.rows.length >= ROW_LIMIT
    ? `<p class="ending">These are the first ${shown} of ${plural(found.total, 'book')}. Search or filter to see others.</p>`
    : '<p class="ending">Loading more…</p>';
}
function markSelection() {
  for (const n of $('results').querySelectorAll('[aria-pressed]'))
    n.setAttribute('aria-pressed', String(n.dataset.value === selection));
}

function fact(label, value) {
  return `<dt>${label}</dt><dd>${esc(value)}</dd>`;
}
function indexDetail(i) {
  if (i.key === BUILT_IN) {
    const { rights, created } = state.catalogue;
    paint(
      $('detail'),
      `<div class="index-detail">${mark()}<h2>${i.name}</h2><p class="statusline">${dot('verified')}${labels.included}</p>
      <p>A list of scanned books from archive.org. The app comes with it, so you can search before connecting to anyone. It is a list only: the books come from other readers or from archive.org.</p>
      <button class="primary" data-action="filter" data-value="${i.key}"${disabled(!i.available)}>Browse ${plural(i.available, 'book')}${icon('right')}</button>
      <dl>${fact('Copyright', rights.basis)}${fact('Country', 'United States rules, books up to ' + rights.publishedUpTo + '. Other countries can differ.')}${fact('Made on', created)}</dl></div>`,
    );
    return;
  }
  const explanation = {
    verified:
      'The signed announcement matches the catalogue retrieved from IPFS. Check the publisher key before trusting an indexer.',
    unavailable:
      'The signed announcement remains on Bitsocial. The snapshot could not be retrieved from IPFS.',
    cached: 'The last saved catalogue passed local verification. Its peers may have gone offline.',
    checking: 'The announcement is signed. Checking the catalogue on IPFS.',
    invalid: 'The snapshot did not pass the catalogue checks. No books were imported.',
    conflict: 'This key announced competing catalogues at the same revision. Neither was imported.',
  };
  paint(
    $('detail'),
    `<div class="index-detail${i.available ? '' : ' away'}">${mark()}
    <h2>${esc(i.name)}</h2><p class="statusline">${dot(i.status)}${labels[i.status]}</p>
    <p>${explanation[i.status]}</p>
    ${i.available ? `<button class="primary" data-action="filter" data-value="${i.key}">Browse ${plural(i.available, 'edition')}${icon('right')}</button>` : ''}
    <dl>${fact('Publisher key', i.key)}${fact('Bitsocial post', i.post)}${fact('IPFS catalogue', i.cid)}
    ${fact('Revision', i.revision + ' · ' + plural(i.count, 'listed edition'))}${fact('Catalogue SHA-256', i.sha256)}</dl></div>`,
  );
}
function heading(b) {
  return `${opened ? `<button class="link back" data-action="shut">${icon('back')}Back to results</button>` : ''}
    <div class="binding">${cover(b)}</div>
    <header><h2 class="${b.title.length < 15 ? 'brief' : b.title.length > 34 ? 'long' : ''}">${esc(b.title)}</h2><p>${byline(b)}</p></header>`;
}
const failures = {
  timeout: 'Nobody is sharing this book right now, and archive.org didn’t answer. Try again later.',
  network: 'Couldn’t reach other readers or archive.org. Check your internet connection.',
  gone: 'archive.org no longer offers this file, and no reader is sharing it right now.',
  changed: 'archive.org has changed this file since the catalogue was made. Nothing was saved.',
  format: 'This book doesn’t come in this format. Try the other one.',
  size: 'This file is too large for the app.',
  disk: 'The book couldn’t be written to this Mac. Check that there is enough free space.',
  integrity: 'The file failed verification. Nothing was saved.',
  worker: 'The transfer stopped unexpectedly. Try again.',
};
function publicDetail(b) {
  const local = saved(b.id);
  const files = local?.files ?? {};
  const job = state.job?.id === b.id ? state.job : null;
  const missing = Object.keys(formats).filter((kind) => !files[kind]);
  let transfer = '';
  if (job && busy()) {
    const { phase, done = 0, total, readers = 0, uploaded = 0 } = job;
    const from = readers ? ' from ' + plural(readers, 'reader') + ' and archive.org' : '';
    const working =
      phase === 'stopping'
        ? 'Stopping…'
        : phase === 'seeding'
          ? `Sharing with ${plural(readers, 'reader')} · ${bytes(uploaded)} sent`
          : phase === 'receiving'
            ? `${bytes(Math.min(done, total))} of ${bytes(total)}${from}`
            : job.action === 'seed'
              ? 'Checking your copy…'
              : 'Finding the book…';
    transfer = `<div class="working"><span>${dot('verified')}${working}</span><button class="quiet" data-action="stop" ${disabled(phase === 'stopping')}>${icon('stop')} Stop</button></div>
      ${job.action === 'download' ? `<progress aria-label="Download"${phase === 'receiving' ? ` max="${total}" value="${Math.min(done, total)}"` : ''}></progress>` : ''}`;
  } else if (missing.length) {
    const kind = missing.includes(format) ? format : missing[0];
    const choice = local
      ? ''
      : `<fieldset class="formats"><legend>Format</legend>${Object.entries(formats)
          .map(
            ([key, label]) =>
              `<label><input type="radio" name="format" value="${key}"${key === kind ? ' checked' : ''}><span>${label}</span></label>`,
          )
          .join('')}</fieldset>`;
    transfer = `${choice}<button class="${local ? 'secondary' : 'primary'}" data-action="fetch" data-value="${kind}"${disabled(!!busy() || state.status === 'syncing')}>${icon('download')}${local ? 'Also get the ' + (kind === 'pdf' ? 'scanned pages (PDF)' : 'plain text') : 'Download'}</button>
      ${local ? '' : '<p class="hint">Comes from other readers and archive.org. They can see your IP address, and readers can get pieces from you while it downloads.</p>'}`;
  }
  let note = '';
  if (job?.phase === 'failed') note = `<p class="error" role="alert">${failures[job.reason]}</p>`;
  else if (job?.phase === 'cancelled') note = '<p class="hint">Transfer cancelled.</p>';
  else if (job?.phase === 'complete' && job.action === 'seed')
    note = `<p class="hint">Sharing stopped · ${bytes(job.uploaded)} sent</p>`;
  const open = `${files.text ? `<button class="${files.pdf ? 'secondary' : 'primary'}" data-action="read">${icon('book')}Read text</button>` : ''}`;
  const pdf = files.pdf ? `<button class="primary" data-action="open-pdf">${icon('book')}Open PDF</button>` : '';
  const tools =
    local && !(job && busy())
      ? `<div class="tools"><button class="quiet" data-action="reveal">${icon('folder')}Show in Finder</button><button class="quiet" data-action="seed"${disabled(!!busy())}>${icon('upload')}Share book</button></div>`
      : '';
  const facts = [
    ['Language', b.language && languageName(b.language)],
    ['Volume', b.volume],
    ['Saved', local && `${bytes(local.bytes)}, ${Object.keys(files).map((kind) => (kind === 'pdf' ? 'PDF' : 'text')).join(' and ')}`],
  ];
  paint(
    $('detail'),
    `<div class="record">${heading(b)}
    <aside><dl class="facts">${facts
      .filter(([, value]) => value)
      .map(([label, value]) => `<div><dt>${label}</dt><dd>${esc(value)}</dd></div>`)
      .join('')}</dl></aside>
    <section class="get">${local ? `<div class="receipt">${icon('verified')}<span>Verified on this Mac<small>Matches the torrent in the catalogue</small></span></div>` : ''}
    ${pdf}${open}${transfer}${note}${tools}
    <button class="link" data-action="proof">File details ${icon('right')}</button></section></div>`,
  );
}
function bookDetail(b) {
  if (b.item) {
    publicDetail(b);
    return;
  }
  const local = saved(b.id);
  const preferred = filter || sourceKey;
  const source = (local ?? b).sources.find((s) => s.key === preferred) ?? (local ?? b).sources[0];
  sourceKey = source.key;
  const job = state.job?.id === b.id ? state.job : null;
  const active = job && busy();
  const disable = !!busy() || state.status === 'syncing';
  const choices = b.sources
    .map(
      (s) =>
        `<option value="${s.key}" ${s.key === source.key ? 'selected' : ''}>${esc(s.name)}${b.sources.filter((x) => x.name === s.name).length > 1 ? ' · ' + s.key.slice(-6) : ''}</option>`,
    )
    .join('');
  let actions = '';
  if (active) {
    const working =
      job.phase === 'seeding'
        ? 'Seeding to local peers'
        : job.phase === 'stopping'
          ? 'Stopping…'
          : job.action === 'download'
            ? job.candidates
              ? 'Trying ' + plural(job.candidates, 'peer') + '…'
              : 'Finding BitTorrent peers…'
            : 'Verifying copy…';
    actions = `<div class="working"><span>${dot('verified')}${working}</span><button class="quiet" data-action="stop" ${disabled(job.phase === 'stopping')}>${icon('stop')} Stop</button></div>
      ${job.peer ? `<p class="hint">Listening on <code id="seed-peer">${esc(job.peer)}</code></p>` : ''}`;
  } else if (!local && state.status === 'cached' && !state.connected && state.trial === 'idle') {
    actions = `<button class="primary" data-action="trial">Start private trial ${icon('right')}</button>`;
  } else if (!local) {
    actions = `<button class="primary" data-action="download"${disabled(disable)}>${icon('download')}Download with BitTorrent</button>`;
  } else {
    const share = local.canSeed
      ? `<button class="quiet" data-action="seed"${disabled(disable)}>${icon('upload')}Seed book</button>`
      : !state.connected && state.trial === 'idle'
        ? `<button class="quiet" data-action="trial">${icon('nodes')}Start private trial</button>`
        : '';
    actions = `<div class="tools"><button class="quiet" data-action="reveal">${icon('folder')}Show in Finder</button>${share}</div>`;
  }
  let note = '';
  if (job?.phase === 'failed') {
    note = `<p class="error" role="alert">${job.reason === 'timeout' ? 'No seed responded. Try another source or retry later.' : job.reason === 'integrity' ? 'The file or torrent failed verification. Nothing was saved.' : 'The transfer could not finish. Check your copy and try again.'}</p>`;
  } else if (job?.phase === 'cancelled') note = '<p class="hint">Transfer cancelled.</p>';
  else if (job?.phase === 'complete' && job.action === 'seed')
    note = `<p class="hint">Sharing stopped · ${bytes(job.uploaded)} sent</p>`;
  const sources = local
    ? `<div class="receipt">${icon('verified')}<span>Verified on this Mac<small>${esc(source.name)} · ${local.downloaded.toLocaleString('en-US')} bytes via BitTorrent</small></span></div>`
    : `<div class="source-heading"><label for="source">Catalogue source</label><button class="link" data-action="proof">Verify source ${icon('info')}</button></div>
    <div class="source"><select id="source" aria-label="Catalogue source"${disabled(active || filter)}>${choices}</select>${icon('down')}</div>`;
  const listed = state.rows.find((x) => x.id === b.id) ?? b;
  const holders = listed.sources.map(
    (s) => `<li>${mark()}<span>${esc(s.name)}<small>Indexer, lists this edition</small></span></li>`,
  );
  if (local)
    holders.push(`<li class="you">${mark()}<span>You<small>Full copy on this Mac</small></span></li>`);
  paint(
    $('detail'),
    `<div class="record">
    ${heading(b)}
    <aside><section class="holding"><p>${people(listed.sources.length)}<b>${listedBy(listed)}</b></p><ul>${holders.join('')}</ul></section>
    <dl class="facts"><div><dt>Format</dt><dd>Plain text</dd></div><div><dt>Size</dt><dd>${bytes(b.bytes)}</dd></div><div><dt>Edition</dt><dd>Gutenberg #${b.pg}</dd></div></dl></aside>
    <section class="get">${sources}
    ${local ? `<button class="primary" data-action="read">${icon('book')}Read book</button>` : ''}
    ${actions}${note}
    <button class="link" data-action="proof">File details ${icon('right')}</button></section>
    ${conversation(b)}</div>`,
  );
}

function modal(title, body) {
  $('modal-content').innerHTML =
    `<header><h2>${title}</h2><button class="icon" aria-label="Close" data-action="close">${icon('close')}</button></header>${body}`;
  if (!$('modal').open) $('modal').showModal();
}
function proof(b) {
  const local = saved(b.id);
  if (b.item) {
    const files = Object.entries(local?.files ?? {});
    modal(
      'File details',
      `<p>${esc(b.title)} · ${b.year}</p>
      <p class="hint">Every piece is checked against the torrent ID below, so it doesn’t matter who sent it. The archive marks this book as out of copyright in the United States. Other countries can differ.</p>
      <dl>${fact('Archive.org item', b.item)}${fact('BitTorrent ID', b.btih)}
      ${files.map(([kind, f]) => fact(formats[kind], f.bytes.toLocaleString('en-US') + ' bytes') + fact('SHA-256', f.sha256) + fact('Received', `${bytes(f.readers)} from readers, ${bytes(f.archive)} from archive.org`)).join('')}</dl>`,
    );
    return;
  }
  const source = (local ?? b).sources.find((s) => s.key === sourceKey);
  modal(
    'File details',
    `<p>${esc(b.title)} · ${b.year} · Gutenberg #${b.pg}</p>
    <p class="verified-line">${icon('verified')}Signed catalogue verified</p>
    <p class="hint">The signature identifies the publisher. Check the key and edition independently. Downloaded files are checked against both torrent IDs and the file digest.</p>
    <dl>${fact('Source', source.name)}${fact('Publisher key', source.key)}
      ${fact('Bitsocial post', source.post)}${fact('IPFS catalogue', source.cid)}
      ${fact('Peer discovery', 'Private BitTorrent DHT · ' + source.routers.length + ' bootstrap nodes')}${fact('BitTorrent v1', source.v1)}${fact('BitTorrent v2', source.v2)}
      ${fact('File SHA-256', b.sha256)}${fact('File size', b.bytes.toLocaleString('en-US') + ' bytes')}</dl>`,
  );
}

function connection() {
  if (state.trial === 'ready') {
    modal(
      'Private trial',
      `<p>Temporary PKC, IPFS and BitTorrent peers are running on this Mac. The original indexer and its seed have stopped.</p><p>Quit the app to shut down the trial. Downloaded books and saved catalogues stay on this Mac.</p><dl>${fact('Directory', state.title)}${fact('Community public key', state.directory)}</dl>`,
    );
    return;
  }
  modal(
    'Bitsocial connection',
    `<p>Discover signed catalogues through a trusted local PKC node. Your search terms stay on this Mac.</p>
  <form id="connect">
    <label>Directory public key<input id="directory" required spellcheck="false" maxlength="128" autocomplete="off" placeholder="12D3KooW…" value="${esc(state.directory)}"></label>
    <label>Local PKC RPC<input id="rpc" required type="password" maxlength="320" placeholder="ws://127.0.0.1:port/key" autocomplete="off"></label>
    <p class="hint">The credential lasts for this session. This build uses local BitTorrent peers.</p>
    <p id="connect-error" class="error" hidden>Check the directory key and authenticated local WebSocket address.</p>
    <button class="primary"${disabled(!!busy() || state.status === 'syncing')}>Connect and refresh</button>
  </form>${!state.connected && state.trial === 'idle' ? '<button class="secondary trial-button" data-action="trial">Start private trial</button>' : ''}`,
  );
  $('connect').onsubmit = async (e) => {
    e.preventDefault();
    if (await api.connect($('directory').value.trim(), $('rpc').value.trim())) {
      $('modal').close();
      go('browse');
    } else $('connect-error').hidden = false;
  };
}
function go(next, by = '', id = '') {
  route = next;
  filter = by;
  selection = id;
  sourceKey = '';
  clearFacets();
  $('query').value = '';
  toTop();
  render();
}
function toTop() {
  for (const n of [$('results'), $('detail'), $('view')]) n.scrollTop = 0;
}
function search() {
  if ($('modal').open || $('prefs').open) return;
  if (reading) {
    findInBook();
    return;
  }
  $('query').focus();
  $('query').select();
}
function choose(id, focus) {
  if (id !== selection) sourceKey = '';
  selection = id;
  render();
  $('detail').scrollTop = 0;
  const row = $('results').querySelector('[aria-pressed=true]');
  if (focus) row?.focus({ preventScroll: true });
  row?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  // Shelves show the chosen book at the top, so a click on a lower shelf goes there.
  if (look.layout === 'shelves' && !focus) $('view').scrollTop = 0;
}
function showRecord(on) {
  opened = on;
  choose(selection, !on);
  if (on) $('detail').querySelector('[data-action=shut]').focus();
}
function failure() {
  modal(
    'Couldn’t open this copy',
    '<p>The saved file is missing or its digest has changed. Reopen the app and download the edition again.</p>',
  );
}
async function handle(action, value) {
  if (['open', 'get', 'read', 'open-pdf'].includes(action) && value) {
    if (value !== selection) sourceKey = '';
    selection = value;
    render();
  }
  const b = visible.find((b) => b.id === selection);
  switch (action) {
    case 'route':
      go(value);
      break;
    case 'browse':
      go('browse');
      break;
    case 'filter':
      if (indexFor(value)?.available) go('browse', value);
      else go('indexes', '', value);
      break;
    case 'select':
      choose(value);
      break;
    case 'open':
      showRecord(true);
      break;
    case 'shut':
      showRecord(false);
      break;
    case 'get':
      showRecord(true);
      if (b.item) await api.fetch(b.id, b.n, format);
      else await api.download(selection, sourceKey);
      break;
    case 'fetch':
      await api.fetch(b.id, b.n, value);
      break;
    case 'open-pdf':
      if (!(await api.openItem(b.item))) failure();
      break;
    case 'edition':
      go('browse', '', state.rows.find((x) => x.pg === +value).id);
      choose(selection);
      break;
    case 'sort':
      $('sort').value = value;
      toTop();
      render();
      break;
    case 'settings':
      appearance();
      break;
    case 'close-settings':
      $('prefs').close();
      break;
    case 'new-theme':
      newTheme();
      break;
    case 'delete-theme':
      deleteTheme();
      break;
    case 'clear':
      $('query').value = '';
      clearFacets();
      render();
      search();
      break;
    case 'connect':
      connection();
      break;
    case 'trial':
      $('modal').close();
      if (await api.trial()) go('browse');
      break;
    case 'close':
      $('modal').close();
      break;
    case 'refresh':
      if (state.connected) await api.refresh();
      else connection();
      break;
    case 'proof':
      proof(b);
      break;
    case 'download':
      await api.download(selection, sourceKey);
      break;
    case 'reveal':
      if (!(await (b.item ? api.revealItem(b.item, b.files.pdf ? 'pdf' : 'text') : api.reveal(selection)))) failure();
      break;
    case 'read':
      await read(b);
      break;
    case 'seed':
      if (b.item) {
        modal(
          'Share this book?',
          `<p>Other readers will be able to get <b>${esc(b.title)}</b> from you while this app is open. They can see your IP address. Sharing stops when you click Stop or quit.</p>
          <button class="primary" data-action="share" data-value="${b.id}">${icon('upload')}Start sharing</button>`,
        );
        break;
      }
      modal(
        'Seed this book?',
        `<p>Share your verified copy of <b>${esc(b.title)}</b> (${b.year}) with BitTorrent peers on this Mac. Sharing stops when you click Stop or quit.</p>
        <button class="primary" data-action="share" data-value="${b.id}">${icon('upload')}Start seeding</button>`,
      );
      break;
    case 'share':
      $('modal').close();
      await api.seed(value);
      break;
    case 'stop':
      await api.stop();
      break;
    case 'active':
      go(state.job.action === 'seed' ? 'saved' : 'browse', '', state.job.id);
      if (look.layout === 'list') showRecord(true);
      else choose(selection);
      break;
    case 'close-reader':
      closeReader();
      break;
    case 'top':
      $('pages').scrollTop = 0;
      break;
    case 'body':
      bookStart();
      break;
    case 'layout': {
      const was = position();
      hideFind();
      reflow = !reflow;
      paintText();
      $('pages').scrollTop = was * ($('pages').scrollHeight - $('pages').clientHeight);
      break;
    }
    case 'smaller':
    case 'larger':
      resizeText(action === 'smaller' ? -1 : 1);
      break;
    case 'find':
      findInBook();
      break;
    case 'next':
      move(1);
      break;
    case 'prev':
      move(-1);
      break;
    case 'hide-find':
      hideFind();
      break;
  }
}
document.addEventListener('click', (event) => {
  const button = event.target.closest('button[data-action]');
  if (button) handle(button.dataset.action, button.dataset.value);
  else if (event.target.closest('[data-row]')) choose(event.target.closest('[data-row]').dataset.row);
});
$('modal').onclose = () => {
  $('modal-content').replaceChildren();
};
$('query').oninput = () => {
  selection = '';
  sourceKey = '';
  opened = false;
  toTop();
  render();
};
$('sort').onchange = () => {
  toTop();
  render();
};
$('facets').onchange = ({ target }) => {
  const { facet } = target.dataset;
  const value = target.checked ? target.value : '';
  if (facet === 'filter') filter = value;
  else facets[facet] = ['local', 'talk'].includes(facet) ? !!value : value;
  sourceKey = '';
  toTop();
  render();
  [...$('facets').querySelectorAll(`[data-facet=${facet}]`)].find((n) => n.value === target.value)?.focus();
};
$('detail').onchange = (e) => {
  if (e.target.id === 'source') sourceKey = e.target.value;
  if (e.target.name === 'format') {
    format = e.target.value;
    localStorage.setItem('format', format);
    render();
    $('detail').querySelector('[name=format]:checked')?.focus();
  }
};
// Results scroll in their own pane, or with the whole view on the shelves.
document.addEventListener(
  'scroll',
  ({ target }) => {
    if ([$('results'), $('view')].includes(target) && target.scrollHeight - target.scrollTop - target.clientHeight < 1200)
      more();
  },
  true,
);
document.addEventListener('keydown', (e) => {
  if ($('modal').open || $('prefs').open) return;
  if (e.key === 'Escape') {
    if (reading) {
      if (!$('findbar').hidden) hideFind();
      else closeReader();
    } else if (opened) showRecord(false);
    else if ($('query').value) handle('clear');
    return;
  }
  if (e.metaKey && e.key === 'k') {
    e.preventDefault();
    search();
    return;
  }
  if (reading || !visible.length || e.target.tagName === 'SELECT') return;
  const key = (b) => (route === 'indexes' ? b.key : b.id);
  const n = visible.findIndex((b) => key(b) === selection);
  const typing = e.target === $('query');
  const step = { ArrowDown: 1, ArrowUp: -1, ...(typing ? {} : { ArrowRight: 1, ArrowLeft: -1 }) }[e.key];
  if (step && !e.metaKey && !e.altKey) {
    e.preventDefault();
    // In a grid of covers, up and down move by a whole row.
    const tiles = [...$('results').querySelectorAll('.tiles .tile')];
    const across = tiles.filter((t) => t.offsetTop === tiles[0].offsetTop).length || 1;
    const next = n + step * (/Up|Down/.test(e.key) && !typing ? across : 1);
    if (visible[next]) choose(key(visible[next]), $('results').contains(e.target));
  }
  if (e.key === 'Enter' && e.target === $('query'))
    $('results').querySelector('[aria-pressed=true]')?.focus();
});
api.onSearch(search);
api.onSettings(() => !$('modal').open && appearance());
api.onChange((next) => {
  receive(next);
  render();
});
api.view().then((initial) => {
  if (!state) {
    receive(initial);
    if (state.saved.length && !state.connected && !state.catalogue) route = 'saved';
    if (look.layout === 'conversation') $('sort').value = 'talk';
    render();
  }
});
let matches = [],
  at = -1,
  typeSize = +localStorage.getItem('type-size') || 19;
const position = () => $('pages').scrollTop / Math.max(1, $('pages').scrollHeight - $('pages').clientHeight);
function bookStart() {
  $('body-start').scrollIntoView({ block: 'start' });
}
let textBody = '',
  reflow = true;
function paintText() {
  const body = $('body-start');
  body.replaceChildren();
  $('text').classList.toggle('flow', reflow);
  $('layout').textContent = reflow ? 'Original layout' : 'Reading layout';
  if (!reflow) {
    body.textContent = textBody;
    return;
  }
  // Display only. Preserve title pages, headings and indented stanzas.
  // Never interpret source bytes as markup or rewrite the downloaded file.
  for (const block of textBody.split(/\r?\n[ \t]*\r?\n+/)) {
    const value = block.trim();
    if (!value) continue;
    const p = document.createElement('p');
    const display =
      value.length < 250 && (/^ {9,}/.test(block) || (value === value.toUpperCase() && /\p{L}/u.test(value)));
    const indented = /^(?: {3,}|\t)/m.test(block);
    if (display || indented) p.className = display ? 'display' : 'indented';
    p.textContent = display || indented ? value : value.replace(/\s+/g, ' ');
    body.append(p);
  }
}
async function read(book) {
  const text = await (book.item ? api.readItem(book.item) : api.read(book.id));
  if (!text) return failure();
  reading = book.item ? { ...book, sha256: saved(book.id).files.text.sha256 } : book;
  $('reader-title').textContent = book.title + ' · ' + book.year;
  $('reader').hidden = false;
  $('shell').inert = true;
  const start = /^\*\*\* START OF .+$/im.exec(text);
  const offset = start ? start.index + start[0].length : 0;
  for (const action of ['top', 'body']) $('reader').querySelector(`footer [data-action=${action}]`).hidden = !start;
  const header = document.createElement('p');
  header.textContent = text.slice(0, offset);
  const body = document.createElement('section');
  body.id = 'body-start';
  textBody = text.slice(offset);
  // Bound DOM growth for large files and pathological line breaks.
  reflow = textBody.length <= 2_000_000 && textBody.split(/\r?\n\s*\r?\n/, 12001).length < 12001;
  $('layout').hidden = !reflow;
  $('text').replaceChildren(header, body);
  paintText();
  $('text').style.fontSize = typeSize + 'px';
  const progress = localStorage.getItem('progress-' + reading.sha256);
  if (progress !== null)
    $('pages').scrollTop = Number(progress) * ($('pages').scrollHeight - $('pages').clientHeight);
  else bookStart();
  $('pages').focus({ preventScroll: true });
  $('pages').onscroll();
}
function closeReader() {
  hideFind();
  localStorage.setItem('progress-' + reading.sha256, String(position()));
  reading = null;
  textBody = '';
  $('text').replaceChildren();
  $('reader').hidden = true;
  $('shell').inert = false;
  $('view').querySelector('[data-action=read]')?.focus({ preventScroll: true });
}
function resizeText(delta) {
  const pos = position();
  typeSize = Math.max(14, Math.min(29, typeSize + delta));
  localStorage.setItem('type-size', String(typeSize));
  $('text').style.fontSize = typeSize + 'px';
  $('pages').scrollTop = pos * ($('pages').scrollHeight - $('pages').clientHeight);
}
$('pages').onscroll = () => {
  if (reading) $('progress').textContent = Math.round(100 * position()) + '%';
};
function findInBook() {
  $('findbar').hidden = false;
  $('find').focus();
  $('find').select();
}
function hideFind() {
  $('findbar').hidden = true;
  $('find').value = '';
  matches = [];
  at = -1;
  $('matches').textContent = '';
  window.getSelection().removeAllRanges();
  $('pages').focus({ preventScroll: true });
}
function move(step) {
  if (!matches.length) return;
  at = (at + step + matches.length) % matches.length;
  const [node, start, length] = matches[at];
  const range = new Range();
  range.setStart(node, start);
  range.setEnd(node, start + length);
  window.getSelection().removeAllRanges();
  window.getSelection().addRange(range);
  const pages = $('pages');
  pages.scrollTop +=
    range.getBoundingClientRect().top - pages.getBoundingClientRect().top - pages.clientHeight / 3;
  $('matches').textContent = at + 1 + ' of ' + matches.length + (matches.length >= 2000 ? '+' : '');
}
$('find').oninput = () => {
  matches = [];
  at = -1;
  const term = $('find').value.trim();
  window.getSelection().removeAllRanges();
  if (!term) {
    $('matches').textContent = '';
    return;
  }
  const pattern = new RegExp(RegExp.escape(term), 'giu');
  const nodes = document.createTreeWalker($('text'), NodeFilter.SHOW_TEXT);
  while (matches.length < 2000 && nodes.nextNode()) {
    for (const result of nodes.currentNode.data.matchAll(pattern)) {
      matches.push([nodes.currentNode, result.index, result[0].length]);
      if (matches.length >= 2000) break;
    }
  }
  $('matches').textContent = 'No matches';
  move(1);
};
$('find').onkeydown = (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    move(e.shiftKey ? -1 : 1);
  }
};
