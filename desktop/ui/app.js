'use strict';
const $ = (id) => document.getElementById(id);
const api = window.archive;
const bytes = (n) =>
  n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(1) + ' KB' : (n / 1048576).toFixed(1) + ' MB';
const short = (hash) => hash.slice(0, 9) + '…' + hash.slice(-6);
const plural = (n, s) => n + ' ' + s + (n === 1 ? '' : 's');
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
};
let state,
  route = 'browse',
  filter = '',
  selection = '',
  sourceKey = '',
  visible = [],
  reading = null;
const saved = (id) => state.saved.find((r) => r.id === id);
const busy = () => state.job && ['starting', 'connecting', 'seeding', 'stopping'].includes(state.job.phase);
const indexFor = (key) => state.indexes.find((x) => x.key === key);

document.querySelectorAll('[data-icon]').forEach((n) => (n.innerHTML = icon(n.dataset.icon)));
function dot(status) {
  return `<span class="dot ${status}" aria-hidden="true"></span>`;
}
function nav() {
  $('nav').innerHTML = [
    ['browse', 'books', 'Browse', state.rows.length],
    ['saved', 'mac', 'On this Mac', state.saved.length],
    ['indexes', 'nodes', 'Indexers', state.indexes.length],
  ]
    .map(
      ([key, image, label, count]) =>
        `<button data-action="route" data-value="${key}" aria-current="${route === key && !filter ? 'page' : 'false'}">${icon(image)}${label}<span>${count}</span></button>`,
    )
    .join('');
  $('publishers').innerHTML =
    state.indexes
      .map(
        (i) =>
          `<button data-action="filter" data-value="${i.key}" class="publisher" aria-current="${filter === i.key ? 'page' : 'false'}" title="${esc(i.name)} · ${labels[i.status]} · ${i.key}">${dot(i.status)}<span>${esc(i.name)}</span><small>${i.available || '–'}</small></button>`,
      )
      .join('') || '<p class="hint">No active catalogues</p>';
  const job = state.job;
  $('activity').innerHTML = busy()
    ? `<button data-action="active">${icon(job.action === 'seed' ? 'upload' : 'download')}${job.phase === 'stopping' ? 'Stopping…' : job.action === 'seed' ? 'Sharing a book' : 'Downloading…'}${icon('right')}</button>`
    : '';
  const network = steps[state.trial]
    ? 'Starting private trial'
    : {
        syncing: 'Checking indexers',
        online: 'Bitsocial connected',
        cached: 'Offline catalogues',
        offline: 'Connect to Bitsocial',
      }[state.status];
  $('network').innerHTML = `${dot(state.status)}<span>${network}</span>${icon('tune')}`;
  $('network').title = 'Connection settings';
  $('network').disabled = !!steps[state.trial];
  $('refresh').disabled = state.status === 'syncing' || !!busy() || !!steps[state.trial];
  $('refresh').classList.toggle('loading', state.status === 'syncing');
}

