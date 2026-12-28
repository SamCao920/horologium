'use strict';

function sleepLabel(f) {
  return [f.chronotype, f.sleepEpisodes === 2 ? 'Biphasic' : f.sleepEpisodes > 2 ? 'Split sleep' : '']
    .filter(Boolean).join(' · ');
}

function periodNotes(f) {
  if (!f.periods?.length) return '';
  return `<section class="text-sm space-y-2 border-t border-rule pt-3">
    <h3 class="font-editorial text-xl">Other periods in ${escapeHtml(f.name)}’s life</h3>
    ${f.periods.map(p => `<p><strong>${escapeHtml(p.label)}</strong> · ${escapeHtml(p.note)}</p>
      <p class="text-xs text-muted">${sourceLink(p)}</p>`).join('')}
    <p class="text-xs text-muted">These accounts are separate from the day below and excluded from its totals.</p>
  </section>`;
}

function renderMoment() {
  const panel = el('at-time');
  const rows = el('moment-rows');
  const clock = el('moment');
  const figures = state.compareIds.map(id => FIGURES.find(f => f.id === id)).filter(Boolean);
  if (state.userOverlayEnabled) {
    const schedule = buildUserScheduleBlocks();
    if (schedule.length) figures.push({ name: 'Your schedule', schedule });
  }
  panel.hidden = !figures.length;
  const active = panel.open && !panel.hidden && clock.value && clock.validity.valid;
  el('comparison-rows').classList.toggle('inspecting-time', !!active);
  if (!active) {
    rows.textContent = clock.value ? '' : 'Enter a time to compare routines.';
    return;
  }
  const minute = parseClock(clock.value);
  el('comparison-rows').style.setProperty('--moment', (minute / 1440 * 100) + '%');
  rows.innerHTML = figures.map(f => {
    const b = activityAt(f.schedule, minute);
    const label = f.id
      ? '<button type="button" class="index-link" data-open-detail="' + escapeHtml(f.id) + '">' + escapeHtml(f.name) + '</button>'
      : escapeHtml(f.name);
    if (!b) return '<div><strong>' + label + '</strong><span>Activity unknown</span></div>';
    const title = b.category === 'Unknown' ? 'Activity unknown' : b.title;
    const note = f.id && b.category !== 'Unknown' ? ' · ' + timing(b, f) : '';
    return '<div><strong>' + label + '</strong><span>' + escapeHtml(title) +
      '<small>' + formatRange(b.start, b.end) + escapeHtml(note) + '</small></span></div>';
  }).join('');
}

function bindMoment() {
  const clock = el('moment');
  el('at-time').addEventListener('toggle', renderMoment);
  clock.addEventListener('input', renderMoment);
  for (const [id, delta] of [['earlier', -30], ['later', 30]]) {
    el(id).addEventListener('click', () => {
      clock.value = stepClock(clock.value || '09:00', delta);
      renderMoment();
    });
  }
  el('at-now').addEventListener('click', () => {
    const now = new Date();
    clock.value = pad2(now.getHours()) + ':' + pad2(now.getMinutes());
    renderMoment();
  });
}

