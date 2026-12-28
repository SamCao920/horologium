'use strict';

const archive = [];
const purposes = {
  Sleep: '#84a6c5',
  Work: '#e6bf7c',
  'Other work': '#b38c57',
  Exercise: '#86b294',
  Leisure: '#6c697e',
  Meals: '#d68672',
  Personal: '#c9b5c9',
  Unknown: '#fafafa'
};

function normalizeSearch(value) {
  return value.normalize('NFKD').replace(/\p{Mark}/gu, '').toLowerCase()
    .replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim();
}

function projectedDay(figure, mode) {
  const schedule = figure.schedule.map(b => ({
    ...b, purpose: b.category,
    category: mode === 'all' && b.category === 'Other work' ? 'Work' : b.category
  }));
  const chronotype = figure.chronotype === 'Biphasic Sleeper' ? 'Unclassified' : figure.chronotype;
  return { ...figure, schedule, chronotype, sleepEpisodes: intervals(schedule, 'Sleep').length };
}

function emptyTotals() {
  return Object.fromEntries(Object.keys(purposes).map(k => [k, 0]));
}

function computeTotals(schedule) {
  const totals = emptyTotals();
  for (const b of schedule) totals[b.category] += b.end - b.start;
  return totals;
}

function reportedHours(f) {
  return f.schedule.reduce((n, b) => n + (b.reported ? b.end - b.start : 0), 0);
}

function intervals(schedule, category) {
  const result = [];
  for (const b of schedule) {
    if (b.category !== category) continue;
    if (result.at(-1)?.end === b.start) result.at(-1).end = b.end;
    else result.push({ start: b.start, end: b.end });
  }
  if (result.length > 1 && result[0].start === 0 && result.at(-1).end === 24) {
    const first = result.shift();
    result.at(-1).end += first.end;
  }
  return result.map(b => ({ ...b, duration: b.end - b.start }));
}

function mainSleep(f) {
  const episodes = intervals(f.schedule, 'Sleep');
  const chosen = episodes.find(b => b.start === f.mainSleepStart)
    ?? episodes.sort((a, b) => b.duration - a.duration)[0];
  return { bedtime: chosen.start, wake: chosen.end % 24 };
}

function medianBedtime(values) {
  const times = values.map(h => h < 12 ? h + 24 : h).sort((a, b) => a - b);
  const i = Math.floor(times.length / 2);
  return (times.length % 2 ? times[i] : (times[i - 1] + times[i]) / 2) % 24;
}

function analyzeFigureMetrics(f) {
  const t = computeTotals(f.schedule);
  const { wake, bedtime } = mainSleep(f);
  const runs = intervals(f.schedule, 'Work');
  const delays = runs.map(b => (b.start - wake + 24) % 24);
  const wakeToWork = delays.length ? Math.min(...delays) : null;
  return {
    ...f, sleep: t.Sleep, work: t.Work, exercise: t.Exercise, leisure: t.Leisure,
    meals: t.Meals, other: t['Other work'], personal: t.Personal, unknown: t.Unknown,
    wake, bedtime, workBlockCount: runs.length, sessions: runs.map(b => b.duration),
    longestSprint: Math.max(0, ...runs.map(b => b.duration)),
    firstWork: wakeToWork === null ? null : (wake + wakeToWork) % 24,
    wakeToWork, workSleepRatio: t.Work / t.Sleep
  };
}

function calcStats(arr) {
  const sorted = arr.slice().sort((a, b) => a - b);
  const n = sorted.length;
  if (!n) return { mean: null, median: null, sd: null, min: null, max: null };
  const mean = sorted.reduce((acc, v) => acc + v, 0) / n;
  const mid = Math.floor(n / 2);
  const median = n % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
  const variance = sorted.reduce((acc, v) => acc + Math.pow(v - mean, 2), 0) / n;
  const sd = Math.sqrt(variance);
  return { mean, median, sd, min: sorted[0] || 0, max: sorted[n - 1] || 0 };
}

function workSummary(group) {
  const sessions = group.flatMap(f => f.sessions);
  return {
    people: group.length,
    sessions: sessions.length,
    daily: calcStats(group.map(f => f.work)).median,
    longest: calcStats(group.map(f => f.longestSprint)).median,
    pooled: calcStats(sessions).median
  };
}

function behaviorSample(list) {
  return list.filter(f => !f.exclusion && !f.schedule.some(b => b.category === 'Unknown')
    && f.schedule.some(b => b.category === 'Work'));
}

function byScope(list, scope) {
  const sample = behaviorSample(list);
  if (scope === 'clocked') return sample.filter(f => f.originalSelection);
  if (scope === 'reported') return list.filter(f => !f.exclusion && reportedHours(f) > 0);
  return sample;
}

function parseClock(value) {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) throw Error('Fill in each required time.');
  const [hour, minute] = value.split(':').map(Number);
  return hour * 60 + minute;
}