function matched() {
  const terms = clean($('query').value).split(' ');
  const indexes = route === 'indexes';
  const rows = indexes ? state.indexes : route === 'saved' ? state.saved : state.rows;
  const results = rows.filter((b) => {
    if (filter && !b.sources.some((s) => s.key === filter)) return false;
    const search = clean(
      indexes
        ? [b.name, b.key, b.cid, labels[b.status]].join(' ')
        : [
            b.title,
            b.author,
            b.year,
            b.pg,
            'gutenberg pg txt',
            b.sha256,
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
    if (order === 'grouped' && sizes.get(a.title) !== sizes.get(b.title))
      return sizes.get(b.title) - sizes.get(a.title);
    return a.title.localeCompare(b.title) || b.year - a.year;
  });
}

function row(b) {
  const local = saved(b.id);
  return `<button class="row book" data-action="select" data-value="${b.id}" aria-pressed="${selection === b.id}">
  ${cover(b)}<span class="line"><strong>${esc(b.title)}</strong><span>${esc(b.author)}</span>
  <small>${b.year}<i></i>TXT<i></i>${bytes(b.bytes)}</small></span>
  <span class="tag ${local ? 'local' : ''}">${local ? icon('check') + ' Saved' : plural(b.sources.length, 'source')}</span></button>`;
}
function publisher(i) {
  return `<button class="row entry" data-action="select" data-value="${i.key}" aria-pressed="${selection === i.key}"><span class="stamp">${esc(i.name[0])}</span>
    <span class="line"><strong>${esc(i.name)}</strong><small>${dot(i.status)}${labels[i.status]}</small><code>${short(i.key)}</code></span>
    <span class="tag">${plural(i.available, 'edition')}</span></button>`;
}
function blank(heading, description, action = '', label = '', symbol = 'book') {
  return `<div class="blank">${icon(symbol)}<h3>${heading}</h3><p>${description}</p>${action ? `<button class="secondary" data-action="${action}">${label}</button>` : ''}</div>`;
}

function render() {
  const wasFocused = document.activeElement?.classList.contains('row');
  if (filter && !indexFor(filter)) filter = '';
  nav();
  const messages = [];
  if (state.problem === 'trial')
    messages.push('The private trial stopped. Check local prerequisites or retry.');
  if (state.trial === 'idle' && state.status === 'cached' && route !== 'saved')
    messages.push('Showing saved catalogues. Start a new trial to discover current sources.');
  if (state.status === 'online' && state.indexes.some((i) => i.status === 'cached'))
    messages.push('A catalogue is temporarily unavailable. Showing its last verified copy.');
  if (state.problem === 'connection')
    messages.push('Couldn’t reach the local Bitsocial node. Check connection settings.');
  if (state.problem === 'cache') messages.push('This catalogue could not be saved for offline use.');
  if (state.damaged) messages.push('A saved copy failed verification. Download it again to replace it.');
  if (state.rejected) messages.push('Skipped ' + plural(state.rejected, 'invalid announcement') + '.');
  if (state.limited) messages.push('Showing a limited selection from this directory.');
  $('notice').hidden = !messages.length;
  $('notice').textContent = messages.join(' ');
  const indexes = route === 'indexes';
  $('heading').textContent = indexes
    ? 'Indexers'
    : route === 'saved'
      ? 'On this Mac'
      : filter
        ? indexFor(filter).name
        : 'Browse';
  $('query').placeholder = indexes ? 'Search indexers' : 'Search title, author, year or book ID';
  $('query').setAttribute('aria-label', indexes ? 'Search indexers' : 'Search books');
  $('sort').parentElement.hidden = indexes;
  visible = matched();
  $('count').textContent = plural(visible.length, indexes ? 'indexer' : 'edition');
  const id = (b) => (indexes ? b.key : b.id);
  const current = visible.find((b) => id(b) === selection) ?? visible[0];
  selection = current ? id(current) : '';
  if (steps[state.trial]) {
    $('results').innerHTML =
      `<div class="blank welcome"><span class="spinner"></span><h3>${steps[state.trial]}</h3><p>Temporary peers run only on this Mac.</p>
        <ol>${Object.entries(steps)
          .map(
            ([step, label], i) =>
              `<li class="${step === state.trial ? 'now' : i < Object.keys(steps).indexOf(state.trial) ? 'done' : ''}">${icon('check')}${label}</li>`,
          )
          .join('')}</ol></div>`;
    $('detail').innerHTML = emptyArt();
  } else if (current) {
    $('results').innerHTML = visible.map(indexes ? publisher : row).join('');
    if (wasFocused) $('results').querySelector('[aria-pressed=true]')?.focus({ preventScroll: true });
    if (indexes) indexDetail(current);
    else bookDetail(current);
  } else {
    let empty;
    if ($('query').value)
      empty = blank(
        'No matches',
        'Try fewer words, a year or a Gutenberg number.',
        'clear',
        'Clear search',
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
      empty = `<div class="blank welcome">${icon('books')}<h3>Try a private library</h3>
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
    $('results').innerHTML = empty;
    $('detail').innerHTML = emptyArt();
  }
  const available = state.indexes.filter((x) => x.available).length;
  $('footer').innerHTML =
    route === 'saved'
      ? `${icon('mac')}${bytes(state.saved.reduce((n, b) => n + b.bytes, 0))} on this Mac`
      : state.status === 'syncing'
        ? `${icon('refresh')} Checking signed catalogues…`
        : available
          ? `${icon('verified')}${available} of ${state.indexes.length} catalogues ${state.status === 'cached' ? 'cached' : 'verified'}<button class="link" data-action="route" data-value="indexes">View indexers ${icon('right')}</button>`
          : `${icon('nodes')}Local search · Bitsocial discovery`;
}

function emptyArt() {
  return `<div class="empty-art"><img src="bookplate.svg" width="260" height="230" alt=""><h3>People’s Archive</h3></div>`;
}
function fact(label, value) {
  return `<dt>${label}</dt><dd>${esc(value)}</dd>`;
}
function indexDetail(i) {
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
  $('detail').innerHTML = `<div class="index-detail"><div class="stamp">${esc(i.name[0])}</div>
    <h2>${esc(i.name)}</h2><p class="statusline">${dot(i.status)}${labels[i.status]}</p>
    <p>${explanation[i.status]}</p>
    ${i.available ? `<button class="primary" data-action="filter" data-value="${i.key}">Browse ${plural(i.available, 'edition')}${icon('right')}</button>` : ''}
    <dl>${fact('Publisher key', i.key)}${fact('Bitsocial post', i.post)}${fact('IPFS catalogue', i.cid)}
    ${fact('Revision', i.revision + ' · ' + plural(i.count, 'listed edition'))}${fact('Catalogue SHA-256', i.sha256)}</dl></div>`;
}
function bookDetail(b) {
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
    <div class="source">${icon('nodes')}<select id="source" aria-label="Catalogue source"${disabled(active || filter)}>${choices}</select>${icon('down')}</div>`;
  $('detail').innerHTML = `<div class="jacket">${cover(b)}</div>
  <div class="metadata">
    <h2>${esc(b.title)}</h2><p class="author">${esc(b.author)}</p>
    <div class="facts"><div><span>Edition</span>${b.year}</div><div><span>Format</span>TXT</div><div><span>Size</span>${bytes(b.bytes)}</div></div>
    ${sources}
    ${local ? `<button class="primary" data-action="read">${icon('book')}Read book</button>` : ''}
    ${actions}${note}
    <div class="identity"><span>Gutenberg #${b.pg}</span><button class="link" data-action="proof">File details ${icon('right')}</button></div>
  </div>`;
}

function modal(title, body) {
  $('modal-content').innerHTML =
    `<header><h2>${title}</h2><button class="icon" aria-label="Close" data-action="close">${icon('close')}</button></header>${body}`;
  if (!$('modal').open) $('modal').showModal();
}
function proof(b) {
  const local = saved(b.id);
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

function settings() {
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
  $('query').value = '';
  $('results').scrollTop = 0;
  render();
}
function search() {
  if ($('modal').open) return;
  if (reading) {
    findInBook();
    return;
  }
  $('query').focus();
  $('query').select();
}
function choose(id) {
  selection = id;
  sourceKey = '';
  render();
  $('results').querySelector('[aria-pressed=true]')?.scrollIntoView({ block: 'nearest' });
}
function failure() {
  modal(
    'Couldn’t open this copy',
    '<p>The saved file is missing or its digest has changed. Reopen the app and download the edition again.</p>',
  );
}
async function handle(action, value) {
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
    case 'clear':
      $('query').value = '';
      render();
      search();
      break;
    case 'connect':
      settings();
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
      else settings();
      break;
    case 'proof':
      proof(b);
      break;
    case 'download':
      await api.download(selection, sourceKey);
      break;
    case 'reveal':
      if (!(await api.reveal(selection))) failure();
      break;
    case 'read':
      await read(b);
      break;
    case 'seed':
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
});
$('modal').onclose = () => {
  $('modal-content').replaceChildren();
};
$('query').oninput = () => {
  selection = '';
  sourceKey = '';
  $('results').scrollTop = 0;
  render();
};
$('sort').onchange = render;
$('detail').onchange = (e) => {
  if (e.target.id === 'source') sourceKey = e.target.value;
};
document.addEventListener('keydown', (e) => {
  if ($('modal').open) return;
  if (e.key === 'Escape') {
    if (reading) {
      if (!$('findbar').hidden) hideFind();
      else closeReader();
    } else if ($('query').value) handle('clear');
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
  if (['ArrowDown', 'ArrowUp'].includes(e.key)) {
    e.preventDefault();
    choose(key(visible[Math.max(0, Math.min(visible.length - 1, n + (e.key === 'ArrowDown' ? 1 : -1)))]));
  }
  if (e.key === 'Enter' && e.target === $('query'))
    $('results').querySelector('[aria-pressed=true]')?.focus();
});
api.onSearch(search);
api.onChange((next) => {
  state = next;
  render();
});
api.view().then((initial) => {
  if (!state) {
    state = initial;
    if (state.saved.length && !state.connected) route = 'saved';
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
  const text = await api.read(book.id);
  if (!text) return failure();
  reading = book;
  $('reader-title').textContent = book.title + ' · ' + book.year;
  $('reader').hidden = false;
  $('shell').inert = true;
  const start = /^\*\*\* START OF .+$/im.exec(text);
  const offset = start ? start.index + start[0].length : 0;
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
  $('detail').querySelector('[data-action=read]')?.focus({ preventScroll: true });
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
