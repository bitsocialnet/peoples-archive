'use strict';
// Appearance settings open beside the app, so every change shows at once.
const frame = (body) => `<svg class="thumb" viewBox="0 0 72 48" aria-hidden="true">${body}</svg>`;
const box = (x, y, w, h, part = 'part') => `<rect class="${part}" x="${x}" y="${y}" width="${w}" height="${h}" rx="1"/>`;
const grid = (x, y, columns, rows, w, h, dx, dy) =>
  Array.from({ length: columns * rows }, (_, i) =>
    box(x + (i % columns) * dx, y + Math.floor(i / columns) * dy, w, h),
  ).join('');
const drawings = {
  layout: {
    covers: frame(grid(5, 6, 4, 2, 7, 11, 10, 18) + box(48, 0, 24, 48, 'panel') + box(52, 6, 8, 12, 'key') + grid(52, 23, 1, 4, 15, 2, 0, 5)),
    conversation: frame(box(0, 0, 22, 48, 'panel') + grid(4, 6, 1, 4, 14, 6, 0, 10) + box(27, 6, 8, 12, 'key') + grid(39, 8, 1, 3, 26, 2, 0, 4) + grid(27, 25, 1, 3, 38, 4, 0, 7)),
    list: frame(box(0, 0, 18, 48, 'panel') + grid(4, 7, 1, 6, 10, 2, 0, 6) + grid(23, 6, 1, 3, 7, 10, 0, 14) + grid(34, 8, 1, 3, 22, 2, 0, 14) + grid(34, 12, 1, 3, 14, 2, 0, 14)),
    table: frame(box(5, 6, 62, 2, 'key') + grid(5, 12, 1, 4, 62, 2, 0, 5) + box(0, 33, 72, 15, 'panel') + box(5, 36, 6, 9, 'key') + grid(15, 37, 3, 2, 14, 2, 18, 5)),
    shelves: frame(box(0, 0, 72, 22, 'panel') + box(6, 6, 30, 4, 'key') + box(6, 13, 18, 2) + box(54, 4, 10, 14, 'key') + grid(6, 28, 6, 1, 7, 11, 10.5, 0)),
  },
  nav: {
    rail: frame(box(0, 0, 10, 48, 'key') + grid(15, 6, 5, 3, 7, 10, 11, 14)),
    sidebar: frame(box(0, 0, 22, 48, 'key') + grid(27, 6, 4, 3, 7, 10, 11, 14)),
    top: frame(box(0, 0, 72, 9, 'key') + grid(6, 15, 6, 2, 7, 11, 10.5, 16)),
  },
};
const navNames = { rail: ['Sidebar'], sidebar: ['Wide sidebar'], top: ['Top bar'] };
const pick = (name, value, label, art = '') =>
  `<label class="pick"><input type="radio" name="${name}" value="${value}"${look[name] === value ? ' checked' : ''}>${art}<span>${label}</span></label>`;
const segments = (name, legend, entries) =>
  `<fieldset class="segments" id="set-${name}"><legend>${legend}</legend><div>${entries.map(([value, label]) => pick(name, value, label)).join('')}</div></fieldset>`;