function bindAdditionalControls() {
  bindMoment();
  window.matchMedia('(max-width: 767px)').addEventListener('change', () => {
    const inspector = el('timeline-inspector');
    if (el('comparison-rows').contains(inspector)) el('at-time').before(inspector);
  });
  el('keep-comparison').addEventListener('click', () => {
    state.shared = false;
    persistState(true);
    syncRoute();
    renderComparison();
    el('share-compare').focus();
    showToast('Comparison and work mode saved.');
  });
  el('restore-comparison').addEventListener('click', () => {
    state.shared = false;
    state.compareIds = [...preferences.compareIds];
    state.workMode = preferences.workMode;
    state.highlightedCategory = null;
    syncRoute();
    renderAtlas();
  });
  el('more-results').addEventListener('click', () => {
    const start = state.pageLimit;
    state.pageLimit += 24;
    renderDirectory();
    el('directory-grid').children[start]?.querySelector('button[data-open-detail]')?.focus();
  });
  el('skip-directory').addEventListener('click', e => {
    e.preventDefault();
    el('directory-end').focus();
  });
  el('return-search').addEventListener('click', () => el('search-input').focus());
  for (const id of ['sleep-pattern', 'other-periods']) {
    el(id).addEventListener('change', () => {
      state.sleepPattern = el('sleep-pattern').value;
      state.otherPeriods = el('other-periods').checked;
      renderFilters();
      renderDirectory();
    });
  }
  el('match-list').addEventListener('click', e => {
    if (!e.target.closest('#compare-matches')) return;
    const blocks = buildUserScheduleBlocks();
    if (!blocks.length) return;
    state.compareIds = closestSchedules(blocks, FIGURES).slice(0, 3).map(x => x.f.id);
    persistState();
    renderComparison();
    renderDirectory();
    el('comparison-rows').querySelector('[data-open-detail]')?.focus();
  });
}

function renderMatches(blocks) {
  const wrap = el('match-list');
  if (!blocks.length) {
    wrap.innerHTML = '';
    return;
  }
  const open = wrap.querySelector('details')?.open;
  const matches = closestSchedules(blocks, FIGURES).slice(0, 3);
  wrap.innerHTML = `<details ${open ? 'open' : ''}><summary>Closest routines by work and sleep</summary>
    <p class="note">For work and sleep separately, we divide shared time by time either person spends on that activity. Each contributes half the score. Only eligible reconstructed days qualify.</p>
    <div class="grid md:grid-cols-3 gap-2 my-3">
      ${matches.map(({ f, score, shared }) => `<div>${profileButton(f)}
        <strong>${Math.round(score * 100)}%</strong> · ${formatDuration(shared.Work)} work and ${formatDuration(shared.Sleep)} sleep overlap</div>`).join('')}
    </div>
    <button class="small-action" id="compare-matches" type="button">Replace comparison with these three</button>
  </details>`;
}

function renderTimeList(figures, personal) {
  const wrap = el('time-list');
  const list = figures.slice();
  if (personal.length) list.push({ name: 'Your schedule', id: '__user__', schedule: personal });
  const open = wrap.querySelector('details')?.open;
  wrap.innerHTML = list.length ? `<details ${open ? 'open' : ''}>
    <summary>Browse every time block as a list</summary>
    ${list.map(f => `<h3 class="font-editorial text-xl mt-3">${escapeHtml(f.name)}</h3>
      ${f.schedule.map((b, i) => `<details>
        <summary data-inspect-person="${escapeHtml(f.id)}" data-inspect-idx="${i}">
          <time>${formatRange(b.start, b.end)}</time> · ${escapeHtml(b.title)}
        </summary>
        <p>${escapeHtml(b.category)} · ${formatDuration(b.end - b.start)} · ${escapeHtml(b.detail)}
        ${f.source ? `<br>${blockLabel(b, f)} · ${escapeHtml(period(f))} · ${sourceLink(f)}` : ''}</p>
      </details>`).join('')}`).join('')}
  </details>` : '';
}

function evidenceDetails(list, category = 'Work', compact = false) {
  const { people, checked, total, percent } = activityEvidence(list, category);
  if (!total) return '';
  const label = `Reported timing covers ${formatDuration(checked)} of ${formatDuration(total)} ${category.toLowerCase()} (${percent}%)`;
  const caption = compact ? `${percent}% of ${category.toLowerCase()} time reported` : label;
  if (!people.length) return `<p class="note">${compact ? 'All times estimated' : label}</p>`;
  return `<details class="analysis">
    <summary>${caption}</summary>
    ${compact ? `<p class="note">${label}</p>` : ''}
    <p class="note">${people.length} of ${list.length} profiles contribute checked ${category.toLowerCase()} intervals. This measures what we have documented in the atlas. Other accounts may exist.</p>
    <div class="table-scroll mt-2" tabindex="0" role="region" aria-label="Reported ${category.toLowerCase()} intervals">
      ${people.map(({ f, reported }) => `<article class="py-2 border-t border-rule">${profileButton(f)}
        <ul>${reported.map(b => `<li>${formatRange(b.start, b.end)} · ${escapeHtml(b.title)}</li>`).join('')}</ul>
        <p class="note">${sourceLink(f)}</p>
      </article>`).join('')}
    </div>
  </details>`;
}

