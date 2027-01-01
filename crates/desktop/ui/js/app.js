// Application state and the actions the chrome calls: tabs, navigation, filter and configuration.
import { api } from './api.js';
import { $ } from './dom.js';
import { compareTo } from './flags.js';
import { closeMenu } from './menu.js';
import { SCHEMES } from './scheme.js';
import { newTab } from './tabs.js';
import { applyTheme } from './themes.js';

const TOGGLE_KEYS = { free: 'show_free', unknown: 'show_unknown' };
/** File colour modes with their labels, in cycle order. */
export const FILE_COLORS = [['accent', 'Accent'], ['class', 'Class'], ['age', 'Age']];
const DETAIL_MAX = 12;
export const TEXT_SCALES = { small: 0.9, medium: 1, large: 1.2 };

export const app = {
  cfg: null,
  classes: [],
  defaultClasses: [],
  classVer: 0,
  driveLabels: new Map(),
  tabs: [],
  tab: null,
  hovered: null,
  parts: {},
  get status() {
    return this.tab.status;
  },
  get scheme() {
    return SCHEMES[this.cfg.theme] ?? SCHEMES.graphite;
  },
};

const tabOf = (id) => app.tabs.find((t) => t.id === id);

app.details = (node) => {
  const { id, detailCache } = app.tab;
  if (!detailCache.has(node)) detailCache.set(node, api.details(id, node));
  return detailCache.get(node);
};

/** True when a snapshot is older than the one already held, e.g. a command answer overtaken by scan events. */
const isStale = (st, cur) => cur.active && (st.epoch < cur.epoch || (st.epoch === cur.epoch && st.ver < cur.ver));

/** Stores a status snapshot in its tab and refreshes the chrome when that tab is active; true when the layout changed. */
app.setStatus = (st) => {
  const tab = tabOf(st.tab);
  if (!tab || isStale(st, tab.status)) return false;
  const changed = st.ver !== tab.status.ver || st.active !== tab.status.active;
  tab.status = st;
  if (changed) tab.detailCache.clear();
  app.parts.tabbar.update(tab);
  if (tab === app.tab) app.refreshChrome();
  return changed;
};

app.refreshChrome = () => {
  const { toolbar, filter, statusbar, side } = app.parts;
  const st = app.status;
  toolbar(st);
  filter.update(st);
  statusbar.update(st);
  side.update(st, app.tab.id);
  app.showPath();
};

app.act = async (promise, animate = false) => {
  app.setStatus(await promise);
  await app.map.refresh({ animate });
};

app.select = (node) => app.act(api.select(app.tab.id, node));
app.zoom = (node) => app.act(api.zoom(app.tab.id, node), true);
app.nav = (kind) => app.act(api[kind](app.tab.id), true);
app.tag = (n, node = app.hovered ?? app.status.selection) => node != null && node >= 0 && app.act(api.tag(app.tab.id, node, n));
app.clearTags = () => app.act(api.clearTags(app.tab.id));
app.reveal = (node) => api.reveal(app.tab.id, node);
app.open = (node) => api.open(app.tab.id, node);

/** Runs a shell action and shows its error in the status bar. */
const shellAct = (promise) => promise.catch((e) => app.parts.statusbar.flash(String(e)));
app.terminal = (node) => shellAct(api.terminal(app.tab.id, node));
app.properties = (node) => shellAct(api.properties(app.tab.id, node));
app.recycle = (node) => shellAct(app.act(api.recycle(app.tab.id, node)));
/** Exports a scope (`view`, `selection`, `files`, `folders`) down to the detail level; reports in the status bar. */
app.exportTo = async (scope, format, node = null) => {
  try {
    const path = await api.exportTo(app.tab.id, scope, format, app.status.detail, node);
    if (path) app.parts.statusbar.setPath(`Exported ${path}`);
  } catch (err) {
    app.parts.statusbar.setPath(`Export failed: ${err}`);
  }
};

/** Compares a tab against a snapshot path, or leaves compare mode with null; errors go to the status bar. */
app.compare = (path, tab = app.tab) => app.act(api.compare(tab.id, path)).catch((e) => app.parts.statusbar.flash(String(e)));

/** Callbacks run once when the scan of a tab ends, by tab id. */
const scanHooks = new Map();

/** Runs `fn` once when the next scan of `tab` ends. */
app.afterScan = (tab, fn) => scanHooks.set(tab.id, fn);