function themePick(theme) {
  const [band, ground, panel, ink, accent] = coloursOf(theme);
  const art = `<svg class="swatch" viewBox="0 0 72 40" aria-hidden="true"><rect width="72" height="40" fill="${ground}"/><rect width="20" height="40" fill="${band}"/><rect x="50" width="22" height="40" fill="${panel}"/><path d="M26 10h18M26 16h12" stroke="${ink}" stroke-width="2.500"/><rect x="26" y="25" width="16" height="7" rx="1.500" fill="${accent}"/></svg>`;
  return pick('theme', theme.id, esc(theme.name), art);
}
function drawThemes() {
  $('themes').innerHTML =
    [...themes, ...look.custom].map(themePick).join('') +
    `<button class="pick add" data-action="new-theme"${disabled(look.custom.length >= MAX_CUSTOM)}><span class="swatch">${icon('plus')}</span><span>New theme</span></button>`;
}
function drawEditor() {
  const theme = customTheme();
  $('set-mode').disabled = !!theme;
  $('mode-note').hidden = !theme;
  $('editor').hidden = !theme;
  if (!theme) return;
  $('editor').innerHTML = `<legend>Your theme</legend>
    <label class="field">Name<input id="theme-name" maxlength="40" spellcheck="false" autocomplete="off" value="${esc(theme.name)}"></label>
    ${swatches.map((label, i) => `<label class="colour"><input type="color" data-colour="${i}" value="${theme.colours[i]}"><span>${label}</span><code>${theme.colours[i]}</code></label>`).join('')}
    <p id="adjusted" class="hint">Some of these are hard to read together, so the app uses a slightly stronger version.</p>
    <button class="link" data-action="delete-theme">Delete this theme</button>`;
  $('adjusted').hidden = !palette(theme.colours).adjusted;
}
function appearance() {
  $('prefs-content').innerHTML = `<header><h2>Settings</h2><button class="icon" aria-label="Close settings" data-action="close-settings">${icon('close')}</button></header>
    <fieldset class="layouts"><legend>Browse layout</legend>${options.layout
      .map((id) =>
        pick('layout', id, `<b>${layoutNames[id][0]}</b><small>${layoutNames[id][1]}</small>`, drawings.layout[id]),
      )
      .join('')}</fieldset>
    ${segments('size', 'Cover size', [
      ['small', 'Small'],
      ['medium', 'Medium'],
      ['large', 'Large'],
    ])}
    <fieldset class="three"><legend>Navigation</legend>${options.nav.map((id) => pick('nav', id, navNames[id][0], drawings.nav[id])).join('')}</fieldset>
    <fieldset class="three"><legend>Theme</legend><div id="themes"></div></fieldset>
    <fieldset id="editor" hidden></fieldset>
    ${segments('mode', 'Light or dark', [
      ['system', 'Match Mac'],
      ['light', 'Light'],
      ['dark', 'Dark'],
    ])}
    <p id="mode-note" class="hint">Your own theme looks the same in light and dark.</p>`;
  drawThemes();
  drawEditor();
  if (!$('prefs').open) $('prefs').showModal();
}

// Moves search and connection into the top bar, or back above the results.
function arrange() {
  const home = look.nav === 'top' ? $('bar') : $('toolbar');
  if ($('tools').parentElement !== home) home.append($('tools'));
}
function restyle(change) {
  changeLook(change);
  arrange();
  if (state) render();
}
$('prefs').onchange = ({ target }) => {
  if (!Object.hasOwn(look, target.name)) return;
  if (target.name === 'layout') {
    // Conversation starts with the latest messages, unless another order was chosen.
    if (target.value === 'conversation' && $('sort').value === 'grouped') $('sort').value = 'talk';
    else if (look.layout === 'conversation' && $('sort').value === 'talk') $('sort').value = 'grouped';
    clearFacets();
  }
  restyle({ [target.name]: target.value });
  if (target.name === 'theme') drawEditor();
  if (target.name === 'mode') {
    drawThemes();
    drawEditor();
  }
};
$('prefs').oninput = ({ target }) => {
  const theme = customTheme();
  if (!theme) return;
  if (target.id === 'theme-name') theme.name = target.value.trim() || 'My theme';
  else if (target.dataset.colour) {
    theme.colours[target.dataset.colour] = target.value;
    target.parentElement.querySelector('code').textContent = target.value;
    $('adjusted').hidden = !palette(theme.colours).adjusted;
  } else return;
  restyle({});
  drawThemes();
};
$('prefs').onclick = ({ target }) => {
  if (target === $('prefs')) $('prefs').close();
};
function newTheme() {
  const from = customTheme() ?? themes.find((t) => t.id === look.theme);
  const id = 'custom-' + (1 + Math.max(0, ...look.custom.map((t) => +t.id.slice(7))));
  const name = 'My theme' + (look.custom.length ? ' ' + (look.custom.length + 1) : '');
  restyle({ custom: [...look.custom, { id, name, colours: [...coloursOf(from)] }], theme: id });
  drawThemes();
  drawEditor();
  $('theme-name').focus();
  $('theme-name').select();
}
function deleteTheme() {
  restyle({ custom: look.custom.filter((t) => t.id !== look.theme), theme: 'oxblood' });
  drawThemes();
  drawEditor();
  $('themes').querySelector(':checked').focus();
}
systemDark.onchange = () => {
  applyLook();
  if ($('prefs').open) drawThemes();
};
arrange();