function dataTable(caption, columns, rows) {
  return `<div class="table-scroll" role="region" tabindex="0" aria-label="${escapeHtml(caption)}">
    <table><caption class="sr-only">${escapeHtml(caption)}</caption>
    <thead><tr>${columns.map(c => `<th scope="col">${escapeHtml(c)}</th>`).join('')}</tr></thead>
    <tbody>${rows.map(cells => `<tr>${cells.map((v, i) => i === 0
      ? `<th scope="row">${v}</th>` : `<td>${v}</td>`).join('')}</tr>`).join('')}</tbody>
    </table></div>`;
}

function sensitivityPanel(scope) {
  const records = matchedWork(archive, scope);
  const groups = PROFESSIONS.slice(1).map(name => {
    const rows = records.filter(x => x.f.profession === name);
    if (!rows.length) return '';
    const medians = ['all', 'craft'].map(key => {
      const values = rows.map(r => r[key]);
      const range = medianRange(values);
      const bounds = range && [...new Set(range)].map(formatDuration).join(' to ');
      return `<div>${key === 'all' ? 'All work' : 'Primary craft'}
        <strong class="block">${formatDuration(calcStats(values).median)}</strong>
        <span class="note">${bounds || 'Too few cases'}</span></div>`;
    });
    const people = rows.slice().sort((a, b) => a.craft - b.craft).map(r =>
      [profileButton(r.f), formatDuration(r.all), formatDuration(r.craft)]);
    return `<div class="py-3 border-t border-rule">
      <div class="group-row"><h4><strong>${escapeHtml(name)}</strong> (n = ${rows.length})</h4>${medians.join('')}</div>
      <details><summary>Inspect ${rows.length} routines</summary>
        ${dataTable(name, ['Person', 'All work', 'Craft'], people)}
        <strong>All work</strong>${evidenceDetails(rows.map(r => projectedDay(archive.find(f => f.id === r.f.id), 'all')))}
        <strong>Primary craft</strong>${evidenceDetails(rows.map(r => r.f))}
      </details>
    </div>`;
  });
  return `<details class="mt-2"><summary>How do the medians change for the same people?</summary>
    <p class="mb-3">Only people eligible under both definitions appear here. Bold numbers give daily medians.
    The range below each median shows what happens when you omit one person at a time.</p>
    ${groups.join('')}</details>`;
}

function renderSmallEras(eras, people) {
  const groups = eras.map(era => people.filter(f => f.era === era)).filter(g => g.length && g.length < 5);
  el('small-eras').innerHTML = groups.length ? `<p class="note">Groups with fewer than five people appear individually.</p>
    ${groups.map(g => `<h3 class="mt-2">${escapeHtml(g[0].era)} · n = ${g.length}</h3>
      ${g.map(f => `<div class="person">${profileButton(f)}${formatDuration(f.sleep)} sleep · ${formatDuration(f.work)} work · ${formatDuration(f.exercise)} exercise</div>`).join('')}`).join('')}` : '';
}

function compositeText(b) {
  return `${formatRange(b.start, b.end)} · ${b.category} · ${b.pct}% at an average checkpoint · ${b.throughout} of ${b.n} throughout${b.tied ? ' · Includes a tie' : ''}`;
}

