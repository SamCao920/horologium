'use strict';

const searchCache = new WeakMap();

function searchIndex(f) {
  if (searchCache.has(f)) return searchCache.get(f);
  const parts = [];
  const add = (label, value, title = '') => {
    if (value) parts.push({ label, value, text: normalizeSearch(value), title: normalizeSearch(title) });
  };
  add('Name', f.name);
  add('Profile', [f.profession, f.era, f.chronotype, f.years].join(' · '));
  add('Habits', f.habits.join(' · '));
  for (const b of f.schedule) {
    add(formatHour(b.start), [b.title, b.detail, ...(b.tags || [])].filter(Boolean).join(' · '), b.title);
  }
  if (f.quoteStatus === 'verified') {
    add('Quotation', f.quote);
    add('Source', f.quoteSource);
  }
  add('Biography', f.bio);
  add('Period', f.period);
  add('Context', f.context);
  for (const p of f.periods || []) {
    add(p.label, p.note);
    add('Source', p.source.citation);
    add('Source', p.source.locator);
  }
  add('Source', f.source.citation);
  add('Source', f.source.locator);
  const index = { parts, text: parts.map(p => p.text).join(' ') };
  searchCache.set(f, index);
  return index;
}

function searchText(f) {
  return searchIndex(f).text;
}

function searchMatch(f, query) {
  const { parts, text } = searchIndex(f);
  const name = parts[0].text;
  if (name.includes(query)) return { rank: name === query ? 0 : 1 };
  const phrase = text.includes(query);
  const words = query.split(' ');
  if (!phrase && !words.every(word => text.includes(word))) return null;
  const terms = words.filter(word => !name.includes(word));
  const part = parts.find(p => p.title.includes(query)) ||
    parts.find(p => p.text.includes(query)) ||
    parts.find(p => terms.some(term => p.title.includes(term))) ||
    parts.find(p => terms.some(term => p.text.includes(term)));
  if (!part) return { rank: 1 };
  const token = part.text.includes(query) ? query : terms.find(term => part.text.includes(term));
  const limit = Math.max(148, token.length + 70);
  const match = part.text.indexOf(token);
  const offset = Math.max(0, Math.min(match - 50, part.value.length - limit));
  const start = part.value.lastIndexOf(' ', offset) + 1;
  const boundary = part.value.indexOf(' ', start + limit);
  const end = boundary < 0 ? part.value.length : boundary;
  const excerpt = part.value.slice(start, end);
  return {
    rank: phrase ? 2 : 3, label: part.label,
    excerpt: (start ? '…' : '') + excerpt + (end < part.value.length ? '…' : '')
  };
}

function activityAt(schedule, minute) {
  return schedule.find(b => Math.round(b.start * 60) <= minute && minute < Math.round(b.end * 60));
}

function stepClock(value, delta) {
  const minutes = (parseClock(value) + delta + 1440) % 1440;
  return pad2(Math.floor(minutes / 60)) + ':' + pad2(minutes % 60);
}

function activityEvidence(list, category = 'Work') {
  const people = [];
  let total = 0, checked = 0;
  for (const f of list) {
    const blocks = f.schedule.filter(b => b.category === category);
    total += blocks.reduce((sum, b) => sum + b.end - b.start, 0);
    const reported = blocks.filter(b => b.reported);
    if (reported.length) people.push({ f, reported });
    checked += reported.reduce((sum, b) => sum + b.end - b.start, 0);
  }
  return { total, checked, people, percent: total ? (100 * checked / total).toFixed(1) : null };
}

function matchedWork(records, scope) {
  const rows = byScope(records.map(f => projectedDay(f, 'craft')), scope);
  return rows.map(f => {
    const t = computeTotals(f.schedule);
    return { f, craft: t.Work, all: t.Work + t['Other work'] };
  });
}

function medianRange(values) {
  if (values.length < 2) return null;
  const sorted = values.slice().sort((a, b) => a - b);
  return [calcStats(sorted.slice(0, -1)).median, calcStats(sorted.slice(1)).median];
}

function computeCategoryOverlap(schedA, schedB, category) {
  let overlap = 0;
  for (const a of schedA) {
    if (a.category !== category) continue;
    for (const b of schedB) {
      if (b.category !== category) continue;
      overlap += Math.max(0, Math.min(a.end, b.end) - Math.max(a.start, b.start));
    }
  }
  return overlap;
}

function closestSchedules(schedule, list) {
  const user = computeTotals(schedule);
  return behaviorSample(list).map(f => {
    const t = computeTotals(f.schedule);
    const shared = {};
    let score = 0;
    for (const cat of ['Work', 'Sleep']) {
      shared[cat] = computeCategoryOverlap(schedule, f.schedule, cat);
      score += shared[cat] / (user[cat] + t[cat] - shared[cat]) / 2;
    }
    return { f, score, shared };
  }).sort((a, b) => b.score - a.score || a.f.name.localeCompare(b.f.name));
}

