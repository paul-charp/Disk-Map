// Data settings section: where the app stores its files, how much, with Open and Reset.
import { api } from './api.js';
import { iconButton, button, row } from './controls.js';
import { copyText, el } from './dom.js';
import { confirmMenu } from './menu.js';

const LABELS = { snapshots: 'Snapshots', timeline: 'Timeline', reports: 'Reports', log: 'Log' };

/** Rows of the Data section. */
export function storageSection(app) {
  const box = el('div', 'store');
  const load = () =>
    api.storage()
      .then((info) => render(app, box, info, load))
      .catch((e) => box.replaceChildren(row('Data', el('span', 'muted', String(e)))));
  box.append(el('div', 'srow muted', '…'));
  load();
  return [box];
}

function render(app, box, info, reload) {
  const reset = (kind, title, label) => (e) => {
    const b = e.currentTarget.getBoundingClientRect();
    confirmMenu(title, label, () => run(app, kind, reload), b.left, b.bottom + 2);
  };
  const all = button('Reset all', reset(null, 'Settings and data', 'Reset all'));
  all.classList.add('danger');
  box.replaceChildren(
    row('Settings', pathCell(info.config, 'settings', iconButton('rescan', 'Reset', reset('settings', 'Settings', 'Reset')))),
    row('Folder', pathCell(info.data, null)),
    ...info.items.map((it) => row(LABELS[it.kind], itemCell(it, reset(it.kind, LABELS[it.kind], 'Delete')))),
    row('Everything', all),
  );
}

/** A path with Copy and Open, then the given buttons. */
function pathCell(path, kind, ...extra) {
  const cell = el('span', 'acfg');
  const text = el('span', 'apath mono', path);
  text.title = path;
  cell.append(
    text,
    iconButton('copy', 'Copy path', () => copyText(path)),
    iconButton('folder', kind ? 'Reveal' : 'Open folder', () => api.storageOpen(kind)),
    ...extra,
  );
  return cell;
}

function itemCell(it, remove) {
  const cell = el('span', 'acfg');
  const text = el('span', 'snum mono', it.count ? `${it.count} · ${it.size}` : 'None');
  text.title = it.path;
  const trash = iconButton('trash', 'Delete', remove);
  trash.disabled = !it.count;
  cell.append(text, iconButton('folder', 'Open', () => api.storageOpen(it.kind)), trash);
  return cell;
}

async function run(app, kind, reload) {
  try {
    const { config, classes } = await api.storageReset(kind);
    await app.adoptConfig(config, classes);
    app.parts.statusbar.flash('Reset done');
  } catch (e) {
    app.parts.statusbar.flash(String(e));
  }
  reload();
  app.parts.start?.refresh();
}