function tieMarks(b) {
  return b.slots.map((s, i) => s.leaders.length > 1
    ? `<span class="tied" aria-hidden="true" style="left:${100 * i / b.slots.length}%;width:${100 / b.slots.length}%"></span>` : '').join('');
}

function renderCompositeInfo(blocks, list) {
  const examples = representativeDays(list);
  const slots = blocks.flatMap(b => b.slots);
  const categories = Object.keys(purposes).filter(c => slots.some(s => s.counts[c]));
  const rows = slots.map(s => [formatHour(s.time), escapeHtml(s.leaders.join(' / ')), ...categories.map(c => s.counts[c])]);
  const exports = consensusSchedule(blocks, list);
  el('export-avg-ics-btn').disabled = !exports.length;
  el('composite-info').innerHTML = `
    <p class="note">${exports.length ? 'Calendar export includes only intervals where the same majority shares the activity throughout. Other times stay open.' : 'No interval has continuous majority agreement for export.'}</p>
    <div class="person">
      ${examples.length ? `<h3 class="font-editorial text-xl">Most representative ${examples.length === 1 ? 'routine' : 'routines'}</h3>
        ${examples.map(x => profileButton(x.f)).join('')}
        <p>${formatDuration(examples[0].hours)} of daily agreement on average with other people in this group. Every minute counts equally, including sleep.</p>` : 'A representative routine needs at least two people.'}
    </div>
    ${evidenceDetails(list)}
    <details class="time-list"><summary>Inspect each block</summary>
      ${blocks.map((b, i) => `<details><summary data-avg-idx="${i}">${escapeHtml(compositeText(b))}</summary>
        <p>${b.slots.map(s => `${formatHour(s.time)} · ${s.high} of ${b.n} · ${escapeHtml(s.leaders.join(' tied with '))}`).join('<br>')}</p>
      </details>`).join('')}
    </details>
    <details><summary>All 48 checkpoints and ties</summary>
      <p>Counts at each midpoint. A striped slot has multiple leaders. The bar continues the previous activity if it still leads, otherwise it uses the first tied category in the table.</p>
      ${dataTable('People by activity', ['Time', 'Leaders', ...categories], rows)}
    </details>`;
}

let chartLibrary;

function loadCharts() {
  if (!chartLibrary) {
    chartLibrary = new Promise(resolve => {
      const script = document.createElement('script');
      script.src = 'https://cdn.jsdelivr.net/npm/chart.js@4.4.1/dist/chart.umd.min.js';
      script.onload = () => resolve(typeof Chart !== 'undefined');
      script.onerror = () => resolve(false);
      document.head.append(script);
    });
  }
  return chartLibrary;
}

function makeChart(canvas, config) {
  const { labels, datasets } = config.data;
  const title = canvas.parentElement.parentElement.querySelector('h2')?.textContent || 'Chart';
  const scatter = config.type === 'scatter';
  const hourly = canvas.id === 'chart-hourly-curve';
  const hours = ['chart-profession', 'chart-era'].includes(canvas.id);
  const headings = scatter ? ['Name', 'Timing', 'Sleep (h)', 'Work (h)']
    : [hourly ? 'Time' : 'Group', ...datasets.map(d => d.label + (hourly ? ' (%)' : hours ? ' (h)' : ''))];
  const rows = scatter
    ? datasets.flatMap(d => d.data.map(p => [escapeHtml(p.name), escapeHtml(d.label), p.x, p.y]))
    : labels.map((label, i) => [escapeHtml(label), ...datasets.map(d => d.data[i] ?? 'See profiles')]);
  const id = canvas.id + '-table';
  const details = el(id) || document.createElement('details');
  details.id = id;
  details.className = 'analysis chart-data';
  details.innerHTML = `<summary>View data table</summary>${dataTable(title, headings, rows)}`;
  canvas.parentElement.after(details);
  canvas.setAttribute('aria-hidden', 'true');
  if (typeof Chart !== 'undefined') return new Chart(canvas, config);
  canvas.parentElement.hidden = true;
  let destroyed = false, instance;
  loadCharts().then(available => {
    if (destroyed) return;
    if (!available) {
      details.open = true;
      return;
    }
    canvas.parentElement.hidden = false;
    instance = new Chart(canvas, config);
  });
  return { destroy() { destroyed = true; instance?.destroy(); } };
}

