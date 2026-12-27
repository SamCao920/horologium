'use strict';

const CATEGORY_META = Object.fromEntries(Object.entries(purposes).map(([label, color]) => [label, { label, color }]));
const el = id => document.getElementById(id);
let FIGURES = [];
let drawerOrigin;
let drawerList = [];
const action = el('action-dialog');
const drawer = el('detail-drawer-root');

const PROFESSIONS = [
  'All',
  'Writers',
  'Science & Medicine',
  'Philosophers',
  'Statesmen & Leaders',
  'Arts, Design & Music',
];

const CHRONOTYPES = ['All', 'Early Bird', 'Night Owl', 'Biphasic Sleeper'];

const HABITS = [
  'Daily Walker',
  'Napper',
  'Coffee Drinker',
  'Deep Work',
  'Early Riser',
  'Night Writer',
  'Tea Drinker',
  'Journaling',
  'Reading Ritual',
  'Physical Training',
  'Strict Schedule',
  'Cold Exposure',
];

const ERA_ORDER = {
  'Ancient': 1,
  'Renaissance & Enlightenment': 2,
  '19th Century': 3,
  'Early–Mid 20th Century': 4,
  'Contemporary': 5,
};

// =========================================================================
// APPLICATION STATE
// =========================================================================
const state = {
  searchQuery: '',
  selectedProfession: 'All',
  selectedChronotype: 'All',
  selectedTier: 'All',
  selectedHabits: new Set(),
  onlySaved: false,
  savedIds: new Set(),
  highlightedCategory: null,
  sortBy: 'name',
  compareIds: ['charles-darwin', 'maya-angelou', 'nikola-tesla'],
  workMode: 'all',
  userOverlayEnabled: false,
  userSchedule: {
    wake: '07:00',
    workStart: '09:00',
    workEnd: '17:00',
    sleep: '23:00',
    lunch: false, lunchStart: '12:30', lunchEnd: '13:15',
  },
  activeDetailId: null,
  activeView: 'atlas',
  statsScope: 'all',
  avgSubgroup: 'all',
};

function loadPersistedState() {
  try {
    const raw = localStorage.getItem('horologium_v2_state');
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed.savedIds)) {
      state.savedIds = new Set(cleanIds(parsed.savedIds, archive));
    }
    if (Array.isArray(parsed.compareIds)) {
      state.compareIds = cleanIds(parsed.compareIds, archive, 3);
    }
    if (parsed.workMode === 'craft') state.workMode = 'craft';
    if (parsed.userSchedule && typeof parsed.userSchedule === 'object') {
      state.userSchedule = { ...state.userSchedule, ...parsed.userSchedule };
    }
  } catch (_) {}
}

function persistState() {
  if (state.shared) syncRoute();
  try {
    localStorage.setItem('horologium_v2_state', JSON.stringify({
      savedIds: Array.from(state.savedIds),
      compareIds: state.compareIds,
      userSchedule: state.userSchedule,
      workMode: state.workMode,
    }));
  } catch (_) {}
}

function getCurrentHourFloat() {
  const now = new Date();
  return now.getHours() + now.getMinutes() / 60;
}

function updateLiveClockLabel() {
  const el = document.getElementById('live-clock-indicator');
  if (!el) return;
  const now = new Date();
  el.textContent = `NOW · ${formatHour(now.getHours() + now.getMinutes() / 60)}`;
}

// =========================================================================
// HELPERS
// =========================================================================

function formatRange(start, end) {
  const endStr = end === 24 ? '12:00 AM' : formatHour(end);
  return `${formatHour(start)} – ${endStr}`;
}

function evidenceKind(f) {
  if (f.exclusion) return 'Plan or satire';
  return reportedHours(f) ? 'Reported intervals' : 'Estimated day';
}

function coverage(f) {
  if (f.exclusion) return f.exclusion + ' · excluded from statistics';
  return formatDuration(reportedHours(f)) + ' of 24h reported';
}

function timing(b, f) {
  if (b.category === 'Unknown') return 'Activity unknown';
  if (f.exclusion) return f.exclusion;
  return b.reported ? 'Reported window' : 'Estimated timing';
}

function pattern(b) {
  return b.category === 'Unknown' ? 'gap-block' : b.reported ? '' : 'estimate';
}

function workLabel(t) {
  return t.Work ? formatDuration(t.Work) + ' work' : 'Craft time unresolved';
}

function sourceLink(f) {
  const { citation, locator, url } = f.source;
  return `${escapeHtml(citation)} · <a href="${escapeHtml(url)}" class="underline" target="_blank" rel="noopener noreferrer">${escapeHtml(locator)} ↗</a>`;
}

function blockLabel(b, f) {
  return [timing(b, f), b.purpose, ...(b.tags || [])].filter(Boolean).map(escapeHtml).join(' · ');
}

