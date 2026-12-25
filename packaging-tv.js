(() => {
'use strict';

const overview = document.getElementById('productionOverview');
if (!overview) return;

const ENDPOINT = 'https://web-production-524d8.up.railway.app/api/packaging-tv';
const PHOTO_MANIFEST = './packaging-meal-photos.json';
const section = id => overview.querySelector(`[data-board="${id}"]`);
const logo = './packaging-logo.png';
const requestedDate = new URLSearchParams(window.location.search).get('date');
const layout = window.matchMedia('(orientation: landscape) and (min-width: 920px)');
const statusLabels = {
  queued: 'Queued',
  active: 'In progress',
  pack: 'Ready to pack',
  counted: 'Counted',
  synced: 'Synced to Shopify',
  moved: 'Moved',
  review: 'Check receipt row',
};
const timeET = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit' });
const dateLabel = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric' });

let board = null;
let photos = {};
let page = 0;
let paused = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
let refreshing = false;
let connectionLost = false;
let pageSize = 7;

function photoKey(name) {
  return name.toLowerCase().replace(/^the\s+/, '').replace(/[^a-z0-9]/g, '');
}

function appendTime(el, label, value) {
  if (!value) return;
  const item = document.createElement('span');
  item.textContent = label + ' ' + value.replace(/(:\d\d):\d\d/, '$1');
  el.appendChild(item);
}

function mealCard(row) {
  const card = section('meal-card').content.firstElementChild.cloneNode(true);
  card.dataset.status = row.status;
  const img = card.querySelector('img');
  const matched = photos[photoKey(row.name)];
  img.src = matched || logo;
  img.classList.toggle('logo', !matched);
  img.addEventListener('error', () => {
    img.src = logo;
    img.classList.add('logo');
  }, { once: true });
  card.querySelector('h4').textContent = row.name;
  card.querySelector('.station').textContent = row.station ? 'Station ' + row.station : 'Station unassigned';
  if (row.carryover) {
    const lot = card.querySelector('.lot');
    lot.hidden = false;
    lot.textContent = row.expires
      ? 'Carryover · exp ' + new Date(row.expires + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' })
      : 'Carryover';
  }
  const pill = card.querySelector('.pill');
  pill.querySelector('b').textContent = '×' + row.batches;
  pill.querySelector('span').textContent = row.verified ? 'Awaiting Shopify' : statusLabels[row.status];
  pill.setAttribute('aria-label', row.batches + ' batches, ' + pill.querySelector('span').textContent);
  const times = card.querySelector('.times');
  appendTime(times, 'Started', row.started);
  appendTime(times, 'Prep done', row.finished);
  appendTime(times, 'Shopify', row.synced?.replace(/^\w+\s+\d{1,2},\s+/, ''));
  if (row.units !== null) appendTime(times, '', row.units.toLocaleString('en-US') + ' units');
  if (!times.childElementCount) times.hidden = true;
  return card;
}

function setConnection(text, level) {
  const el = section('connection');
  el.textContent = text;
  el.dataset.level = level || '';
}

function calculatePageSize() {
  const boardElement = section('board');
  if (!boardElement.getClientRects().length) return;
  const top = boardElement.getBoundingClientRect().top + window.scrollY;
  const footer = section('footer').getBoundingClientRect().height;
  const padding = parseFloat(getComputedStyle(overview).paddingBottom);
  const gap = parseFloat(getComputedStyle(boardElement).rowGap) || 0;
  const available = window.innerHeight - top - footer - padding - 14;
  const cardHeight = layout.matches ? 79 : Math.min(136, Math.max(74, window.innerHeight * .07));
  pageSize = Math.max(2, Math.floor((available + gap) / (cardHeight + gap))) * (layout.matches ? 2 : 1);
}

function render() {
  const rows = board?.rows || [];
  const planned = rows.reduce((sum, row) => sum + row.batches, 0);
  const synced = rows.filter(row => row.status === 'synced').reduce((sum, row) => sum + row.batches, 0);
  const counted = rows.filter(row => row.status === 'counted').reduce((sum, row) => sum + row.batches, synced);
  section('planned').textContent = board ? planned.toLocaleString('en-US') : '—';
  section('counted').textContent = board ? counted.toLocaleString('en-US') : '—';
  section('synced').textContent = board ? synced.toLocaleString('en-US') : '—';
  section('date').textContent = board ? dateLabel.format(new Date(board.date + 'T12:00:00Z')) : '';
  section('refreshed').textContent = board ? 'Updated ' + timeET.format(new Date(board.updatedAt)) : '';

  calculatePageSize();
  const pages = Math.max(1, Math.ceil(rows.length / pageSize));
  page = (page + pages) % pages;
  section('controls').hidden = pages < 2;
  section('pause').textContent = paused ? 'Play' : 'Pause';
  section('pause').setAttribute('aria-label', paused ? 'Resume automatic paging' : 'Pause automatic paging');
  section('pause').setAttribute('aria-pressed', String(paused));
  section('page-label').textContent = rows.length ? 'Page ' + (page + 1) + ' of ' + pages + ' · ' + rows.length + ' lots' : '';

  const list = section('board');
  if (!rows.length) {
    const empty = document.createElement('div');
    empty.className = 'board-empty';
    empty.textContent = connectionLost ? 'Unable to read the packaging sheets. Retrying automatically.'
      : board?.state === 'closed' ? 'No packaging scheduled.'
      : board ? 'Waiting for the Station Assignment list.' : 'Loading the packaging list…';
    list.replaceChildren(empty);
    return;
  }
  const visible = rows.slice(page * pageSize, (page + 1) * pageSize);
  list.replaceChildren(...visible.map(mealCard));
}

async function refresh() {
  if (refreshing) return;
  refreshing = true;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 18000);
  try {
    const url = new URL(ENDPOINT);
    if (requestedDate) url.searchParams.set('date', requestedDate);
    const response = await fetch(url, { cache: 'no-store', signal: controller.signal });
    if (!response.ok) throw new Error('Unable to read packaging TV data');
    const result = await response.json();
    if (board?.date !== result.date) page = 0;
    result.rows.sort((a, b) => Number(a.station || 99) - Number(b.station || 99));
    board = result;
    connectionLost = false;
    if (result.state === 'ready') setConnection(requestedDate ? 'Date view' : 'Live', 'live');
    else if (result.state === 'inventory-unavailable') setConnection('Inventory Entry unavailable', 'warning');
    else setConnection(result.state === 'closed' ? 'Closed' : 'Awaiting list');
  } catch {
    connectionLost = true;
    setConnection(board ? 'Last update · reconnecting' : 'Reconnecting', 'warning');
  } finally {
    clearTimeout(timeout);
    refreshing = false;
    render();
  }
}

function advance(delta) {
  const pages = Math.max(1, Math.ceil((board?.rows.length || 0) / pageSize));
  page = (page + delta + pages) % pages;
  if (pages > 1) render();
}

section('previous').addEventListener('click', () => advance(-1));
section('next').addEventListener('click', () => advance(1));
section('pause').addEventListener('click', () => { paused = !paused; render(); });
window.addEventListener('resize', render);
window.addEventListener('online', refresh);
document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
setInterval(() => { if (!paused && overview.getClientRects().length) advance(1); }, 14000);
setInterval(refresh, 30000);
overview.addEventListener('refresh', refresh);
new ResizeObserver(() => {
  const previous = pageSize;
  calculatePageSize();
  if (previous !== pageSize) render();
}).observe(overview);

fetch(PHOTO_MANIFEST).then(response => response.ok ? response.json() : {}).then(result => {
  photos = result;
  if (board) render();
}).catch(() => {});
refresh();
})();