function inspectBlock(segment, inline = false) {
  if (!segment) return;
  const { avgIdx, inspectPerson, inspectIdx } = segment.dataset;
  if (avgIdx !== undefined) {
    el('avg-sched-inspector').textContent = compositeText(lastCompositeBlocks[Number(avgIdx)]);
    return;
  }
  const f = inspectPerson === '__user__' ? { name: 'Your schedule', schedule: buildUserScheduleBlocks() }
    : FIGURES.find(f => f.id === inspectPerson);
  if (!f?.schedule[inspectIdx]) return;
  const inspector = el('timeline-inspector');
  const track = segment.closest('.day-track');
  if (track && window.matchMedia('(max-width: 767px)').matches) {
    if (!inline && !track.contains(inspector)) return;
    if (!track.contains(inspector)) {
      const top = track.getBoundingClientRect().top;
      track.append(inspector);
      const shift = track.getBoundingClientRect().top - top;
      if (shift) window.scrollBy({ top: shift, behavior: 'instant' });
    }
  } else if (el('comparison-rows').contains(inspector)) {
    el('at-time').before(inspector);
  }
  updateInspector(f.name, f.schedule[inspectIdx], f.schedule);
  if (inline && track?.contains(inspector)) {
    const top = inspector.getBoundingClientRect().top;
    if (innerHeight - top < 160) track.scrollIntoView({ block: 'start' });
  }
}

function clearTimeline(bar) {
  for (const key of ['role', 'tabindex', 'aria-label', 'aria-valuemin', 'aria-valuemax', 'aria-valuenow', 'aria-valuetext']) {
    bar.removeAttribute(key);
  }
  bar.onfocus = bar.onkeydown = bar.onmouseleave = bar.onmousemove = bar.onclick = null;
}

function bindTimeline(bar, name) {
  const blocks = [...bar.querySelectorAll('.timeline-segment')];
  if (!blocks.length) return;
  bar.tabIndex = 0;
  bar.setAttribute('role', 'slider');
  bar.setAttribute('aria-label', name + ' · use arrow keys to browse activities');
  bar.setAttribute('aria-valuemin', 1);
  bar.setAttribute('aria-valuemax', blocks.length);
  let current = 0;
  let hovering = null;
  function select(index, inspect = true, inline = false) {
    blocks[current].classList.remove('timeline-current');
    current = Math.max(0, Math.min(blocks.length - 1, index));
    blocks[current].classList.add('timeline-current');
    bar.setAttribute('aria-valuenow', current + 1);
    bar.setAttribute('aria-valuetext', blocks[current].title);
    if (inspect) inspectBlock(blocks[current], inline);
  }
  select(0, false);
  bar.onfocus = () => {
    if (bar.matches(':focus-visible')) select(current, true, true);
  };
  bar.onkeydown = e => {
    const keys = { ArrowLeft: current - 1, ArrowRight: current + 1, ArrowDown: current - 1,
      ArrowUp: current + 1, Home: 0, End: blocks.length - 1 };
    if (!Object.hasOwn(keys, e.key)) return;
    e.preventDefault();
    select(keys[e.key], true, true);
  };
  bar.onmouseleave = () => { hovering = null; };
  bar.onmousemove = bar.onclick = e => {
    const i = blocks.indexOf(e.target.closest('.timeline-segment'));
    if (e.type === 'mousemove' && (i === hovering || bar.matches(':focus-visible') ||
        (bar.closest('.day-track') && window.matchMedia('(max-width: 767px)').matches))) return;
    hovering = i;
    if (i >= 0) select(i, true, e.type === 'click');
  };
}