/** Runs the hook of a tab whose scan just ended. */
app.scanEvent = (st) => {
  const fn = scanHooks.get(st.tab);
  if (!fn || !st.active || st.running) return;
  scanHooks.delete(st.tab);
  fn();
};

const sameRoot = (a, b) => a.replace(/[\\/]+$/, '').toLowerCase() === b.replace(/[\\/]+$/, '').toLowerCase();

/**
 * Compares `root` against a snapshot path or `latest`: in the active tab when it shows that root and is idle,
 * otherwise in a new tab once its scan ends; then zooms to `rel` when given.
 */
app.compareRoot = async (root, which = 'latest', rel = '') => {
  const run = async (tab) => {
    if (!(await compareTo(app, tab, which))) return app.parts.statusbar.flash('No snapshot');
    const node = rel ? await api.findNode(tab.id, rel).catch(() => null) : null;
    if (node != null && app.tab === tab) await app.zoom(node);
  };
  const st = app.status;
  if (app.tab && st && !st.running && st.path && sameRoot(st.path, root)) return run(app.tab);
  const tab = app.addTab();
  app.afterScan(tab, () => run(tab));
  await app.scan(tab, root);
};

/** Saves a kept snapshot of the tab now. */
app.saveSnapshot = () =>
  api.saveSnapshot(app.tab.id).then(() => app.parts.statusbar.flash('Snapshot saved'), (e) => app.parts.statusbar.flash(String(e)));

app.applyFilter = async (text) => {
  const tab = app.tab;
  tab.filterText = text;
  const info = await api.setFilter(tab.id, text);
  tab.filterError = info.error ?? '';
  app.setStatus(await api.status(tab.id));
  app.map.refresh();
  return info;
};

app.toggleScan = async () => {
  if (!app.status.active) return;
  if (app.status.running) return app.setStatus(await api.stop(app.tab.id));
  await app.act(api.rescan(app.tab.id));
};

app.rescanView = async () => app.setStatus(await api.rescanView(app.tab.id));

app.changeDetail = async (delta) => {
  const detail = Math.max(1, Math.min(DETAIL_MAX, app.status.detail + delta));
  if (detail !== app.status.detail) await app.act(api.setDetail(app.tab.id, detail));
};

app.toggle = async (kind) => {
  if (kind === 'side') return app.patchConfig({ show_side: !app.cfg.show_side });
  if (kind === 'watch') return app.patchConfig({ watch: !app.cfg.watch });
  await app.act(api.setToggle(app.tab.id, kind, !app.status[TOGGLE_KEYS[kind]]));
};

app.setFileColors = (mode) => app.act(api.setFileColors(app.tab.id, mode));

/** Steps to the next file colour mode. */
app.cycleFileColors = () => {
  const i = FILE_COLORS.findIndex(([m]) => m === app.status.file_colors);
  return app.setFileColors(FILE_COLORS[(i + 1) % FILE_COLORS.length][0]);
};

// ----- configuration -----

/** Applies the parts of a configuration change that live in the front end. */
function applyLocal(prev) {
  const c = app.cfg;
  if (c.theme !== prev.theme) {
    applyTheme(c.theme);
    app.map.setScheme(app.scheme);
  }
  app.map.animate = c.animation;
  if (c.map_text !== prev.map_text) app.map.setText(TEXT_SCALES[c.map_text]);
  if (c.show_side !== prev.show_side || c.watch !== prev.watch) app.refreshChrome();
}

/** Merges settings, applies them and stores them in the backend. */
app.patchConfig = async (patch) => {
  const prev = app.cfg;
  app.cfg = { ...prev, ...patch };
  applyLocal(prev);
  const classes = await api.setConfig(app.cfg);
  if (app.cfg.classes !== prev.classes) await classesChanged(classes);
  if (app.cfg.ui_scale !== prev.ui_scale || app.cfg.min_tile !== prev.min_tile || app.cfg.map_text !== prev.map_text) {
    app.map.syncSize();
    app.map.refresh();
  }
};

/** Takes over settings the backend already stored, as after a reset. */
app.adoptConfig = async (config, classes) => {
  const prev = app.cfg;
  app.cfg = config;
  applyLocal(prev);
  await classesChanged(classes);
  app.map.syncSize();
  app.map.refresh();
};

async function classesChanged(classes) {
  app.classes = classes;
  app.classVer++;
  app.map.setClasses(classes);
  if (app.tab.mode !== 'map') return;
  app.setStatus(await api.status(app.tab.id));
  app.map.refresh();
}

// ----- tabs -----