// Each pair contributes agreement only where the two schedules have the same purpose.
function representativeDays(list) {
  if (list.length < 2) return [];
  const sums = Array(list.length).fill(0);
  for (let i = 0; i < list.length; i++) {
    for (let j = 0; j < i; j++) {
      const left = list[i].schedule, right = list[j].schedule;
      let a = 0, b = 0, hours = 0;
      while (a < left.length && b < right.length) {
        const x = left[a], y = right[b];
        if (x.category === y.category) hours += Math.min(x.end, y.end) - Math.max(x.start, y.start);
        if (x.end <= y.end) a++;
        if (y.end <= x.end) b++;
      }
      sums[i] += hours;
      sums[j] += hours;
    }
  }
  const best = Math.max(...sums);
  return list.filter((_, i) => sums[i] === best).map(f => ({ f, hours: best / (list.length - 1) }));
}

function continuousCount(list, category, start, end) {
  return list.filter(f => f.schedule.every(b =>
    b.end <= start || b.start >= end || b.category === category
  )).length;
}

function buildCompositeSchedule(list) {
  if (!list.length) return [];
  const blocks = [];
  for (let start = 0; start < 24; start += 0.5) {
    const time = start + 0.25;
    const counts = emptyTotals();
    for (const f of list) counts[f.schedule.find(b => b.start <= time && b.end > time).category]++;
    const high = Math.max(...Object.values(counts));
    const leaders = Object.keys(counts).filter(cat => counts[cat] === high);
    const previous = blocks.at(-1);
    // Continue an adjacent winning activity across a tie, preserving every co-leader.
    const category = leaders.includes(previous?.category) ? previous.category : leaders[0];
    if (category !== previous?.category) blocks.push({ start, category, slots: [], n: list.length });
    const block = blocks.at(-1);
    block.slots.push({ time, counts, leaders, high });
    block.end = start + 0.5;
  }
  return blocks.map(b => {
    const hits = b.slots.reduce((sum, slot) => sum + slot.high, 0);
    return { ...b, pct: Math.round(100 * hits / (list.length * b.slots.length)),
      throughout: continuousCount(list, b.category, b.start, b.end),
      tied: b.slots.some(slot => slot.leaders.length > 1) };
  });
}

// Only export intervals where a strict majority shares the activity throughout.
function consensusSchedule(blocks, list) {
  const result = [];
  for (const b of blocks) {
    for (const slot of b.slots) {
      if (slot.high <= list.length / 2) continue;
      const start = slot.time - 0.25, end = slot.time + 0.25;
      const count = from => continuousCount(list, b.category, from, end);
      if (count(start) <= list.length / 2) continue;
      const last = result.at(-1);
      if (last?.end === start && last.category === b.category && count(last.start) > list.length / 2) {
        last.end = end;
      } else {
        result.push({ start, end, category: b.category, title: b.category });
      }
      const item = result.at(-1);
      item.detail = `${count(item.start)} of ${list.length} reconstructed schedules agree throughout this interval.`;
    }
  }
  return result;
}

function savedView(state, previous, rememberMode) {
  if (state.shared) return previous;
  return { compareIds: [...state.compareIds], workMode: rememberMode ? state.workMode : previous.workMode };
}

function viewHash(state) {
  const params = new URLSearchParams();
  if (state.activeDetailId) params.set('figure', state.activeDetailId);
  if (state.activeView === 'stats') {
    params.set('stats', '');
    if (state.avgSubgroup !== 'all') params.set('group', state.avgSubgroup);
    if (state.statsScope !== 'all') params.set('scope', state.statsScope);
  }
  if (state.shared) params.set('compare', state.compareIds.join(','));
  if (state.shared || state.activeDetailId || state.activeView === 'stats' || state.workMode !== 'all') {
    params.set('work', state.workMode);
  }
  return params.toString().replace(/(^|&)stats=/, '$1stats');
}

function viewFromHash(hash, preferences, groups, records) {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  const shared = params.has('compare');
  return {
    shared,
    compareIds: shared ? cleanIds(params.get('compare').split(','), records, 3) : [...preferences.compareIds],
    workMode: ['craft', 'all'].includes(params.get('work')) ? params.get('work') : preferences.workMode,
    avgSubgroup: groups.includes(params.get('group')) ? params.get('group') : 'all',
    statsScope: ['reported', 'clocked'].includes(params.get('scope')) ? params.get('scope') : 'all',
    activeView: params.has('stats') ? 'stats' : 'atlas',
    figure: params.get('figure')
  };
}