function period(f) {
  return f.period || f.era + ' · specific period unknown';
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function showToast(message, tone = 'dark') {
  const container = document.getElementById('toast-container');
  const el = document.createElement('div');
  const bg = tone === 'warn' ? 'bg-catWork text-white' : 'bg-ink text-paper';
  el.className = `${bg} pointer-events-auto font-mono text-[11px] px-4 py-2.5 border border-ink transition-all duration-200 opacity-0 translate-y-2`;
  el.textContent = message;
  container.appendChild(el);
  requestAnimationFrame(() => el.classList.remove('opacity-0', 'translate-y-2'));
  setTimeout(() => {
    el.classList.add('opacity-0', 'translate-y-2');
    setTimeout(() => el.remove(), 220);
  }, 2800);
}

const personalFields = {
  wake: 'user-wake', sleep: 'user-sleep', workStart: 'user-work-start', workEnd: 'user-work-end',
  lunch: 'user-lunch', lunchStart: 'user-lunch-start', lunchEnd: 'user-lunch-end'
};

function syncPersonalFields() {
  for (const [key, id] of Object.entries(personalFields)) {
    el(id)[key === 'lunch' ? 'checked' : 'value'] = state.userSchedule[key];
  }
}

function buildUserScheduleBlocks() {
  el('user-lunch-start').disabled = el('user-lunch-end').disabled = !state.userSchedule.lunch;
  const net = el('user-net');
  const button = el('export-user-ics-btn');
  try {
    const blocks = personalDay(state.userSchedule);
    net.textContent = 'Net work · ' + formatDuration(computeTotals(blocks).Work);
    net.classList.remove('text-catWork');
    button.disabled = false;
    return blocks;
  } catch (error) {
    net.textContent = error.message;
    net.classList.add('text-catWork');
    button.disabled = true;
    el('user-overlap-summary').textContent = '';
    return [];
  }
}

function computeCategoryOverlap(schedA, schedB, category) {
  let overlap = 0;
  for (const a of schedA) {
    if (a.category !== category) continue;
    for (const b of schedB) {
      if (b.category !== category) continue;
      const s = Math.max(a.start, b.start);
      const e = Math.min(a.end, b.end);
      if (e > s) overlap += (e - s);
    }
  }
  return overlap;
}

function promptAction(heading, fields, confirm, run) {
  el('action-heading').textContent = heading;
  el('action-fields').innerHTML = fields;
  el('action-confirm').textContent = confirm;
  el('action-form').onsubmit = event => {
    event.preventDefault();
    const data = new FormData(event.target);
    action.close();
    run(data);
  };
  action.showModal();
  action.scrollTop = 0;
  action.querySelector('input,select,button').focus();
}

function previewCalendar(f) {
  const blocks = calendarBlocks(f);
  if (!blocks.length) return;
  const d = new Date();
  d.setDate(d.getDate() + 1);
  const tomorrow = [d.getFullYear(), pad2(d.getMonth() + 1), pad2(d.getDate())].join('-');
  promptAction('Calendar · ' + f.name, `
    <label>First day<input type="date" name="date" min="1000-01-01" max="9998-12-31" required value="${tomorrow}"></label>
    <label>Repeat<select name="count">
      <option value="1">One day only</option>
      <option value="7">Daily for 7 days</option>
      <option value="30">Daily for 30 days</option>
    </select></label>
    <p>${blocks.length} events per day in local time. Overnight events split at midnight. Unknown and unscheduled time stays free.</p>
    <ol tabindex="0">${blocks.map(b => `<li><time>${formatRange(b.start, b.end)}</time>${escapeHtml(b.title)} · ${escapeHtml(b.category)}${f.source && f.id.indexOf('average-') !== 0 ? ' · ' + timing(b, f) : ''}</li>`).join('')}</ol>
    <p>${f.id === 'personal' ? 'Net work · ' + formatDuration(computeTotals(blocks).Work) : workLabel(computeTotals(blocks))}</p>`,
  'Download .ics', fields => {
    const content = generateICS(f, fields.get('date'), Number(fields.get('count')));
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([content], { type: 'text/calendar;charset=utf-8' }));
    a.download = f.id + '-routine.ics';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
}

function downloadFigureICS(id) {
  const f = FIGURES.find(f => f.id === id);
  if (f) previewCalendar(f);
}

function downloadUserICS() {
  previewCalendar({ name: 'My schedule', id: 'personal', schedule: buildUserScheduleBlocks() });
}

async function shareComparison() {
  const url = comparisonLink(location.href, state.compareIds, state.workMode);
  try {
    await navigator.clipboard.writeText(url);
    showToast('Copied comparison link. Your schedule stays private.');
  } catch {
    promptAction('Share comparison', `<label>Copy this link<input readonly value="${escapeHtml(url)}"></label>`, 'Done', () => {});
    action.querySelector('input').select();
  }
}

function getFilteredFigures() {
  const q = normalizeSearch(state.searchQuery);
  let list = FIGURES.filter(f => {
    if (state.selectedProfession !== 'All' && f.profession !== state.selectedProfession) return false;
    if (state.selectedChronotype !== 'All' && f.chronotype !== state.selectedChronotype) return false;
    if (state.selectedTier !== 'All' && evidenceKind(f) !== state.selectedTier) return false;
    if (state.onlySaved && !state.savedIds.has(f.id)) return false;
    for (const h of state.selectedHabits) {
      if (!f.habits.includes(h)) return false;
    }
    if (q) {
      const hay = normalizeSearch([f.name, f.profession, f.era, f.chronotype, f.bio, f.source.citation, ...f.habits].join(' '));
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  list = list.slice().sort((a, b) => {
    if (state.sortBy === 'name') return a.name.localeCompare(b.name);
    if (state.sortBy === 'deepWork') return computeTotals(b.schedule)['Work'] - computeTotals(a.schedule)['Work'];
    if (state.sortBy === 'sleep') return computeTotals(b.schedule)['Sleep'] - computeTotals(a.schedule)['Sleep'];
    if (state.sortBy === 'wake') return mainSleep(a).wake - mainSleep(b).wake;
    if (state.sortBy === 'era') return (ERA_ORDER[a.era] || 99) - (ERA_ORDER[b.era] || 99) || a.name.localeCompare(b.name);
    return 0;
  });

  return list;
}

// =========================================================================
// RENDER: TIMELINE INSPECTOR
// =========================================================================
function updateInspector(personName, block, fullSchedule) {
  const f = FIGURES.find(f => f.schedule === fullSchedule);
  el('timeline-inspector').innerHTML = `
    <p><strong>${escapeHtml(personName)}</strong> · ${formatRange(block.start, block.end)} · ${formatDuration(block.end - block.start)} · ${escapeHtml(block.title)}</p>
    <p>${escapeHtml(block.detail)}</p>
    ${f ? `<p class="w-full text-muted">${blockLabel(block, f)} · ${escapeHtml(period(f))} · ${sourceLink(f)}</p>` : ''}`;
}

function renderComparison() {
  const rowsEl = document.getElementById('comparison-rows');
  const emptyEl = document.getElementById('comparison-empty');
  const badgeEl = document.getElementById('compare-count-badge');
  const quickSelect = document.getElementById('quick-compare-select');

  badgeEl.textContent = `${state.compareIds.length} / 3`;

  const available = FIGURES
    .filter(f => !state.compareIds.includes(f.id))
    .sort((a, b) => a.name.localeCompare(b.name));
  quickSelect.innerHTML = `<option value="">+ Add figure…</option>` +
    available.map(f => `<option value="${escapeHtml(f.id)}">${escapeHtml(f.name)} · ${escapeHtml(f.profession)}</option>`).join('');
  if (state.compareIds.length === 3) quickSelect.options[0].textContent = 'Replace a figure…';
  el('share-compare').disabled = !state.compareIds.length;
  el('timeline-inspector').textContent = 'Select a time block to inspect its timing and source.';
  const userBlocks = state.userOverlayEnabled ? buildUserScheduleBlocks() : [];

  const selectedFigures = state.compareIds
    .map(id => FIGURES.find(f => f.id === id))
    .filter(Boolean);

  if (!selectedFigures.length && !userBlocks.length) {
    rowsEl.innerHTML = '';
    emptyEl.classList.remove('hidden');
  } else {
    emptyEl.classList.add('hidden');
    let html = '';

    for (const f of selectedFigures) {
      const totals = computeTotals(f.schedule);
      const segmentsHtml = f.schedule.map((b, idx) => {
        const widthPct = ((b.end - b.start) / 24) * 100;
        const meta = CATEGORY_META[b.category];
        const showLabel = widthPct >= 11;
        const dimCls = state.highlightedCategory && state.highlightedCategory !== b.category ? 'seg-dimmed' : '';
        return `
          <button
            type="button"
            data-inspect-person="${escapeHtml(f.id)}"
            data-inspect-idx="${idx}"
            class="timeline-segment ${pattern(b)} ${dimCls} relative h-full border-r border-pure/45 last:border-r-0 flex items-center justify-center overflow-hidden cursor-pointer"
            style="width:${widthPct}%; background-color:${meta.color};"
          title="${escapeHtml(f.name)} · ${formatRange(b.start, b.end)} · ${escapeHtml(b.title)} · ${timing(b, f)}"
          >
            ${showLabel ? `<span class="font-mono text-[9px] uppercase tracking-[0.08em] text-white/95 truncate px-1 pointer-events-none">${escapeHtml(b.category)}</span>` : ''}
          </button>
        `;
      }).join('');

      html += `
        <div class="py-3.5 grid grid-cols-1 md:grid-cols-[240px_1fr] gap-2.5 md:gap-6 items-center">
          <div class="flex items-center justify-between gap-2 min-w-0">
            <div class="min-w-0">
              <button type="button" data-open-detail="${escapeHtml(f.id)}" data-simple-event="open_figure" data-simple-event-discipline="${escapeHtml(f.profession)}" class="font-editorial text-lg font-normal text-ink hover:text-catWork transition-colors truncate block text-left">
                ${escapeHtml(f.name)}
              </button>
              <div class="font-mono text-[10px] uppercase tracking-[0.08em] text-muted mt-0.5">
            <span class="text-catWork">${workLabel(totals)}</span> · ${escapeHtml(coverage(f))}
              </div>
            </div>
            <div class="flex items-center gap-1 shrink-0">
              <button type="button" data-download-ics="${escapeHtml(f.id)}" title="Download .ics" aria-label="Download ${escapeHtml(f.name)} calendar" class="font-mono text-[10px] px-1.5 py-1 border border-transparent hover:border-rule text-subtle hover:text-ink transition-colors">
                ICS
              </button>
              <button type="button" data-remove-compare="${escapeHtml(f.id)}" title="Remove" aria-label="Remove ${escapeHtml(f.name)}" class="p-1 text-subtle hover:text-catWork transition-colors">
                <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="1.75" viewBox="0 0 24 24"><path d="M18 6 6 18M6 6l12 12" stroke-linecap="round"/></svg>
              </button>
            </div>
          </div>

          <div class="relative h-9 bg-paperAlt flex">
            ${segmentsHtml}
            <div class="pointer-events-none absolute inset-0 grid grid-cols-8">
              ${Array(8).fill('<div class="border-r border-white/20 last:border-r-0"></div>').join('')}
            </div>
            <div class="live-marker pointer-events-none absolute top-0 bottom-0 w-[1.5px] bg-catWork z-20" style="left:${(getCurrentHourFloat() / 24) * 100}%"></div>
          </div>
        </div>
      `;
    }

    if (userBlocks.length) {
      const userTotals = computeTotals(userBlocks);
      const userSegs = userBlocks.map((b, idx) => {
        const widthPct = ((b.end - b.start) / 24) * 100;
        const meta = CATEGORY_META[b.category];
        const showLabel = widthPct >= 11;
        const dimCls = state.highlightedCategory && state.highlightedCategory !== b.category ? 'seg-dimmed' : '';
        return `
          <button
            type="button"
            data-inspect-person="__user__"
            data-inspect-idx="${idx}"
            class="timeline-segment ${dimCls} relative h-full border-r border-pure/50 last:border-r-0 flex items-center justify-center overflow-hidden cursor-pointer"
            style="width:${widthPct}%; background-color:${meta.color};"
            title="Your Schedule · ${escapeHtml(formatRange(b.start, b.end))} · ${escapeHtml(b.title)}"
          >
            ${showLabel ? `<span class="font-mono text-[9px] uppercase tracking-[0.08em] text-white/95 truncate px-1 pointer-events-none">${escapeHtml(b.category)}</span>` : ''}
          </button>
        `;
      }).join('');

      html += `
        <div class="pt-4 pb-2 bg-paper/60 -mx-4 sm:-mx-6 px-4 sm:px-6 grid grid-cols-1 md:grid-cols-[240px_1fr] gap-2.5 md:gap-6 items-center">
          <div class="min-w-0">
            <div class="flex items-center gap-2">
              <span class="w-1.5 h-1.5 bg-catWork inline-block"></span>
              <span class="font-editorial text-lg font-medium text-ink">Your Schedule</span>
            </div>
            <div class="font-mono text-[10px] uppercase tracking-[0.08em] text-muted mt-0.5">
            ${formatDuration(userTotals.Work)} work · ${formatDuration(userTotals.Sleep)} sleep
            </div>
          </div>
          <div class="relative h-9 ring-1 ring-ink ring-offset-2 ring-offset-pure flex">
            ${userSegs}
            <div class="pointer-events-none absolute inset-0 grid grid-cols-8">
              ${Array(8).fill('<div class="border-r border-white/20 last:border-r-0"></div>').join('')}
            </div>
          </div>
        </div>
      `;

      const overlapEl = document.getElementById('user-overlap-summary');
      if (selectedFigures.length === 0) {
        overlapEl.innerHTML = `<span class="font-mono text-[11px]">Add historical figures to measure Work Hours &amp; Sleep overlap.</span>`;
      } else {
        overlapEl.innerHTML = selectedFigures.map(f => {
          const workOv = computeCategoryOverlap(userBlocks, f.schedule, 'Work');
          const sleepOv = computeCategoryOverlap(userBlocks, f.schedule, 'Sleep');
          return `<span class="font-mono text-[11px]">vs. <strong class="text-ink font-medium">${escapeHtml(f.name)}</strong>: <span class="text-catWork">${formatDuration(workOv)} work</span> / <span class="text-catSleep">${formatDuration(sleepOv)} sleep</span></span>`;
        }).join('');
      }
    }

    rowsEl.innerHTML = html;
  }

  const overlayBtn = document.getElementById('toggle-overlay-btn');
  const overlayControls = document.getElementById('user-overlay-controls');
  overlayBtn.setAttribute('aria-pressed', String(state.userOverlayEnabled));
  if (state.userOverlayEnabled) {
    overlayBtn.classList.add('bg-ink', 'text-paper');
    overlayBtn.classList.remove('bg-paper', 'text-ink');
    overlayControls.classList.remove('hidden');
  } else {
    overlayBtn.classList.remove('bg-ink', 'text-paper');
    overlayBtn.classList.add('bg-paper', 'text-ink');
    overlayControls.classList.add('hidden');
  }
}

// =========================================================================
// RENDER: FILTER BUTTONS
// =========================================================================
function renderFilters() {
  const profContainer = document.getElementById('profession-filters');
  profContainer.innerHTML = PROFESSIONS.map(prof => {
    const count = prof === 'All' ? FIGURES.length : FIGURES.filter(f => f.profession === prof).length;
    const active = state.selectedProfession === prof;
    const cls = active
      ? 'bg-ink text-paper border-ink'
      : 'bg-pure text-ink border-rule hover:border-ink';
    return `
      <button type="button" data-filter-profession="${escapeHtml(prof)}" class="font-mono text-[11px] uppercase tracking-[0.08em] px-3 py-1.5 border transition-colors ${cls}">
        ${escapeHtml(prof)} <span class="opacity-60 ml-1">${count}</span>
      </button>
    `;
  }).join('');

  const chronoContainer = document.getElementById('chronotype-filters');
  chronoContainer.innerHTML = CHRONOTYPES.map(ch => {
    const active = state.selectedChronotype === ch;
    const cls = active
      ? 'bg-catSleep text-white border-catSleep'
      : 'bg-transparent text-muted border-rule hover:border-ink hover:text-ink';
    return `
      <button type="button" data-filter-chronotype="${escapeHtml(ch)}" class="font-mono text-[11px] px-2.5 py-1 border transition-colors ${cls}">
        ${escapeHtml(ch === 'All' ? 'All' : ch)}
      </button>
    `;
  }).join('');

  const tierContainer = el('tier-filters');
  tierContainer.innerHTML = ['All', 'Reported intervals', 'Estimated day', 'Plan or satire'].map(t => {
    const active = state.selectedTier === t;
    const cls = active
      ? 'bg-ink text-paper border-ink'
      : 'bg-transparent text-muted border-rule hover:border-ink hover:text-ink';
    return `
      <button type="button" data-filter-tier="${escapeHtml(t)}" class="font-mono text-[11px] px-2.5 py-1 border transition-colors ${cls}">
        ${escapeHtml(t)}
      </button>
    `;
  }).join('');

  const habitContainer = document.getElementById('habit-filters');
  habitContainer.innerHTML = HABITS.map(h => {
    const active = state.selectedHabits.has(h);
    const cls = active
      ? 'bg-catWork text-white border-catWork'
      : 'bg-transparent text-muted border-rule hover:border-ink hover:text-ink';
    return `
      <button type="button" data-filter-habit="${escapeHtml(h)}" class="text-[11px] px-2.5 py-1 border transition-colors ${cls}">
        ${active ? '× ' : ''}${escapeHtml(h)}
      </button>
    `;
  }).join('');

  const hasActiveFilter =
    state.searchQuery.trim() !== '' ||
    state.selectedProfession !== 'All' ||
    state.selectedChronotype !== 'All' ||
    state.selectedTier !== 'All' ||
    state.selectedHabits.size > 0;
  const hasAny = hasActiveFilter || state.onlySaved || state.highlightedCategory !== null;
  document.getElementById('reset-filters-btn').classList.toggle('hidden', !hasAny);
  document.getElementById('search-clear-btn').classList.toggle('hidden', state.searchQuery === '');

  // Sync Saved toggle button
  const savedBtn = document.getElementById('toggle-saved-btn');
  document.getElementById('saved-count-badge').textContent = String(state.savedIds.size);
  savedBtn.setAttribute('aria-pressed', String(state.onlySaved));
  savedBtn.classList.toggle('bg-ink', state.onlySaved);
  savedBtn.classList.toggle('text-paper', state.onlySaved);
  savedBtn.classList.toggle('border-ink', state.onlySaved);
  savedBtn.classList.toggle('bg-pure', !state.onlySaved);
  savedBtn.classList.toggle('text-muted', !state.onlySaved);

  // Sync interactive legend highlight buttons
  document.querySelectorAll('.legend-btn').forEach(btn => {
    const cat = btn.dataset.highlightCat;
    const isActive = state.highlightedCategory === cat;
    btn.setAttribute('aria-pressed', String(isActive));
    btn.classList.toggle('border-ink', isActive);
    btn.classList.toggle('bg-pure', isActive);
    btn.classList.toggle('text-ink', isActive);
    btn.classList.toggle('border-transparent', !isActive);
  });
}

// =========================================================================
// RENDER: FEATURE 1 · HAIRLINE GALLERY DIRECTORY
// =========================================================================
function renderDirectory() {
  const filtered = getFilteredFigures();
  const grid = document.getElementById('directory-grid');
  const emptyEl = document.getElementById('directory-empty');

  document.getElementById('results-count').textContent = String(filtered.length);
  document.getElementById('results-total').textContent = String(FIGURES.length);

  if (filtered.length === 0) {
    grid.innerHTML = '';
    emptyEl.classList.remove('hidden');
    return;
  }

  emptyEl.classList.add('hidden');
  grid.innerHTML = filtered.map((f, index) => {
    const totals = computeTotals(f.schedule);
    const isCompared = state.compareIds.includes(f.id);
    const num = String(index + 1).padStart(3, '0');

    const isSaved = state.savedIds.has(f.id);
    const miniBar = f.schedule.map(b => {
      const w = ((b.end - b.start) / 24) * 100;
      const color = CATEGORY_META[b.category].color;
      const dimCls = state.highlightedCategory && state.highlightedCategory !== b.category ? 'seg-dimmed' : '';
      return `<div style="width:${w}%;background-color:${color};" class="h-full ${pattern(b)} ${dimCls} border-r border-paper/30 last:border-r-0 transition-opacity" title="${escapeHtml(formatRange(b.start, b.end))}: ${escapeHtml(b.title)}"></div>`;
    }).join('');

    const habitsLine = f.habits.slice(0, 3).map(h =>
      `<span class="font-mono text-[10px] text-muted">${escapeHtml(h)}</span>`
    ).join('<span class="text-rule">/</span>');

    const sourceHtml = sourceLink(f);

    const compareCls = isCompared
      ? 'bg-ink text-paper border-ink'
      : 'bg-transparent text-ink border-rule hover:border-ink';

    return `
      <article class="group border-r border-b border-rule bg-paper hover:bg-pure p-5 sm:p-6 flex flex-col justify-between transition-colors">
        <div>
          <!-- Micro Index Header -->
          <div class="flex items-center justify-between gap-2 font-mono text-[10px] uppercase tracking-[0.14em] text-subtle">
            <span>${num} &middot; ${escapeHtml(f.profession)}</span>
            <span>${escapeHtml(f.chronotype)}</span>
          </div>

          <!-- Serif Name & Lifespan -->
          <div class="mt-2.5 flex items-baseline justify-between gap-2">
            <button type="button" data-open-detail="${escapeHtml(f.id)}" data-simple-event="open_figure" data-simple-event-discipline="${escapeHtml(f.profession)}" class="font-editorial text-2xl font-normal tracking-[-0.015em] text-ink group-hover:text-catWork transition-colors text-left leading-tight">
              ${escapeHtml(f.name)}
            </button>
            <span class="font-mono text-[10px] text-subtle shrink-0">${escapeHtml(f.years)}</span>
          </div>

          <!-- Razor-Sharp 24h Ribbon -->
          <div class="mt-4 cursor-pointer" data-open-detail="${escapeHtml(f.id)}" data-simple-event="open_figure" data-simple-event-discipline="${escapeHtml(f.profession)}">
            <div class="h-2.5 w-full flex overflow-hidden">
              ${miniBar}
            </div>
            <div class="flex justify-between items-center font-mono text-[9px] text-subtle mt-1.5">
              <span>00</span>
              <span>06</span>
              <span>12</span>
              <span>18</span>
              <span>24</span>
            </div>
          </div>

          <!-- Bio -->
          <p class="mt-3 text-xs text-muted leading-relaxed line-clamp-2">${escapeHtml(f.bio)}</p>

          <!-- Habits & Work/Sleep Readout -->
          <div class="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1">
            ${habitsLine}
          <span class="ml-auto font-mono text-[10px] text-ink">${workLabel(totals)} · ${formatDuration(totals.Sleep)} sleep</span>
          </div>

          <!-- Schedule Source Citation -->
          <div class="mt-3.5 pt-3 border-t border-rule/70 text-[11px] leading-snug">
          <span class="font-mono text-[10px] text-muted block mb-1">${coverage(f)}</span>
            ${sourceHtml}
          </div>
        </div>

        <!-- Minimalist Action Bar -->
        <div class="mt-4 pt-3.5 border-t border-rule flex items-center justify-between gap-2">
          <button
            type="button"
            data-open-detail="${escapeHtml(f.id)}" data-simple-event="open_figure" data-simple-event-discipline="${escapeHtml(f.profession)}"
            class="font-mono text-[11px] uppercase tracking-[0.12em] text-ink hover:text-catWork transition-colors"
          >
            Inspect &rarr;
          </button>

          <div class="flex items-center gap-1.5">
            <button
              type="button"
              data-toggle-save="${escapeHtml(f.id)}"
              title="${isSaved ? 'Remove bookmark' : 'Save routine'}"
              aria-label="${isSaved ? 'Remove bookmark' : 'Save routine'}"
              class="font-mono text-xs px-2 py-1 border transition-colors ${isSaved ? 'border-catLeisure text-catLeisure bg-catLeisure/10' : 'border-rule text-subtle hover:border-ink hover:text-ink'}"
            >
              ${isSaved ? '★' : '☆'}
            </button>
            <button
              type="button"
              data-download-ics="${escapeHtml(f.id)}"
              title="Calendar (.ics)"
              class="font-mono text-[10px] uppercase tracking-[0.1em] px-2 py-1 border border-rule text-muted hover:border-ink hover:text-ink transition-colors"
            >
              .ICS
            </button>
            <button
              type="button"
              data-toggle-compare="${escapeHtml(f.id)}"
              class="font-mono text-[10px] uppercase tracking-[0.1em] px-2.5 py-1 border transition-colors ${compareCls}"
            >
              ${isCompared ? '✓ Stacked' : '+ Compare'}
            </button>
          </div>
        </div>
      </article>
    `;
  }).join('');
}

// =========================================================================
// RENDER: FEATURE 3 · DETAIL DRAWER
// =========================================================================
function openDetailDrawer(figureId, opener) {
  const f = FIGURES.find(p => p.id === figureId);
  if (!f) return;
  const opening = !drawer.open;
  if (opening) {
    const area = opener?.closest('#comparison-rows,#directory-grid,#stats-view');
    drawerOrigin = { opener, area, id: figureId };
    if (area?.id === 'comparison-rows') drawerList = state.compareIds.map(id => FIGURES.find(p => p.id === id));
    else if (state.activeView === 'stats') drawerList = getScopedFigures();
    else drawerList = getFilteredFigures();
    if (!drawerList.includes(f)) drawerList = FIGURES;
  }
  if (state.activeDetailId !== figureId) el('drawer-body').scrollTop = 0;
  state.activeDetailId = figureId;
  syncRoute();

  const root = document.getElementById('detail-drawer-root');
  const backdrop = document.getElementById('drawer-backdrop');
  const panel = document.getElementById('drawer-panel');

  document.getElementById('drawer-eyebrow').textContent = `${f.profession}  /  ${f.era}`;
  document.getElementById('drawer-title').textContent = f.name;
  document.getElementById('drawer-years').textContent = `${f.years}  ·  ${f.chronotype}`;

  const totals = computeTotals(f.schedule);
  const isCompared = state.compareIds.includes(f.id);

  const barHtml = f.schedule.map(b => {
    const w = ((b.end - b.start) / 24) * 100;
    const color = CATEGORY_META[b.category].color;
    return `<div style="width:${w}%;background-color:${color};" class="h-full ${pattern(b)} border-r border-paper/40 last:border-r-0" title="${escapeHtml(formatRange(b.start, b.end))} · ${escapeHtml(b.title)}"></div>`;
  }).join('');

  const summaryCells = Object.keys(purposes).filter(cat => totals[cat]).map(cat => {
    const hrs = totals[cat];
    const pct = Math.round((hrs / 24) * 100);
    const color = CATEGORY_META[cat].color;
    return `
      <div class="p-3 bg-pure">
        <div class="flex items-center gap-1.5 font-mono text-[9px] uppercase tracking-[0.12em] text-subtle">
          <span class="w-2 h-2 inline-block" style="background-color:${color}"></span>
          <span>${cat === 'Work' ? 'Work Hrs' : cat}</span>
        </div>
        <div class="mt-1.5 font-editorial text-xl text-ink">${formatDuration(hrs)} <span class="font-mono text-[10px] text-subtle">${pct}%</span></div>
      </div>
    `;
  }).join('');

  const hourlyRows = f.schedule.map(b => {
    const color = CATEGORY_META[b.category].color;
    const dur = formatDuration(b.end - b.start);
    return `
      <li class="py-3.5 flex gap-3.5 items-start">
        <span class="w-2 h-2 mt-1.5 shrink-0" style="background-color:${color}"></span>
        <div class="min-w-0 flex-1">
          <div class="flex flex-wrap items-baseline justify-between gap-2">
            <span class="font-mono text-xs text-ink">${escapeHtml(formatRange(b.start, b.end))}</span>
            <span class="font-mono text-[10px] text-muted">${blockLabel(b, f)} · ${dur}</span>
          </div>
          <p class="font-editorial text-lg text-ink leading-snug mt-0.5">${escapeHtml(b.title)}</p>
          <p class="text-xs text-muted mt-0.5 leading-relaxed">${escapeHtml(b.detail)}</p>
        </div>
      </li>
    `;
  }).join('');

  const habitsHtml = f.habits.map(h =>
    `<span class="font-mono text-[10px] uppercase tracking-[0.08em] px-2 py-1 border border-rule bg-pure text-ink">${escapeHtml(h)}</span>`
  ).join('');

  const sourceBlockHtml = sourceLink(f);

  document.getElementById('drawer-body').innerHTML = `
    <!-- Actions -->
    <div class="flex flex-wrap items-center gap-2.5">
      <button
        type="button"
        data-download-ics="${escapeHtml(f.id)}"
        class="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 font-mono text-[11px] uppercase tracking-[0.12em] px-4 py-2.5 bg-ink text-paper hover:bg-catWork transition-colors"
      >
        <span>Calendar (.ics)</span>
      </button>
      <button
        type="button"
        data-toggle-compare="${escapeHtml(f.id)}"
        id="drawer-compare-btn"
        class="flex-1 sm:flex-none inline-flex items-center justify-center font-mono text-[11px] uppercase tracking-[0.12em] px-4 py-2.5 border transition-colors ${isCompared ? 'bg-catWork text-white border-catWork' : 'bg-pure text-ink border-ink hover:bg-ink hover:text-paper'}"
      >
        ${isCompared ? 'Remove' : '+ Compare'}
      </button>
      <button
        type="button"
        data-toggle-save="${escapeHtml(f.id)}"
        class="inline-flex items-center justify-center font-mono text-[11px] uppercase tracking-[0.1em] px-3 py-2.5 border transition-colors ${state.savedIds.has(f.id) ? 'border-catLeisure text-catLeisure bg-catLeisure/10' : 'border-rule bg-pure text-muted hover:border-ink hover:text-ink'}"
      >
        ${state.savedIds.has(f.id) ? '★ Saved' : '☆ Save'}
      </button>
    </div>

    <!-- Portrait & Bio -->
    <div class="flex gap-4 items-start">
      <div id="drawer-portrait-wrap" class="w-20 h-28 sm:w-32 sm:h-40 shrink-0 border border-ink bg-pure relative overflow-hidden flex flex-col items-center justify-center text-center select-none">
        <span class="font-editorial text-3xl text-ink tracking-tight">${escapeHtml(getInitials(f.name))}</span>
        <span class="font-mono text-[9px] uppercase tracking-[0.14em] text-subtle mt-1">${escapeHtml(f.years)}</span>
      </div>
      <div class="space-y-3 min-w-0 flex-1">
        <p class="text-sm text-ink leading-relaxed">${escapeHtml(f.bio)}</p>
        <div class="flex flex-wrap gap-1.5">${habitsHtml}</div>
        <p id="drawer-portrait-credit" class="hidden font-mono text-[9px] uppercase tracking-[0.12em] text-subtle"></p>
      </div>
    </div>

    <p class="text-sm">${escapeHtml(period(f))} · ${coverage(f)} · ${workLabel(totals)}</p>
    <div class="space-y-3">
      <h3 class="font-mono text-[10px] uppercase tracking-[0.12em]">24 hours · solid for reported times, hatched for estimates</h3>
      <div>
        <div class="h-5 w-full flex overflow-hidden">
          ${barHtml}
        </div>
        <div class="flex justify-between font-mono text-[10px] text-subtle mt-1.5">
          <span>00</span><span>06</span><span>12</span><span>18</span><span>24</span>
        </div>
      </div>
      <div class="grid grid-cols-2 sm:grid-cols-5 gap-px bg-rule border border-rule">
        ${summaryCells}
      </div>
    </div>

    ${f.quoteStatus === 'verified' ? `
      <blockquote class="pl-5 border-l-2 border-catWork py-1">
        <p class="font-editorial italic text-xl">“${escapeHtml(f.quote)}”</p>
        <footer class="mt-2 text-xs text-muted">${escapeHtml(f.name)}, ${escapeHtml(f.quoteSource)}</footer>
      </blockquote>` : f.quoteStatus === 'paraphrase' ? `<p>Paraphrase · ${escapeHtml(f.quote)} (${escapeHtml(f.quoteSource)})</p>` : ''}

    <!-- Historical Context -->
    <div class="space-y-1.5">
      <h3 class="font-mono text-[10px] uppercase tracking-[0.18em] text-subtle">Historical Context</h3>
      <p class="text-sm text-muted leading-relaxed">${escapeHtml(f.context)}</p>
    </div>

    <!-- Dedicated Schedule Source Citation -->
    <div class="p-4 bg-pure border border-rule space-y-1.5">
      <div class="flex items-center justify-between gap-2">
        <span class="font-mono text-xs text-catWork">References · ${evidenceKind(f)}</span>
      </div>
      ${sourceBlockHtml}
      <p class="text-[11px] text-muted pt-1.5 border-t border-rule/70 leading-relaxed">
        ${f.exclusion ? 'This is an illustration of a written account, excluded from behavioral statistics.' :
          'Only the intervals labeled “Reported window” have checked timing. Other references are reading leads. The schedule estimates the remaining hours except where marked unknown.'}
      </p>
    </div>

    <div class="space-y-2 pb-6">
      <h3 class="font-mono text-[11px] uppercase tracking-[0.12em] pb-2 border-b border-ink">Reconstructed day</h3>
      <ul class="divide-y divide-rule">
        ${hourlyRows}
      </ul>
    </div>
  `;

  if (opening) {
    root.showModal();
    document.body.classList.add('overflow-hidden');
    backdrop.classList.remove('opacity-0');
    panel.classList.remove('translate-x-full');
    el('drawer-close-btn').focus();
  } else if (!root.contains(document.activeElement)) {
    el('drawer-close-btn').focus();
  }
  loadPortraitIntoDrawer(f);
}

function closeDetailDrawer() {
  if (!drawer.open) return;
  drawer.close();
  document.body.classList.remove('overflow-hidden');
  state.activeDetailId = null;
  syncRoute();
  const { opener, area, id } = drawerOrigin;
  const target = opener?.isConnected ? opener : area?.querySelector(`[data-open-detail="${id}"]`);
  (target || el('nav-' + state.activeView + '-btn')).focus({ preventScroll: true });
}

// =========================================================================
// STATE MUTATIONS
// =========================================================================
function toggleCompare(figureId) {
  const idx = state.compareIds.indexOf(figureId);
  const fig = FIGURES.find(f => f.id === figureId);
  if (idx >= 0) {
    state.compareIds.splice(idx, 1);
    if (fig) showToast(`Removed ${fig.name} from timeline.`);
  } else {
    if (state.compareIds.length >= 3) {
      const options = state.compareIds.map(id => {
        const name = FIGURES.find(p => p.id === id).name;
        return `<option value="${escapeHtml(id)}">${escapeHtml(name)}</option>`;
      });
      promptAction('Add ' + fig.name, `<label>Replace<select name="replace">${options.join('')}</select></label>`, 'Replace', data => {
        state.compareIds[state.compareIds.indexOf(data.get('replace'))] = figureId;
        persistState();
        renderComparison();
        renderDirectory();
        if (drawer.open) openDetailDrawer(figureId);
      });
      return;
    }
    state.compareIds.push(figureId);
    if (fig) showToast(`Stacked ${fig.name} onto timeline.`);
  }
  persistState();
  renderComparison();
  renderDirectory();
  if (state.activeDetailId === figureId) openDetailDrawer(figureId);
}

function toggleSave(figureId) {
  const fig = FIGURES.find(f => f.id === figureId);
  if (state.savedIds.has(figureId)) {
    state.savedIds.delete(figureId);
    if (fig) showToast(`Removed ${fig.name} from saved.`);
  } else {
    state.savedIds.add(figureId);
    if (fig) showToast(`Saved ${fig.name}.`);
  }
  persistState();
  renderFilters();
  renderDirectory();
  if (state.activeDetailId === figureId) openDetailDrawer(figureId);
}

function stepDrawer(delta) {
  if (!state.activeDetailId) return;
  const list = drawerList;
  const idx = list.findIndex(f => f.id === state.activeDetailId);
  if (idx < 0 || list.length === 0) return;
  const nextIdx = (idx + delta + list.length) % list.length;
  openDetailDrawer(list[nextIdx].id);
}

function shuffleThreeContrasting() {
  const pick = arr => arr[Math.floor(Math.random() * arr.length)];
  const early = FIGURES.filter(f => f.chronotype === 'Early Bird');
  const owl = FIGURES.filter(f => f.chronotype === 'Night Owl');
  const bi = FIGURES.filter(f => f.chronotype === 'Biphasic Sleeper');
  state.compareIds = [pick(early).id, pick(owl).id, pick(bi).id];
  persistState();
  renderComparison();
  renderDirectory();
  showToast('Stacked 3 contrasting chronotypes.');
}

function applyCuratedTrio(key) {
  const map = {
    iconic: ['charles-darwin', 'maya-angelou', 'nikola-tesla'],
    dawn: ['haruki-murakami', 'anthony-trollope', 'octavia-butler'],
    owls: ['marcel-proust', 'franz-kafka', 'glenn-gould'],
    biphasic: ['honore-de-balzac', 'winston-churchill', 'thomas-hobbes'],
  };
  if (map[key]) {
    state.compareIds = map[key].filter(id => FIGURES.some(f => f.id === id));
    persistState();
    renderComparison();
    renderDirectory();
  }
}

function resetAllFilters() {
  state.searchQuery = '';
  state.selectedProfession = 'All';
  state.selectedChronotype = 'All';
  state.selectedTier = 'All';
  state.selectedHabits.clear();
  state.onlySaved = false;
  state.highlightedCategory = null;
  document.getElementById('search-input').value = '';
  renderFilters();
  renderComparison();
  renderDirectory();
}

// =========================================================================
// INITIALIZATION & EVENT DELEGATION
// =========================================================================
// =========================================================================
// PORTRAIT LOADER (Wikipedia Public REST API + Editorial Monogram Fallback)
// =========================================================================
const WIKI_TITLE_OVERRIDES = {
  'francis-bacon-painter': 'Francis Bacon (artist)',
  'isak-dinesen': 'Karen Blixen',
  'marisol-escobar': 'Marisol Escobar',
  'seneca': 'Seneca the Younger',
  'duke-of-wellington': 'Arthur Wellesley, 1st Duke of Wellington',
  'bf-skinner': 'B. F. Skinner',
  'eo-wilson': 'E. O. Wilson',
  'eb-white': 'E. B. White',
  'wh-auden': 'W. H. Auden',
  'wb-yeats': 'W. B. Yeats',
  'pg-wodehouse': 'P. G. Wodehouse',
  'somerset-maugham': 'W. Somerset Maugham',
  'f-scott-fitzgerald': 'F. Scott Fitzgerald',
  'octavia-butler': 'Octavia E. Butler',
  'stonewall-jackson': 'Stonewall Jackson',
  'george-c-marshall': 'George C. Marshall',
  'george-s-patton': 'George S. Patton',
  'ulysses-s-grant': 'Ulysses S. Grant',
  'dwight-eisenhower': 'Dwight D. Eisenhower',
  'chester-nimitz': 'Chester W. Nimitz',
  'john-pershing': 'John J. Pershing',
  'robert-e-lee': 'Robert E. Lee',
  'pyotr-tchaikovsky': 'Pyotr Ilyich Tchaikovsky',
  'mason-currey': 'Mason Currey',
  'jrr-tolkien': 'J. R. R. Tolkien',
  'cs-lewis': 'C. S. Lewis',
  'gh-hardy': 'G. H. Hardy',
  'ursula-k-le-guin': 'Ursula K. Le Guin',
};
const portraitCache = new Map();

function getInitials(name) {
  const parts = String(name).trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

async function loadPortraitIntoDrawer(figure) {
  const wrap = document.getElementById('drawer-portrait-wrap');
  const credit = document.getElementById('drawer-portrait-credit');
  if (!wrap) return;

  const renderImg = (imgUrl, pageUrl) => {
    if (state.activeDetailId !== figure.id) return;
    const img = document.createElement('img');
    img.src = imgUrl;
    img.alt = figure.name;
    img.className = 'w-full h-full object-cover object-top grayscale-[25%] contrast-[1.04] hover:grayscale-0 transition-all duration-300';
    img.onload = () => {
      if (state.activeDetailId !== figure.id) return;
      wrap.innerHTML = '';
      wrap.appendChild(img);
      if (credit) {
        credit.innerHTML = pageUrl
          ? `Portrait via <a href="${escapeHtml(pageUrl)}" target="_blank" rel="noopener noreferrer" class="underline hover:text-ink">Wikipedia &nearr;</a>`
          : 'Portrait via Wikipedia';
        credit.classList.remove('hidden');
      }
    };
  };

  if (portraitCache.has(figure.id)) {
    const cached = portraitCache.get(figure.id);
    if (cached && cached.imgUrl) renderImg(cached.imgUrl, cached.pageUrl);
    return;
  }

  const wikiTitle = WIKI_TITLE_OVERRIDES[figure.id] || figure.name;
  try {
    const res = await fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(wikiTitle)}`);
    if (!res.ok) {
      portraitCache.set(figure.id, null);
      return;
    }
    const data = await res.json();
    const imgUrl = (data.thumbnail && data.thumbnail.source) || (data.originalimage && data.originalimage.source) || null;
    const pageUrl = (data.content_urls && data.content_urls.desktop && data.content_urls.desktop.page) || null;
    portraitCache.set(figure.id, imgUrl ? { imgUrl, pageUrl } : null);
    if (imgUrl) renderImg(imgUrl, pageUrl);
  } catch (_) {
    portraitCache.set(figure.id, null);
  }
}

// =========================================================================
// VIEW SWITCHER (ATLAS <-> STATISTICS) & COMPREHENSIVE STATS ENGINE
// =========================================================================
const statsCharts = {};

function switchView(view) {
  state.activeView = view === 'stats' ? 'stats' : 'atlas';
  const atlasEl = document.getElementById('atlas-view');
  const statsEl = document.getElementById('stats-view');
  const activeCls = 'font-mono text-[11px] uppercase tracking-[0.14em] px-2.5 py-1 bg-ink text-paper border border-ink transition-colors';
  const idleCls = 'font-mono text-[11px] uppercase tracking-[0.14em] px-2.5 py-1 bg-transparent text-muted border border-transparent hover:border-rule hover:text-ink transition-colors';

  atlasEl.classList.toggle('hidden', state.activeView !== 'atlas');
  statsEl.classList.toggle('hidden', state.activeView !== 'stats');

  document.getElementById('nav-atlas-btn').className = state.activeView === 'atlas' ? activeCls : idleCls;
  document.getElementById('nav-stats-btn').className = state.activeView === 'stats' ? activeCls : idleCls;

  syncRoute();
  if (state.activeView === 'stats') renderStatisticsView();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function calcPercentile(sortedArr, p) {
  if (!sortedArr.length) return 0;
  const idx = (p / 100) * (sortedArr.length - 1);
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sortedArr[lo];
  return sortedArr[lo] + (sortedArr[hi] - sortedArr[lo]) * (idx - lo);
}


function calcPearson(xs, ys) {
  const n = xs.length;
  if (n < 2) return 0;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let num = 0, dx = 0, dy = 0;
  for (let i = 0; i < n; i++) {
    const a = xs[i] - mx;
    const b = ys[i] - my;
    num += a * b;
    dx += a * a;
    dy += b * b;
  }
  const denom = Math.sqrt(dx * dy);
  return denom === 0 ? 0 : num / denom;
}

function destroyChart(key) {
  if (statsCharts[key]) {
    statsCharts[key].destroy();
    delete statsCharts[key];
  }
}

function getAverageSubgroupFigures(scoped) {
  const sel = state.avgSubgroup || 'all';
  if (sel === 'all') return { label: 'Everyone', list: scoped };
  const [kind, val] = sel.split(':');
  if (kind === 'prof') return { label: val, list: scoped.filter(f => f.profession === val) };
  if (kind === 'chrono') return { label: val + 's', list: scoped.filter(f => f.chronotype === val) };
  if (kind === 'era') return { label: val, list: scoped.filter(f => f.era === val) };
  if (kind === 'habit') return { label: val + 's', list: scoped.filter(f => f.habits.includes(val)) };
  return { label: 'Everyone', list: scoped };
}

function buildCompositeSchedule(list) {
  if (!list.length) return [];
  const cats = Object.keys(purposes);
  const slots = [];
  for (let i = 0; i < 48; i++) {
    const probe = i * 0.5 + 0.25;
    const counts = emptyTotals();
    for (const f of list) {
      const blk = f.schedule.find(b => b.start <= probe && b.end > probe);
      if (blk) counts[blk.category]++;
    }
    let bestCat = 'Leisure', bestCnt = -1;
    for (const c of cats) {
      if (counts[c] > bestCnt) { bestCnt = counts[c]; bestCat = c; }
    }
    slots.push({ cat: bestCat, pct: Math.round((bestCnt / list.length) * 100), counts });
  }
  // Collapse contiguous slots with same modal category
  const blocks = [];
  let curCat = slots[0].cat;
  let curStart = 0;
  let pctSum = slots[0].pct;
  let slotCnt = 1;
  for (let i = 1; i <= 48; i++) {
    if (i === 48 || slots[i].cat !== curCat) {
      const avgPct = Math.round(pctSum / slotCnt);
      const dispCat = curCat === 'Work' ? 'Work Hours' : curCat;
      blocks.push({
        start: curStart * 0.5,
        end: i * 0.5,
        category: curCat,
        pct: avgPct,
        title: `Modal ${dispCat}`,
        detail: `${avgPct}% of this subgroup is typically in ${dispCat} during this window.`,
      });
      if (i < 48) {
        curCat = slots[i].cat;
        curStart = i;
        pctSum = slots[i].pct;
        slotCnt = 1;
      }
    } else {
      pctSum += slots[i].pct;
      slotCnt++;
    }
  }
  return blocks;
}

let lastCompositeBlocks = [];
let lastCompositeLabel = 'Everyone';

function renderAverageSchedule(scoped) {
  const { label, list } = getAverageSubgroupFigures(scoped);
  lastCompositeLabel = label;
  const nEl = document.getElementById('avg-sched-n');
  const barEl = document.getElementById('avg-sched-bar');
  const metricsEl = document.getElementById('avg-sched-metrics');
  const inspEl = document.getElementById('avg-sched-inspector');
  if (!nEl || !barEl || !metricsEl) return;

  nEl.textContent = `n = ${list.length}`;
  el('export-avg-ics-btn').disabled = !list.length;
  inspEl.textContent = 'Select a block to inspect the most common activity.';
  if (!list.length) {
    lastCompositeBlocks = [];
    barEl.innerHTML = `<div class="w-full h-full flex items-center justify-center font-mono text-xs text-muted">No figures in this subgroup under the current scope.</div>`;
    metricsEl.innerHTML = '';
    return;
  }

  const blocks = buildCompositeSchedule(list);
  lastCompositeBlocks = blocks;

  barEl.innerHTML = blocks.map((b, idx) => {
    const w = ((b.end - b.start) / 24) * 100;
    const color = CATEGORY_META[b.category].color;
    const disp = b.category;
    const showLabel = w >= 10;
    return `
      <button
        type="button"
        data-avg-idx="${idx}"
        class="timeline-segment relative h-full border-r border-pure/45 last:border-r-0 flex flex-col items-center justify-center overflow-hidden cursor-pointer"
        style="width:${w}%; background-color:${color};"
        title="${escapeHtml(formatRange(b.start, b.end))} · ${escapeHtml(disp)} (${b.pct}%)"
      >
        ${showLabel ? `<span class="font-mono text-[9px] uppercase tracking-[0.08em] text-white/95 truncate px-1 pointer-events-none">${escapeHtml(disp)}</span>` : ''}
        ${w >= 14 ? `<span class="font-mono text-[8px] text-white/75 pointer-events-none">${b.pct}%</span>` : ''}
      </button>
    `;
  }).join('') + `<div class="pointer-events-none absolute inset-0 grid grid-cols-8">${Array(8).fill('<div class="border-r border-white/20 last:border-r-0"></div>').join('')}</div>`;

  const metrics = list.map(analyzeFigureMetrics);
  const medWake = calcStats(metrics.map(m => m.wake)).median;
  const medBed = medianBedtime(metrics.map(m => m.bedtime));
  const meanWork = calcStats(metrics.map(m => m.work)).mean;
  const meanSleep = calcStats(metrics.map(m => m.sleep)).mean;
  const meanEx = calcStats(metrics.map(m => m.exercise)).mean;

  metricsEl.innerHTML = [
    { k: 'Median Wake', v: formatHour(medWake), cls: 'text-ink' },
    { k: 'Median Bedtime', v: formatHour(medBed), cls: 'text-catSleep' },
    { k: 'Mean Work Hrs', v: `${meanWork.toFixed(1)}h`, cls: 'text-catWork' },
    { k: 'Mean Sleep', v: `${meanSleep.toFixed(1)}h`, cls: 'text-catSleep' },
    { k: 'Mean Exercise', v: `${meanEx.toFixed(1)}h`, cls: 'text-catExercise' },
  ].map(m => `
    <div class="bg-paper p-3.5">
      <div class="font-mono text-[9px] uppercase tracking-[0.14em] text-subtle">${m.k}</div>
      <div class="font-editorial text-xl sm:text-2xl ${m.cls} mt-1">${m.v}</div>
    </div>
  `).join('');

  if (inspEl) {
    inspEl.textContent = `Showing composite modal schedule for ${label} (n=${list.length}). Hover or click any block above to inspect.`;
  }
}

function downloadCompositeICS() {
  if (!lastCompositeBlocks.length) return;
  const slug = lastCompositeLabel.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const obj = {
    id: `average-${slug}`,
    name: `Average ${lastCompositeLabel}`,
    profession: 'Composite Schedule',
    era: 'Horologium Archive',
    source: { citation: `Horologium Modal Average (${lastCompositeLabel})`, url: null },
    schedule: lastCompositeBlocks,
  };
  previewCalendar(obj);
}

function getScopedFigures() {
  return byScope(FIGURES, state.statsScope);
}

function describeWork(metrics) {
  return ['Writers', 'Science & Medicine'].map(name => {
    const group = metrics.filter(x => x.profession === name);
    if (!group.length) return '';
    const stats = workSummary(group);
    return `<p><strong>${escapeHtml(name)}</strong> (n = ${stats.people}) · ${formatDuration(stats.daily)} per day · ${formatDuration(stats.longest)} longest session · ${formatDuration(stats.pooled)} per session (${stats.sessions} sessions).</p>`;
  }).join('');
}

function profileButton(f) {
  return `<button type="button" class="block text-left font-editorial text-xl underline hover:text-catWork" data-open-detail="${escapeHtml(f.id)}">${escapeHtml(f.name)}</button>`;
}

function renderStatisticsView() {
  const scoped = getScopedFigures();
  const N = scoped.length || 1;
  document.getElementById('stats-sample-n').textContent = String(scoped.length);

  // Sync scope button styles
  document.querySelectorAll('.stats-scope-btn').forEach(btn => {
    const active = btn.dataset.statsScope === state.statsScope;
    btn.setAttribute('aria-pressed', String(active));
    btn.classList.toggle('bg-ink', active);
    btn.classList.toggle('text-paper', active);
    btn.classList.toggle('border-ink', active);
    btn.classList.toggle('bg-paper', !active);
    btn.classList.toggle('text-ink', !active);
    btn.classList.toggle('border-rule', !active);
  });

  const reported = state.statsScope === 'reported';
  el('scope-heading').textContent = scoped.length;
  el('scope-prefix').textContent = reported ? 'Reported intervals for ' : 'The anatomy of ';
  el('scope-unit').textContent = reported ? ' people.' : ' days.';
  el('scope-note').textContent = reported
    ? 'Only intervals with reported timing are shown. No complete day has full reported coverage, so daily comparisons are hidden.'
    : 'Daily estimates exclude plans, satire, unknown intervals and days without separable work in the selected mode. ' +
      (state.statsScope === 'clocked' ? 'Original selection retains the archive’s former “Time-Anchored” group for comparison. ' : '');
  el('reported-list').classList.toggle('hidden', !reported);
  el('modeled-stats').classList.toggle('hidden', reported);
  if (reported) {
    el('reported-list').innerHTML = scoped.map(f => `
      <article class="bg-pure p-5 border border-rule space-y-2">${profileButton(f)}
        <p class="text-sm">${escapeHtml(period(f))} · ${coverage(f)}</p>
        <ul>${f.schedule.filter(b => b.reported).map(b => `<li>${formatRange(b.start, b.end)} · ${escapeHtml(b.title)} (${escapeHtml(b.category)})</li>`).join('')}</ul>
        <p class="text-xs text-muted">${sourceLink(f)}</p>
      </article>`).join('');
    return;
  }
  renderAverageSchedule(scoped);
  const perFigure = scoped.map(analyzeFigureMetrics);
  el('stats-headline-finding').innerHTML = 'Medians by discipline. ' + describeWork(perFigure) +
    '<small>Daily and longest-session medians weight each person once. The last median pools sessions.</small>';
  const catDefs = [
    { key: 'sleep', label: 'Sleep', color: CATEGORY_META['Sleep'].color },
    { key: 'work', label: 'Work Hours', color: CATEGORY_META['Work'].color },
    { key: 'exercise', label: 'Exercise', color: CATEGORY_META['Exercise'].color },
    { key: 'leisure', label: 'Leisure', color: CATEGORY_META['Leisure'].color },
    { key: 'meals', label: 'Meals', color: CATEGORY_META['Meals'].color },
    { key: 'personal', label: 'Personal', color: purposes.Personal },
    ...(state.workMode === 'craft' ? [{ key: 'other', label: 'Other work', color: purposes['Other work'] }] : [])
  ];
  const stripEl = document.getElementById('stats-summary-strip');
  const catStats = {};
  stripEl.innerHTML = catDefs.map(c => {
    const st = calcStats(perFigure.map(x => x[c.key]));
    catStats[c.key] = st;
    return `
      <div class="bg-pure p-4 sm:p-5 space-y-2">
        <div class="flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.14em] text-subtle">
          <span class="w-2.5 h-2.5 inline-block" style="background:${c.color}"></span>
          <span>${c.label}</span>
        </div>
        <div class="font-editorial text-3xl text-ink">${st.mean.toFixed(2)}h <span class="font-mono text-[10px] text-subtle">mean</span></div>
        <div class="grid grid-cols-2 gap-1 pt-2 border-t border-rule font-mono text-[10px] text-muted">
          <span>Med: <strong class="text-ink">${st.median.toFixed(1)}h</strong></span>
          <span>SD: <strong class="text-ink">${st.sd.toFixed(1)}h</strong></span>
          <span class="col-span-2">Range: <strong class="text-ink">${st.min.toFixed(1)}h – ${st.max.toFixed(1)}h</strong></span>
        </div>
      </div>
    `;
  }).join('');

  document.getElementById('stats-sleep-callout').textContent = `Mean ${catStats.sleep.mean.toFixed(1)}h · Median ${catStats.sleep.median.toFixed(1)}h`;
  document.getElementById('stats-work-callout').textContent = `Mean ${catStats.work.mean.toFixed(1)}h · Median ${catStats.work.median.toFixed(1)}h`;

  // Common Chart.js styling
  const monoFont = { family: 'JetBrains Mono, monospace', size: 10 };
  const gridColor = '#ECE6DC';
  const tickColor = '#635E57';
  const hasChart = typeof Chart !== 'undefined';

  // 2. Sleep Distribution Histogram
  const sleepBins = [
    { label: '<5h', test: v => v < 5 },
    { label: '5–6h', test: v => v >= 5 && v < 6 },
    { label: '6–7h', test: v => v >= 6 && v < 7 },
    { label: '7–8h', test: v => v >= 7 && v < 8 },
    { label: '8–9h', test: v => v >= 8 && v < 9 },
    { label: '9–10h', test: v => v >= 9 && v < 10 },
    { label: '10h+', test: v => v >= 10 },
  ];
  if (hasChart) {
    destroyChart('sleep');
    statsCharts.sleep = new Chart(document.getElementById('chart-sleep-dist'), {
      type: 'bar',
      data: {
        labels: sleepBins.map(b => b.label),
        datasets: [{
          label: 'Figures',
          data: sleepBins.map(b => perFigure.filter(x => b.test(x.sleep)).length),
          backgroundColor: CATEGORY_META['Sleep'].color,
          borderRadius: 0,
        }],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: {
          x: { grid: { display: false }, ticks: { font: monoFont, color: tickColor } },
          y: { beginAtZero: true, grid: { color: gridColor }, ticks: { font: monoFont, color: tickColor } },
        },
      },
    });
  }

  // 3. Work Distribution Histogram
  const workBins = [
    { label: '<3h', test: v => v < 3 },
    { label: '3–5h', test: v => v >= 3 && v < 5 },
    { label: '5–7h', test: v => v >= 5 && v < 7 },
    { label: '7–9h', test: v => v >= 7 && v < 9 },
    { label: '9–11h', test: v => v >= 9 && v < 11 },
    { label: '11h+', test: v => v >= 11 },
  ];
  if (hasChart) {
    destroyChart('work');
    statsCharts.work = new Chart(document.getElementById('chart-work-dist'), {
      type: 'bar',
      data: {
        labels: workBins.map(b => b.label),
        datasets: [{
          label: 'Figures',
          data: workBins.map(b => perFigure.filter(x => b.test(x.work)).length),
          backgroundColor: CATEGORY_META['Work'].color,
          borderRadius: 0,
        }],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: {
          x: { grid: { display: false }, ticks: { font: monoFont, color: tickColor } },
          y: { beginAtZero: true, grid: { color: gridColor }, ticks: { font: monoFont, color: tickColor } },
        },
      },
    });
  }

  // 4. 24-Hour Collective Activity Curve (% of sample active in each category at hour h+0.5)
  const hours = Array.from({ length: 24 }, (_, i) => i);
  const catCurves = Object.fromEntries(Object.keys(purposes).map(k => [k, []]));
  let peakWorkHour = 10, peakWorkPct = 0;
  for (const h of hours) {
    const probe = h + 0.5;
    const counts = emptyTotals();
    for (const f of scoped) {
      const blk = f.schedule.find(b => b.start <= probe && b.end > probe);
      if (blk) counts[blk.category]++;
    }
    for (const k of Object.keys(counts)) {
      const pct = Math.round((counts[k] / N) * 1000) / 10;
      catCurves[k].push(pct);
      if (k === 'Work' && pct > peakWorkPct) {
        peakWorkPct = pct;
        peakWorkHour = h;
      }
    }
  }
  el('stats-peak-callout').textContent = `Peak sample at ${formatHour(peakWorkHour + 0.5)} (${peakWorkPct}% working)`;
  if (hasChart) {
    destroyChart('hourly');
    statsCharts.hourly = new Chart(document.getElementById('chart-hourly-curve'), {
      type: 'line',
      data: {
        labels: hours.map(h => pad2(h) + ':30'),
        datasets: Object.keys(purposes).filter(k => catCurves[k].some(Boolean)).map(cat => ({
          label: cat === 'Work' ? 'Work Hours' : cat,
          data: catCurves[cat],
          borderColor: CATEGORY_META[cat].color,
          backgroundColor: CATEGORY_META[cat].color + '18',
          borderWidth: cat === 'Work' || cat === 'Sleep' ? 2.2 : 1.5,
          pointRadius: 2,
          tension: 0.25,
          fill: cat === 'Work',
        })),
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { position: 'top', labels: { font: monoFont, boxWidth: 10, color: '#111110' } },
          tooltip: { callbacks: { label: ctx => `${ctx.dataset.label}: ${ctx.parsed.y}%` } },
        },
        scales: {
          x: { grid: { display: false }, ticks: { font: monoFont, color: tickColor } },
          y: { beginAtZero: true, max: 100, grid: { color: gridColor }, ticks: { font: monoFont, color: tickColor, callback: v => v + '%' } },
        },
      },
    });
  }

  // 5. Sleep vs. Work Scatter Plot + Pearson r
  const rVal = calcPearson(perFigure.map(x => x.sleep), perFigure.map(x => x.work));
  document.getElementById('stats-corr-callout').textContent = `Pearson r = ${rVal.toFixed(2)}`;
  if (hasChart) {
    destroyChart('scatter');
    const chronoColors = {
      'Early Bird': '#1D684E',
      'Night Owl': '#C83E2B',
      'Biphasic Sleeper': '#18283E',
    };
    statsCharts.scatter = new Chart(document.getElementById('chart-scatter'), {
      type: 'scatter',
      data: {
        datasets: ['Early Bird', 'Night Owl', 'Biphasic Sleeper'].map(ch => ({
          label: ch,
          data: perFigure.filter(x => x.chronotype === ch).map(x => ({ x: x.sleep, y: x.work, name: x.name })),
          backgroundColor: chronoColors[ch] + 'CC',
          pointRadius: 4,
          pointHoverRadius: 6,
        })),
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { position: 'top', labels: { font: monoFont, boxWidth: 8, color: '#111110' } },
          tooltip: {
            callbacks: {
              label: ctx => `${ctx.raw.name}: ${ctx.raw.x}h sleep, ${ctx.raw.y}h work`,
            },
          },
        },
        scales: {
          x: { title: { display: true, text: 'Sleep (hrs)', font: monoFont, color: tickColor }, grid: { color: gridColor }, ticks: { font: monoFont, color: tickColor } },
          y: { title: { display: true, text: 'Work Hours (hrs)', font: monoFont, color: tickColor }, grid: { color: gridColor }, ticks: { font: monoFont, color: tickColor } },
        },
      },
    });
  }

  // 6. Wake-Up Time Distribution
  const wakeBuckets = [
    { label: 'Before 5a', test: w => w < 5 },
    { label: '5–6a', test: w => w >= 5 && w < 6 },
    { label: '6–7a', test: w => w >= 6 && w < 7 },
    { label: '7–8a', test: w => w >= 7 && w < 8 },
    { label: '8–9a', test: w => w >= 8 && w < 9 },
    { label: '9–11a', test: w => w >= 9 && w < 11 },
    { label: '11a+', test: w => w >= 11 },
  ];
  const wakeMed = calcStats(perFigure.map(x => x.wake)).median;
  document.getElementById('stats-wake-callout').textContent = `Median wake: ${formatHour(wakeMed)}`;
  if (hasChart) {
    destroyChart('wake');
    statsCharts.wake = new Chart(document.getElementById('chart-wake-dist'), {
      type: 'bar',
      data: {
        labels: wakeBuckets.map(b => b.label),
        datasets: [{
          label: 'Figures',
          data: wakeBuckets.map(b => perFigure.filter(x => b.test(x.wake)).length),
          backgroundColor: '#111110',
          borderRadius: 0,
        }],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: {
          x: { grid: { display: false }, ticks: { font: monoFont, color: tickColor } },
          y: { beginAtZero: true, grid: { color: gridColor }, ticks: { font: monoFont, color: tickColor } },
        },
      },
    });
  }

  // 7. Profession Benchmarks Chart & Table
  const profList = PROFESSIONS.filter(p => p !== 'All');
  const profStats = profList.map(prof => {
    const sub = perFigure.filter(x => x.profession === prof);
    const n = sub.length || 1;
    return {
      prof,
      n: sub.length,
      sleep: sub.reduce((a, b) => a + b.sleep, 0) / n,
      work: sub.reduce((a, b) => a + b.work, 0) / n,
      exercise: sub.reduce((a, b) => a + b.exercise, 0) / n,
      earlyPct: Math.round((sub.filter(x => x.chronotype === 'Early Bird').length / n) * 100),
      owlPct: Math.round((sub.filter(x => x.chronotype === 'Night Owl').length / n) * 100),
    };
  });
  if (hasChart) {
    destroyChart('profession');
    statsCharts.profession = new Chart(document.getElementById('chart-profession'), {
      type: 'bar',
      data: {
        labels: profStats.map(p => p.prof),
        datasets: [
          { label: 'Work Hours', data: profStats.map(p => +p.work.toFixed(1)), backgroundColor: CATEGORY_META['Work'].color },
          { label: 'Sleep', data: profStats.map(p => +p.sleep.toFixed(1)), backgroundColor: CATEGORY_META['Sleep'].color },
          { label: 'Exercise', data: profStats.map(p => +p.exercise.toFixed(1)), backgroundColor: CATEGORY_META['Exercise'].color },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { position: 'top', labels: { font: monoFont, boxWidth: 10, color: '#111110' } } },
        scales: {
          x: { grid: { display: false }, ticks: { font: monoFont, color: tickColor } },
          y: { beginAtZero: true, grid: { color: gridColor }, ticks: { font: monoFont, color: tickColor } },
        },
      },
    });
  }

  // 8. Era Evolution Chart
  const eras = Object.keys(ERA_ORDER);
  const eraStats = eras.map(era => {
    const sub = perFigure.filter(x => x.era === era);
    const n = sub.length || 1;
    return {
      era: era.replace('Renaissance & Enlightenment', 'Ren. / Enl.').replace('Early–Mid 20th Century', 'Early–Mid 20c'),
      n: sub.length,
      sleep: +(sub.reduce((a, b) => a + b.sleep, 0) / n).toFixed(1),
      work: +(sub.reduce((a, b) => a + b.work, 0) / n).toFixed(1),
      exercise: +(sub.reduce((a, b) => a + b.exercise, 0) / n).toFixed(1),
    };
  });
  if (hasChart) {
    destroyChart('era');
    statsCharts.era = new Chart(document.getElementById('chart-era'), {
      type: 'line',
      data: {
        labels: eraStats.map(e => `${e.era} (${e.n})`),
        datasets: [
          { label: 'Sleep', data: eraStats.map(e => e.sleep), borderColor: CATEGORY_META['Sleep'].color, tension: 0.2, borderWidth: 2 },
          { label: 'Work Hours', data: eraStats.map(e => e.work), borderColor: CATEGORY_META['Work'].color, tension: 0.2, borderWidth: 2 },
          { label: 'Exercise', data: eraStats.map(e => e.exercise), borderColor: CATEGORY_META['Exercise'].color, tension: 0.2, borderWidth: 2 },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { position: 'top', labels: { font: monoFont, boxWidth: 10, color: '#111110' } } },
        scales: {
          x: { grid: { display: false }, ticks: { font: monoFont, color: tickColor } },
          y: { beginAtZero: true, grid: { color: gridColor }, ticks: { font: monoFont, color: tickColor } },
        },
      },
    });
  }

  // 9. Chronotype Comparison Table
  const chronoRows = ['Early Bird', 'Night Owl', 'Biphasic Sleeper'].map(ch => {
    const sub = perFigure.filter(x => x.chronotype === ch);
    const n = sub.length || 1;
    return {
      ch,
      n: sub.length,
      pct: Math.round((sub.length / N) * 100),
      sleep: (sub.reduce((a, b) => a + b.sleep, 0) / n).toFixed(1),
      work: (sub.reduce((a, b) => a + b.work, 0) / n).toFixed(1),
      ex: (sub.reduce((a, b) => a + b.exercise, 0) / n).toFixed(1),
    };
  });
  document.getElementById('stats-chronotype-table').innerHTML = `
    <table class="w-full text-left border-collapse text-xs">
      <thead>
        <tr class="border-b border-ink font-mono text-[10px] uppercase tracking-[0.12em] text-subtle">
          <th class="py-2.5 pr-3">Chronotype</th>
          <th class="py-2.5 px-2">Count</th>
          <th class="py-2.5 px-2">Share</th>
          <th class="py-2.5 px-2">Avg Sleep</th>
          <th class="py-2.5 px-2">Avg Work</th>
          <th class="py-2.5 pl-2">Avg Exercise</th>
        </tr>
      </thead>
      <tbody class="divide-y divide-rule font-mono">
        ${chronoRows.map(r => `
          <tr>
            <td class="py-3 pr-3 font-sans font-medium text-ink">${escapeHtml(r.ch)}</td>
            <td class="py-3 px-2 text-ink">${r.n}</td>
            <td class="py-3 px-2 text-muted">${r.pct}%</td>
            <td class="py-3 px-2 text-catSleep">${r.sleep}h</td>
            <td class="py-3 px-2 text-catWork">${r.work}h</td>
            <td class="py-3 pl-2 text-catExercise">${r.ex}h</td>
          </tr>
        `).join('')}
      </tbody>
    </table>
  `;

  // 10. Top Habits Horizontal Bar Chart
  const habitCounts = HABITS.map(h => ({
    habit: h,
    count: scoped.filter(f => f.habits.includes(h)).length,
  })).sort((a, b) => b.count - a.count);
  if (hasChart) {
    destroyChart('habits');
    statsCharts.habits = new Chart(document.getElementById('chart-habits'), {
      type: 'bar',
      data: {
        labels: habitCounts.map(h => h.habit),
        datasets: [{
          label: 'Figures',
          data: habitCounts.map(h => h.count),
          backgroundColor: '#111110',
          borderRadius: 0,
        }],
      },
      options: {
        indexAxis: 'y',
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: {
          x: { beginAtZero: true, grid: { color: gridColor }, ticks: { font: monoFont, color: tickColor } },
          y: { grid: { display: false }, ticks: { font: monoFont, color: '#111110' } },
        },
      },
    });
  }

  // 11. Discipline Statistical Matrix Table + Source Fidelity Callout
  const withReports = scoped.filter(f => reportedHours(f) > 0).length;
  el('stats-fidelity-callout').textContent = `${withReports} of ${N} have at least one reported interval`;
  document.getElementById('stats-profession-table').innerHTML = `
    <table class="w-full text-left border-collapse text-xs">
      <thead>
        <tr class="border-b border-ink font-mono text-[10px] uppercase tracking-[0.12em] text-subtle">
          <th class="py-2.5 pr-4">Profession</th>
          <th class="py-2.5 px-3">Count</th>
          <th class="py-2.5 px-3">Avg Sleep</th>
          <th class="py-2.5 px-3">Avg Work Hrs</th>
          <th class="py-2.5 px-3">Avg Exercise</th>
          <th class="py-2.5 px-3">Early Birds</th>
          <th class="py-2.5 pl-3">Night Owls</th>
        </tr>
      </thead>
      <tbody class="divide-y divide-rule font-mono">
        ${profStats.map(p => `
          <tr>
            <td class="py-3 pr-4 font-sans font-medium text-ink">${escapeHtml(p.prof)}</td>
            <td class="py-3 px-3 text-ink">${p.n}</td>
            <td class="py-3 px-3 text-catSleep">${p.sleep.toFixed(1)}h</td>
            <td class="py-3 px-3 text-catWork">${p.work.toFixed(1)}h</td>
            <td class="py-3 px-3 text-catExercise">${p.exercise.toFixed(1)}h</td>
            <td class="py-3 px-3 text-muted">${p.earlyPct}%</td>
            <td class="py-3 pl-3 text-muted">${p.owlPct}%</td>
          </tr>
        `).join('')}
      </tbody>
    </table>
  `;

  const extremes = [
    ['Most work', 'work', Math.max], ['Most sleep', 'sleep', Math.max],
    ['Least sleep', 'sleep', Math.min], ['Most exercise', 'exercise', Math.max]
  ];
  el('stats-extremes-grid').innerHTML = extremes.map(([label, key, extreme]) => {
    const value = extreme(...perFigure.map(f => f[key]));
    const tied = perFigure.filter(f => f[key] === value);
    return `<div class="bg-pure p-5 space-y-2">
      <h3 class="font-mono text-xs uppercase">${label} · ${formatDuration(value)}${tied.length > 1 ? ' · ' + tied.length + ' tied' : ''}</h3>
      ${tied.map(profileButton).join('')}
    </div>`;
  }).join('');

  // 12. Work Session Architecture (Blocks per Day & Longest Unbroken Sprint)
  const avgSprint = calcStats(perFigure.filter(x => x.longestSprint > 0).map(x => x.longestSprint)).mean;
  const splitPct = Math.round((perFigure.filter(x => x.workBlockCount >= 2).length / N) * 100);
  document.getElementById('stats-sprint-callout').textContent = `Mean longest session · ${avgSprint.toFixed(1)}h · ${splitPct}% use 2+ blocks`;
  if (hasChart) {
    destroyChart('workBlocks');
    const blockLabels = ['0 blocks', '1 Single Block', '2 Split Blocks', '3+ Blocks'];
    const blockData = [
      perFigure.filter(x => x.workBlockCount === 0).length,
      perFigure.filter(x => x.workBlockCount === 1).length,
      perFigure.filter(x => x.workBlockCount === 2).length,
      perFigure.filter(x => x.workBlockCount >= 3).length,
    ];
    statsCharts.workBlocks = new Chart(document.getElementById('chart-work-blocks'), {
      type: 'bar',
      data: {
        labels: blockLabels,
        datasets: [{ label: 'Figures', data: blockData, backgroundColor: CATEGORY_META['Work'].color, borderRadius: 0 }],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: {
          x: { grid: { display: false }, ticks: { font: monoFont, color: tickColor } },
          y: { beginAtZero: true, grid: { color: gridColor }, ticks: { font: monoFont, color: tickColor } },
        },
      },
    });
  }

  // 13. First Work Start Time & Wake-to-Work Latency
  const validLatency = perFigure.filter(x => x.wakeToWork !== null);
  const medLatency = calcStats(validLatency.map(x => x.wakeToWork)).median;
  document.getElementById('stats-latency-callout').textContent = `Median wake-to-work lag: ${medLatency.toFixed(1)}h`;
  if (hasChart) {
    destroyChart('firstWork');
    const fwBuckets = [
      { label: '<6 AM', test: h => h !== null && h < 6 },
      { label: '6–8 AM', test: h => h !== null && h >= 6 && h < 8 },
      { label: '8–9 AM', test: h => h !== null && h >= 8 && h < 9 },
      { label: '9–10 AM', test: h => h !== null && h >= 9 && h < 10 },
      { label: '10a–12p', test: h => h !== null && h >= 10 && h < 12 },
      { label: '12 PM+', test: h => h !== null && h >= 12 },
    ];
    statsCharts.firstWork = new Chart(document.getElementById('chart-first-work'), {
      type: 'bar',
      data: {
        labels: fwBuckets.map(b => b.label),
        datasets: [{ label: 'Figures', data: fwBuckets.map(b => perFigure.filter(x => b.test(x.firstWork)).length), backgroundColor: '#111110', borderRadius: 0 }],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: {
          x: { grid: { display: false }, ticks: { font: monoFont, color: tickColor } },
          y: { beginAtZero: true, grid: { color: gridColor }, ticks: { font: monoFont, color: tickColor } },
        },
      },
    });
  }

  // 14. Work-to-Sleep Ratio Distribution
  const ratioMean = calcStats(perFigure.map(x => x.workSleepRatio)).mean;
  document.getElementById('stats-ratio-callout').textContent = `Mean ratio: ${ratioMean.toFixed(2)}×`;
  if (hasChart) {
    destroyChart('ratio');
    const ratioBins = [
      { label: '<0.5×', test: r => r < 0.5 },
      { label: '0.5–0.8×', test: r => r >= 0.5 && r < 0.8 },
      { label: '0.8–1.1×', test: r => r >= 0.8 && r < 1.1 },
      { label: '1.1–1.5×', test: r => r >= 1.1 && r < 1.5 },
      { label: '1.5×+', test: r => r >= 1.5 },
    ];
    statsCharts.ratio = new Chart(document.getElementById('chart-work-sleep-ratio'), {
      type: 'bar',
      data: {
        labels: ratioBins.map(b => b.label),
        datasets: [{ label: 'Figures', data: ratioBins.map(b => perFigure.filter(x => b.test(x.workSleepRatio)).length), backgroundColor: '#7A475D', borderRadius: 0 }],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: {
          x: { grid: { display: false }, ticks: { font: monoFont, color: tickColor } },
          y: { beginAtZero: true, grid: { color: gridColor }, ticks: { font: monoFont, color: tickColor } },
        },
      },
    });
  }

  // 15. Primary Bedtime Distribution
  const bedBins = [
    { label: '<9:30p', test: b => b >= 17 && b < 21.5 },
    { label: '9:30–10:30p', test: b => b >= 21.5 && b < 22.5 },
    { label: '10:30–11:30p', test: b => b >= 22.5 && b < 23.5 },
    { label: '11:30p–1a', test: b => (b >= 23.5 && b <= 24) || (b >= 0 && b < 1) },
    { label: '1a–3a', test: b => b >= 1 && b < 3 },
    { label: '3a+', test: b => b >= 3 && b < 17 },
  ];
  const before11Pct = Math.round((perFigure.filter(x => x.bedtime >= 17 && x.bedtime <= 23).length / N) * 100);
  document.getElementById('stats-bedtime-callout').textContent = `${before11Pct}% in bed by 11:00 PM`;
  if (hasChart) {
    destroyChart('bedtime');
    statsCharts.bedtime = new Chart(document.getElementById('chart-bedtime-dist'), {
      type: 'bar',
      data: {
        labels: bedBins.map(b => b.label),
        datasets: [{ label: 'Figures', data: bedBins.map(b => perFigure.filter(x => b.test(x.bedtime)).length), backgroundColor: CATEGORY_META['Sleep'].color, borderRadius: 0 }],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: {
          x: { grid: { display: false }, ticks: { font: monoFont, color: tickColor } },
          y: { beginAtZero: true, grid: { color: gridColor }, ticks: { font: monoFont, color: tickColor } },
        },
      },
    });
  }

  // 16. 24-Hour Focus & Movement Density Heatmap
  const exercisePct = Math.round(100 * perFigure.filter(x => x.exercise > 0).length / N);
  el('stats-nonathlete-ex-callout').textContent = exercisePct + '% include time for exercise';
  const makeHeatRow = (label, arr, hex) => {
    const maxV = Math.max(...arr, 1);
    return `
      <div class="space-y-1">
        <div class="flex justify-between font-mono text-[10px] uppercase tracking-[0.12em] text-muted">
          <span>${label}</span>
          <span>Peak: ${maxV}%</span>
        </div>
        <div class="grid grid-cols-12 sm:grid-cols-[repeat(24,minmax(0,1fr))] gap-px bg-rule border border-rule">
          ${arr.map((v, hr) => {
            const alpha = Math.max(0.06, v / maxV);
            return `<div class="h-8 flex flex-col items-center justify-center font-mono text-[9px]" style="background:${hex}; opacity:${alpha.toFixed(2)}; color:${alpha > 0.45 ? '#FFFFFF' : '#111110'}" title="${pad2(hr)}:30 · ${v}%">${hr % 3 === 0 ? pad2(hr) : ''}</div>`;
          }).join('')}
        </div>
      </div>
    `;
  };
  document.getElementById('stats-heatmap-strip').innerHTML =
    makeHeatRow('Work at each half past the hour', catCurves['Work'], CATEGORY_META['Work'].color) +
    makeHeatRow('Exercise at each half past the hour', catCurves['Exercise'], CATEGORY_META['Exercise'].color);

  // 17. Differences by recorded habit Table
  const impactHabits = ['Daily Walker', 'Napper', 'Coffee Drinker', 'Early Riser', 'Night Writer', 'Strict Schedule', 'Physical Training', 'Journaling', 'Reading Ritual'];
  const impactRows = impactHabits.map(h => {
    const withH = perFigure.filter(x => x.habits.includes(h));
    const withoutH = perFigure.filter(x => !x.habits.includes(h));
    const avg = (arr, k) => arr.length ? arr.reduce((a, b) => a + b[k], 0) / arr.length : 0;
    const dWork = avg(withH, 'work') - avg(withoutH, 'work');
    const dSleep = avg(withH, 'sleep') - avg(withoutH, 'sleep');
    const dEx = avg(withH, 'exercise') - avg(withoutH, 'exercise');
    return { h, n: withH.length, avgWork: avg(withH, 'work'), dWork, avgSleep: avg(withH, 'sleep'), dSleep, dEx };
  });
  const fmtDelta = d => `${d >= 0 ? '+' : ''}${d.toFixed(2)}h`;
  document.getElementById('stats-habit-impact-table').innerHTML = `
    <table class="w-full text-left border-collapse text-xs">
      <thead>
        <tr class="border-b border-ink font-mono text-[10px] uppercase tracking-[0.12em] text-subtle">
          <th class="py-2.5 pr-4">Habit</th>
          <th class="py-2.5 px-3">Count</th>
          <th class="py-2.5 px-3">Avg Work</th>
          <th class="py-2.5 px-3">&Delta; Work</th>
          <th class="py-2.5 px-3">Avg Sleep</th>
          <th class="py-2.5 px-3">&Delta; Sleep</th>
          <th class="py-2.5 pl-3">&Delta; Exercise</th>
        </tr>
      </thead>
      <tbody class="divide-y divide-rule font-mono">
        ${impactRows.map(r => `
          <tr>
            <td class="py-2.5 pr-4 font-sans font-medium text-ink">${escapeHtml(r.h)}</td>
            <td class="py-2.5 px-3 text-muted">${r.n}</td>
            <td class="py-2.5 px-3 text-ink">${r.avgWork.toFixed(1)}h</td>
            <td class="py-2.5 px-3 ${r.dWork >= 0 ? 'text-catExercise' : 'text-catWork'}">${fmtDelta(r.dWork)}</td>
            <td class="py-2.5 px-3 text-ink">${r.avgSleep.toFixed(1)}h</td>
            <td class="py-2.5 px-3 ${r.dSleep >= 0 ? 'text-catSleep' : 'text-catWork'}">${fmtDelta(r.dSleep)}</td>
            <td class="py-2.5 pl-3 ${r.dEx >= 0 ? 'text-catExercise' : 'text-muted'}">${fmtDelta(r.dEx)}</td>
          </tr>
        `).join('')}
      </tbody>
    </table>
  `;

  // 18. Percentile Reference Table
  const pctDefs = [
    { label: 'Sleep (hrs)', vals: perFigure.map(x => x.sleep) },
    { label: 'Work Hours (hrs)', vals: perFigure.map(x => x.work) },
    { label: 'Longest session (hrs)', vals: perFigure.filter(x => x.longestSprint > 0).map(x => x.longestSprint) },
    { label: 'Exercise (hrs)', vals: perFigure.map(x => x.exercise) },
    { label: 'Leisure (hrs)', vals: perFigure.map(x => x.leisure) },
    { label: 'Meals (hrs)', vals: perFigure.map(x => x.meals) },
    { label: 'Personal (hrs)', vals: perFigure.map(x => x.personal) },
    ...(state.workMode === 'craft' ? [{ label: 'Other work (hrs)', vals: perFigure.map(x => x.other) }] : []),
    { label: 'Wake Hour', vals: perFigure.map(x => x.wake), isTime: true },
  ];
  document.getElementById('stats-percentile-table').innerHTML = `
    <table class="w-full text-left border-collapse text-xs">
      <thead>
        <tr class="border-b border-ink font-mono text-[10px] uppercase tracking-[0.12em] text-subtle">
          <th class="py-2.5 pr-3">Metric</th>
          <th class="py-2.5 px-2">P10</th>
          <th class="py-2.5 px-2">P25</th>
          <th class="py-2.5 px-2 text-ink">P50 (Med)</th>
          <th class="py-2.5 px-2">P75</th>
          <th class="py-2.5 pl-2">P90</th>
        </tr>
      </thead>
      <tbody class="divide-y divide-rule font-mono">
        ${pctDefs.map(d => {
          const srt = d.vals.slice().sort((a, b) => a - b);
          const fmt = v => d.isTime ? formatHour(v) : v.toFixed(1) + 'h';
          return `
            <tr>
              <td class="py-2.5 pr-3 font-sans font-medium text-ink">${d.label}</td>
              <td class="py-2.5 px-2 text-muted">${fmt(calcPercentile(srt, 10))}</td>
              <td class="py-2.5 px-2 text-muted">${fmt(calcPercentile(srt, 25))}</td>
              <td class="py-2.5 px-2 text-ink font-medium">${fmt(calcPercentile(srt, 50))}</td>
              <td class="py-2.5 px-2 text-muted">${fmt(calcPercentile(srt, 75))}</td>
              <td class="py-2.5 pl-2 text-muted">${fmt(calcPercentile(srt, 90))}</td>
            </tr>
          `;
        }).join('')}
      </tbody>
    </table>
  `;

  const allMetrics = behaviorSample(FIGURES).map(analyzeFigureMetrics);
  const tiers = ['Original selection', 'Remaining profiles'].map((tier, index) => {
    const sub = allMetrics.filter(x => x.originalSelection === (index === 0));
    const n = sub.length || 1;
    return {
      tier,
      n: sub.length,
      sleep: (sub.reduce((a, b) => a + b.sleep, 0) / n).toFixed(2),
      work: (sub.reduce((a, b) => a + b.work, 0) / n).toFixed(2),
      ex: (sub.reduce((a, b) => a + b.exercise, 0) / n).toFixed(2),
    };
  });
  document.getElementById('stats-robustness-table').innerHTML = `
    <table class="w-full text-left border-collapse text-xs">
      <thead>
        <tr class="border-b border-ink font-mono text-[10px] uppercase tracking-[0.12em] text-subtle">
          <th class="py-2 pr-2">Group</th>
          <th class="py-2 px-2">N</th>
          <th class="py-2 px-2">Sleep</th>
          <th class="py-2 px-2">Work</th>
          <th class="py-2 pl-2">Ex.</th>
        </tr>
      </thead>
      <tbody class="divide-y divide-rule font-mono">
        ${tiers.map(t => `
          <tr>
            <td class="py-2.5 pr-2 font-sans font-medium text-ink">${escapeHtml(t.tier)}</td>
            <td class="py-2.5 px-2 text-muted">${t.n}</td>
            <td class="py-2.5 px-2 text-catSleep">${t.sleep}h</td>
            <td class="py-2.5 px-2 text-catWork">${t.work}h</td>
            <td class="py-2.5 pl-2 text-catExercise">${t.ex}h</td>
          </tr>
        `).join('')}
      </tbody>
    </table>
  `;
}

function initStats() {
  const metrics = behaviorSample(FIGURES).map(analyzeFigureMetrics);
  const selected = metrics.filter(f => f.originalSelection);
  const count = FIGURES.length;
  document.querySelectorAll('[data-count]').forEach(span => span.textContent = count);
  el('stat-total-figures').textContent = count;
  el('stat-kpi-count').textContent = count;
  el('stat-avg-work').textContent = formatDuration(calcStats(metrics.map(f => f.work)).mean);
  el('stat-avg-sleep').textContent = formatDuration(calcStats(metrics.map(f => f.sleep)).mean);
  el('kpi-scope').textContent = `Means across ${metrics.length} eligible reconstructions · ${modeName()}. Plans, satire and incomplete days excluded.`;
  el('patterns-scope').textContent = `Original selection · ${selected.length} eligible reconstructions · ${modeName()}`;
  const card = (title, lines) => `<article class="bg-pure p-5 space-y-3">
    <h3 class="font-editorial text-2xl">${title}</h3><div class="space-y-2 text-sm">${lines}</div>
  </article>`;
  function compareGroups(key, groups, measure) {
    return groups.map(name => {
      const group = selected.filter(x => x[key] === name);
      if (!group.length) return '';
      const value = calcStats(group.map(x => x[measure])).median;
      return `<p>${escapeHtml(name)} (n = ${group.length}) · <strong>${formatDuration(value)}</strong></p>`;
    }).join('');
  }
  const early = selected.filter(x => x.chronotype === 'Early Bird');
  el('homepage-findings-grid').innerHTML =
    card('Median daily work and sessions', describeWork(selected)) +
    card('Median daily work by chronotype', compareGroups('chronotype', CHRONOTYPES.slice(1), 'work') +
      `<details><summary class="cursor-pointer underline">Compare early birds by field</summary>${describeWork(early)}</details>`) +
    card('Median daily exercise', compareGroups('profession', PROFESSIONS.slice(1), 'exercise'));
}

function modeName() {
  return state.workMode === 'craft' ? 'primary craft only' : 'all professional work';
}

function renderAtlas() {
  FIGURES = archive.map(f => projectedDay(f, state.workMode));
  document.querySelectorAll('[data-work-mode]').forEach(input => input.value = state.workMode);
  document.querySelector('[data-highlight-cat="Other work"]').classList.toggle('hidden', state.workMode !== 'craft');
  initStats();
  renderFilters();
  renderComparison();
  renderDirectory();
}

function syncRoute() {
  const params = new URLSearchParams();
  if (state.activeDetailId) params.set('figure', state.activeDetailId);
  if (state.activeView === 'stats') {
    params.set('stats', '');
    if (state.statsScope !== 'all') params.set('scope', state.statsScope);
  }
  if (state.shared) params.set('compare', state.compareIds.join(','));
  if (state.shared || state.workMode !== 'all') params.set('work', state.workMode);
  const hash = params.toString().replace(/(^|&)stats=/, '$1stats');
  history.replaceState(null, '', location.pathname + location.search + (hash ? '#' + hash : ''));
}

function readRoute() {
  const params = new URLSearchParams(location.hash.slice(1));
  const id = params.get('figure');
  if (drawer.open) closeDetailDrawer();
  state.shared = params.has('compare');
  if (state.shared) state.compareIds = cleanIds(params.get('compare').split(','), archive, 3);
  if (params.has('work')) state.workMode = params.get('work') === 'craft' ? 'craft' : 'all';
  state.statsScope = ['reported', 'clocked'].includes(params.get('scope')) ? params.get('scope') : 'all';
  renderAtlas();
  switchView(params.has('stats') ? 'stats' : 'atlas');
  if (id) openDetailDrawer(id);
}

function keepFocus(event, dialog) {
  const controls = Array.from(dialog.querySelectorAll('button,input,select,a[href],[tabindex="0"]'))
    .filter(node => !node.disabled && node.getClientRects().length);
  const first = controls[0], last = controls.at(-1);
  if (document.activeElement === (event.shiftKey ? first : last)) {
    event.preventDefault();
    (event.shiftKey ? last : first).focus();
  }
}

function bindEvents() {
  const searchInput = document.getElementById('search-input');
  let searchTracked = false;
  searchInput.addEventListener('input', e => {
    if (!searchTracked && e.target.value) { searchTracked = true; sa_event('use_search'); }
    state.searchQuery = e.target.value;
    renderFilters();
    renderDirectory();
  });

  document.getElementById('search-clear-btn').addEventListener('click', () => {
    state.searchQuery = '';
    searchInput.value = '';
    renderFilters();
    renderDirectory();
    searchInput.focus();
  });

  document.getElementById('sort-select').addEventListener('change', e => {
    state.sortBy = e.target.value;
    renderDirectory();
  });

  document.getElementById('reset-filters-btn').addEventListener('click', resetAllFilters);
  document.getElementById('empty-reset-btn').addEventListener('click', resetAllFilters);

  document.getElementById('quick-compare-select').addEventListener('change', e => {
    const val = e.target.value;
    if (val) {
      toggleCompare(val);
      e.target.value = '';
    }
  });

  document.getElementById('clear-compare-btn').addEventListener('click', () => {
    state.compareIds = [];
    persistState();
    renderComparison();
    renderDirectory();
    showToast('Cleared comparison timeline.');
  });

  document.getElementById('toggle-overlay-btn').addEventListener('click', () => {
    state.userOverlayEnabled = !state.userOverlayEnabled;
    renderComparison();
  });

  for (const [key, id] of Object.entries(personalFields)) {
    el(id).addEventListener('input', e => {
      state.userSchedule[key] = key === 'lunch' ? e.target.checked : e.target.value;
      persistState();
      renderComparison();
    });
  }
  el('action-cancel').addEventListener('click', () => action.close());
  el('share-compare').addEventListener('click', shareComparison);
  drawer.addEventListener('cancel', e => {
    e.preventDefault();
    closeDetailDrawer();
  });
  document.querySelectorAll('[data-work-mode]').forEach(input => {
    input.addEventListener('change', () => {
      state.workMode = input.value;
      state.highlightedCategory = null;
      persistState();
      syncRoute();
      renderAtlas();
      if (state.activeView === 'stats') renderStatisticsView();
    });
  });

  document.querySelectorAll('.preset-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const preset = btn.dataset.preset;
      if (preset === 'classic') {
        state.userSchedule = { wake: '07:00', workStart: '09:00', workEnd: '17:00', sleep: '23:00' };
      } else if (preset === 'early') {
        state.userSchedule = { wake: '05:00', workStart: '06:00', workEnd: '13:30', sleep: '21:30' };
      } else if (preset === 'owl') {
        state.userSchedule = { wake: '10:00', workStart: '13:00', workEnd: '22:00', sleep: '02:00' };
      }
      Object.assign(state.userSchedule, { lunch: false, lunchStart: preset === 'owl' ? '17:00' : '12:30',
        lunchEnd: preset === 'owl' ? '17:45' : '13:15' });
      syncPersonalFields();
      persistState();
      renderComparison();
    });
  });

  document.getElementById('drawer-close-btn').addEventListener('click', closeDetailDrawer);
  document.getElementById('drawer-backdrop').addEventListener('click', closeDetailDrawer);
  document.getElementById('drawer-prev-btn').addEventListener('click', () => stepDrawer(-1));
  document.getElementById('drawer-next-btn').addEventListener('click', () => stepDrawer(1));
  document.getElementById('shuffle-compare-btn').addEventListener('click', shuffleThreeContrasting);
  document.getElementById('export-user-ics-btn').addEventListener('click', downloadUserICS);
  document.getElementById('toggle-saved-btn').addEventListener('click', () => {
    state.onlySaved = !state.onlySaved;
    renderFilters();
    renderDirectory();
  });
  document.getElementById('avg-subgroup-select').addEventListener('change', e => {
    state.avgSubgroup = e.target.value;
    renderAverageSchedule(getScopedFigures());
  });
  document.getElementById('export-avg-ics-btn').addEventListener('click', downloadCompositeICS);
  const avgBar = document.getElementById('avg-sched-bar');
  const inspectAvg = e => {
    const btn = e.target.closest('[data-avg-idx]');
    if (!btn) return;
    const blk = lastCompositeBlocks[Number(btn.dataset.avgIdx)];
    if (!blk) return;
    let sH = blk.start, eH = blk.end, pct = blk.pct;
    if (lastCompositeBlocks.length >= 2) {
      const first = lastCompositeBlocks[0], last = lastCompositeBlocks[lastCompositeBlocks.length - 1];
      if (first.start === 0 && last.end === 24 && first.category === last.category && (blk === first || blk === last)) {
        sH = last.start; eH = first.end; pct = Math.round((first.pct * first.end + last.pct * (24 - last.start)) / (first.end + 24 - last.start));
      }
    }
    const disp = blk.category;
    const color = CATEGORY_META[blk.category].color;
    document.getElementById('avg-sched-inspector').innerHTML =
      `<span class="inline-block w-2 h-2 mr-1.5" style="background-color:${color}"></span><strong class="text-ink">${escapeHtml(lastCompositeLabel)}</strong> &middot; <span class="text-ink">${escapeHtml(formatRange(sH, eH))}</span> &middot; <strong>${escapeHtml(disp)}</strong> (${pct}% of subgroup active in this window)`;
  };
  avgBar.addEventListener('mouseover', inspectAvg);
  avgBar.addEventListener('click', inspectAvg);

  document.getElementById('back-to-top-btn').addEventListener('click', () => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });
  window.addEventListener('scroll', () => {
    const btn = document.getElementById('back-to-top-btn');
    if (btn) btn.classList.toggle('hidden', window.scrollY < 500);
  }, { passive: true });

  document.addEventListener('keydown', e => {
    if (e.key === 'Tab' && (action.open || drawer.open)) keepFocus(e, action.open ? action : drawer);
    if (action.open) return;
    if (state.activeDetailId && e.key === 'ArrowLeft') {
      stepDrawer(-1);
      return;
    }
    if (state.activeDetailId && e.key === 'ArrowRight') {
      stepDrawer(1);
      return;
    }
    if (e.key === '/' && !e.ctrlKey && !e.metaKey && !state.activeDetailId && document.activeElement.tagName !== 'INPUT' && document.activeElement.tagName !== 'SELECT') {
      e.preventDefault();
      if (state.activeView !== 'atlas') switchView('atlas');
      searchInput.focus();
    }
  });

  document.addEventListener('click', e => {
    const viewBtn = e.target.closest('[data-switch-view]');
    if (viewBtn) {
      switchView(viewBtn.dataset.switchView);
      return;
    }

    const scopeBtn = e.target.closest('[data-stats-scope]');
    if (scopeBtn) {
      state.statsScope = scopeBtn.dataset.statsScope;
      syncRoute();
      renderStatisticsView();
      return;
    }

    const hlBtn = e.target.closest('[data-highlight-cat]');
    if (hlBtn) {
      const cat = hlBtn.dataset.highlightCat;
      state.highlightedCategory = state.highlightedCategory === cat ? null : cat;
      renderFilters();
      renderComparison();
      renderDirectory();
      return;
    }

    const trioBtn = e.target.closest('[data-trio]');
    if (trioBtn) {
      applyCuratedTrio(trioBtn.dataset.trio);
      return;
    }

    const saveBtn = e.target.closest('[data-toggle-save]');
    if (saveBtn) {
      e.stopPropagation();
      toggleSave(saveBtn.dataset.toggleSave);
      return;
    }
    const profBtn = e.target.closest('[data-filter-profession]');
    if (profBtn) {
      state.selectedProfession = profBtn.dataset.filterProfession;
      renderFilters();
      renderDirectory();
      return;
    }

    const chronoBtn = e.target.closest('[data-filter-chronotype]');
    if (chronoBtn) {
      state.selectedChronotype = chronoBtn.dataset.filterChronotype;
      renderFilters();
      renderDirectory();
      return;
    }

    const tierBtn = e.target.closest('[data-filter-tier]');
    if (tierBtn) {
      state.selectedTier = tierBtn.dataset.filterTier;
      renderFilters();
      renderDirectory();
      return;
    }

    const habitBtn = e.target.closest('[data-filter-habit]');
    if (habitBtn) {
      const h = habitBtn.dataset.filterHabit;
      if (state.selectedHabits.has(h)) state.selectedHabits.delete(h);
      else state.selectedHabits.add(h);
      renderFilters();
      renderDirectory();
      return;
    }

    const icsBtn = e.target.closest('[data-download-ics]');
    if (icsBtn) {
      e.stopPropagation();
      downloadFigureICS(icsBtn.dataset.downloadIcs);
      return;
    }

    const toggleCmpBtn = e.target.closest('[data-toggle-compare]');
    if (toggleCmpBtn) {
      e.stopPropagation();
      toggleCompare(toggleCmpBtn.dataset.toggleCompare);
      return;
    }

    const removeCmpBtn = e.target.closest('[data-remove-compare]');
    if (removeCmpBtn) {
      e.stopPropagation();
      toggleCompare(removeCmpBtn.dataset.removeCompare);
      return;
    }

    const openDetailBtn = e.target.closest('[data-open-detail]');
    if (openDetailBtn) {
      openDetailDrawer(openDetailBtn.dataset.openDetail, openDetailBtn);
      return;
    }

    inspectSegment(e);
  });

  el('comparison-rows').addEventListener('mouseover', inspectSegment);
  el('comparison-rows').addEventListener('focusin', inspectSegment);
  avgBar.addEventListener('focusin', inspectAvg);
  function inspectSegment(e) {
    const segBtn = e.target.closest('[data-inspect-person]');
    if (!segBtn) return;
    const pid = segBtn.dataset.inspectPerson;
    const idx = Number(segBtn.dataset.inspectIdx);
    if (pid === '__user__') {
      const blocks = buildUserScheduleBlocks();
      if (blocks[idx]) updateInspector('Your Schedule', blocks[idx], blocks);
    } else {
      const fig = FIGURES.find(f => f.id === pid);
      if (fig && fig.schedule[idx]) updateInspector(fig.name, fig.schedule[idx], fig.schedule);
    }
  }
}

loadPersistedState();
syncPersonalFields();
bindEvents();
updateLiveClockLabel();
readRoute();
window.addEventListener('hashchange', readRoute);
setInterval(() => {
  updateLiveClockLabel();
  document.querySelectorAll('.live-marker').forEach(marker => marker.style.left = getCurrentHourFloat() / 24 * 100 + '%');
}, 60000);