const showMode = () => {
  const map = app.tab.mode === 'map';
  $('view').hidden = !map;
  $('start').hidden = map;
  if (map) return;
  app.parts.start.show(app.tab);
  app.parts.statusbar.update(app.tab.status);
  app.parts.statusbar.setPath('');
};

/** Keeps the field text of the leaving tab. */
function stash(tab) {
  if (!tab) return;
  if (tab.mode === 'map') tab.filterText = app.parts.filter.text();
  else tab.startText = app.parts.start.text();
}

/** Makes a tab the active one. */
app.activate = async (id) => {
  const tab = tabOf(id);
  if (!tab || tab === app.tab) return;
  stash(app.tab);
  app.tab = tab;
  app.hovered = null;
  closeMenu();
  app.parts.tooltip.hide();
  app.parts.tabbar.render();
  showMode();
  if (tab.mode !== 'map') return;
  app.parts.filter.set(tab.filterText, tab.filterError);
  app.map.switchTo(tab.id);
  app.setStatus(await api.status(tab.id));
  app.map.refresh();
};

/** The Home tab, first in the strip; created on first use. */
app.home = () => {
  if (!app.tabs[0]?.home) app.tabs.unshift(newTab(true));
  return app.tabs[0];
};

/** Adds a tab for a scan that has not started yet. */
app.addTab = (activate = true) => {
  const tab = newTab();
  app.tabs.push(tab);
  if (activate || !app.tab) {
    stash(app.tab);
    app.tab = tab;
    app.hovered = null;
  }
  app.parts.tabbar.render();
  return tab;
};

/** Opens a tab scanning `path`; without a path, shows Home with its path field focused. */
app.newTab = async (path = '', activate = true) => {
  if (!path) {
    const home = app.home();
    if (app.tab === home) app.parts.start.focus();
    else await app.activate(home.id);
    return home;
  }
  const tab = app.addTab(activate);
  await app.scan(tab, path);
  return tab;
};

/** Opens one tab per path, activating the last one. */
app.openPaths = async (paths) => {
  for (const [i, p] of paths.entries()) await app.newTab(p, i === paths.length - 1);
};

app.closeTab = async (id) => {
  const i = app.tabs.findIndex((t) => t.id === id);
  if (i < 0 || app.tabs[i].home) return;
  const [tab] = app.tabs.splice(i, 1);
  scanHooks.delete(id);
  api.closeTab(id);
  app.map.forget(id);
  if (tab !== app.tab) return app.parts.tabbar.render();
  const next = app.tabs[Math.min(i, app.tabs.length - 1)];
  app.tab = null;
  await app.activate(next.id);
};

/** Moves a tab to `index` in the strip. */
app.moveTab = (id, index) => {
  const from = app.tabs.findIndex((t) => t.id === id);
  const to = Math.max(1, Math.min(index, app.tabs.length - 1));
  if (from < 1 || from === to) return;
  app.tabs.splice(to, 0, ...app.tabs.splice(from, 1));
  app.parts.tabbar.render();
};

/** Switches to the next (1) or previous (-1) tab. */
app.cycle = (dir) => {
  const i = app.tabs.indexOf(app.tab);
  app.activate(app.tabs[(i + dir + app.tabs.length) % app.tabs.length].id);
};

/** Scans a path in a tab, turning a start tab into a map tab. */
app.scan = async (tab, path) => {
  try {
    const st = await api.scan(tab.id, path);
    tab.mode = 'map';
    tab.path = st.path;
    tab.filterText = '';
    tab.filterError = '';
    app.parts.tabbar.update(tab);
    if (tab !== app.tab) return app.setStatus(st);
    app.parts.filter.set('', '');
    showMode();
    app.map.switchTo(tab.id);
    app.setStatus(st);
    app.map.refresh();
  } catch (e) {
    scanHooks.delete(tab.id);
    if (tab.mode === 'map') return app.parts.statusbar.flash(String(e));
    const home = app.home();
    home.startError = String(e);
    const active = tab === app.tab;
    await app.closeTab(tab.id);
    if (active) await app.activate(home.id);
    if (app.tab === home) app.parts.start.error(home.startError);
  }
};

/** Shows the hovered or selected path in the status bar. */
app.showPath = async () => {
  const tab = app.tab;
  const node = app.hovered ?? tab.status.selection;
  if (tab.mode !== 'map' || node == null) return app.parts.statusbar.setPath('');
  const d = await app.details(node).catch(() => null);
  const current = app.hovered ?? tab.status.selection;
  if (d && tab === app.tab && current === node) app.parts.statusbar.setPath(d.path);
};