function personalDay(settings) {
  const slots = Array(1440).fill('Personal');
  function mark(start, end, type, expected) {
    const length = (end - start + 1440) % 1440;
    if (!length) throw Error('Start and end times must differ.');
    for (let i = 0; i < length; i++) {
      const index = (start + i) % 1440;
      if (slots[index] !== expected) {
        throw Error(type === 'Meals' ? 'Lunch must fit inside the work period.' : 'Work and sleep overlap. Check the times.');
      }
      slots[index] = type;
    }
  }
  mark(parseClock(settings.sleep), parseClock(settings.wake), 'Sleep', 'Personal');
  mark(parseClock(settings.workStart), parseClock(settings.workEnd), 'Work', 'Personal');
  if (settings.lunch) {
    mark(parseClock(settings.lunchStart), parseClock(settings.lunchEnd), 'Meals', 'Work');
    if (!slots.includes('Work')) throw Error('Lunch must leave some time for work.');
  }
  const blocks = [];
  let start = 0;
  for (let i = 1; i <= 1440; i++) {
    if (slots[i] === slots[start]) continue;
    const category = slots[start];
    const title = { Work: 'Work', Meals: 'Lunch', Sleep: 'Sleep', Personal: 'Unscheduled' }[category];
    blocks.push({ start: start / 60, end: i / 60, category, title, scheduled: category !== 'Personal',
      detail: category === 'Personal' ? 'Free time. Omitted from the calendar.' : 'Your schedule' });
    start = i;
  }
  return blocks;
}

function cleanIds(values, list, limit = Infinity) {
  const known = new Set(list.map(f => f.id));
  return [...new Set(values.filter(id => known.has(id)))].slice(0, limit);
}

function comparisonLink(url, ids, mode) {
  const target = new URL(url);
  if (target.hostname === 'horologium-9bi.pages.dev') target.hostname = 'hours.fangyuancao.me';
  target.search = '';
  target.hash = new URLSearchParams({ compare: ids.join(','), work: mode });
  return target.href;
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function formatHour(h) {
  const minutes = ((Math.round(h * 60) % 1440) + 1440) % 1440;
  const hour = Math.floor(minutes / 60);
  return (hour % 12 || 12) + ':' + pad2(minutes % 60) + (hour >= 12 ? ' PM' : ' AM');
}

function formatDuration(h) {
  const minutes = Math.round(h * 60);
  if (minutes < 60 && minutes) return minutes + ' min';
  return Math.floor(minutes / 60) + 'h' + (minutes % 60 ? ' ' + minutes % 60 + 'm' : '');
}

function calendarBlocks(figure, { workOnly = false } = {}) {
  return figure.schedule.filter(b => b.category !== 'Unknown' && b.scheduled !== false && (!workOnly || b.category === 'Work'));
}

function icsEscape(value) {
  return String(value).replace(/[\\;,]/g, '\\$&').replace(/\r\n?|\n/g, '\\n');
}

function foldLine(line) {
  let out = '', length = 0;
  const encoder = new TextEncoder();
  for (const c of line) {
    const size = encoder.encode(c).length;
    if (length + size > 75) {
      out += '\r\n ';
      length = 1;
    }
    out += c;
    length += size;
  }
  return out;
}

function calendarPreview(figure, options = {}) {
  const blocks = calendarBlocks(figure, options);
  const hours = blocks.reduce((n, b) => n + b.end - b.start, 0);
  const busy = options.busy ?? (figure.id === 'personal');
  return { blocks, busy, busyHours: busy ? hours : 0 };
}

function generateICS(figure, date, count = 1, options = {}) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || ![1, 7, 30].includes(count)) throw Error('Choose a date and duration.');
  const [y, m, d] = date.split('-').map(Number);
  const base = new Date(Date.UTC(y, m - 1, d));
  if (base.toISOString().slice(0, 10) !== date) throw Error('Choose a valid date.');
  const clock = h => new Date(base.getTime() + Math.round(h * 60) * 60000)
    .toISOString().slice(0, 19).replace(/[-:]/g, '');
  const stamp = new Date().toISOString().slice(0, 19).replace(/[-:]/g, '') + 'Z';
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//How They Spent Their Day//Daily Routines//EN',
    'CALSCALE:GREGORIAN', 'X-WR-CALNAME:' + icsEscape(figure.name)];
  const { blocks, busy } = calendarPreview(figure, options);
  if (!blocks.length) throw Error('No matching events to export.');
  const exportId = crypto.randomUUID();
  for (const block of blocks) {
    const start = clock(block.start);
    const status = figure.exclusion || (block.reported ? 'Reported interval' : figure.source ? 'Reconstruction' : '');
    const detail = [block.detail, status, figure.period, figure.source?.citation, figure.source?.locator, figure.source?.url].filter(Boolean).join(' · ');
    lines.push('BEGIN:VEVENT', 'UID:' + exportId + '-' + start + '@horologium-9bi.pages.dev',
      'TRANSP:' + (busy ? 'OPAQUE' : 'TRANSPARENT'),
      'DTSTAMP:' + stamp, 'DTSTART:' + start, 'DTEND:' + clock(block.end));
    if (count > 1) lines.push('RRULE:FREQ=DAILY;COUNT=' + count);
    lines.push('SUMMARY:' + icsEscape(figure.name + ' · ' + block.title),
      'DESCRIPTION:' + icsEscape(detail), 'CATEGORIES:' + icsEscape(block.category), 'END:VEVENT');
  }
  return [...lines, 'END:VCALENDAR'].map(foldLine).join('\r\n') + '\r\n';
}
