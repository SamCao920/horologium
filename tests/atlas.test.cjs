'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { runInThisContext } = require('node:vm');

const read = file => readFileSync(join(__dirname, '..', file), 'utf8');
const scripts = Array.from(read('index.html').matchAll(/<script defer src="([^":]+\.js)"/g), match => match[1]);
for (const file of scripts) {
  if (file !== 'app.js') runInThisContext(read(file), { filename: file });
}

const get = (id, mode = 'all') => projectedDay(archive.find(f => f.id === id), mode);
const metrics = (id, mode) => analyzeFigureMetrics(get(id, mode));
const classic = { wake: '07:00', sleep: '23:00', workStart: '09:00', workEnd: '17:00' };
const lunch = { ...classic, lunch: true, lunchStart: '12:30', lunchEnd: '13:15' };

test('the static page loads every record once and points to a reference for each', () => {
  assert.equal(scripts[0], 'core.js');
  assert.equal(scripts.at(-1), 'app.js');
  assert.equal(archive.length, 250);
  assert.equal(new Set(archive.map(f => f.id)).size, archive.length);
  for (const f of archive) {
    assert.match(f.id, /^[a-z0-9-]+$/);
    assert.ok(f.source.citation && f.source.locator && f.name);
    assert.equal(new URL(f.source.url).protocol, 'https:');
    assert.ok(['verified', 'unverified', 'paraphrase'].includes(f.quoteStatus));
    if (f.originalSelection || reportedHours(f)) assert.doesNotMatch(f.source.locator, /^Search /);
    if (reportedHours(f)) {
      assert.ok(f.period);
      assert.doesNotMatch(f.source.locator, /Contents only|publisher record/i);
    }
  }
});

test('every minute has one purpose, in either interpretation of work', () => {
  for (const f of archive) {
    let t = 0;
    for (const b of f.schedule) {
      assert.equal(b.start, t, f.id);
      assert.ok(b.end > b.start && Number.isInteger(60 * b.end), f.id);
      assert.ok(Object.hasOwn(purposes, b.category) && b.title && b.detail, f.id);
      assert.ok(!b.reported || b.category !== 'Unknown');
      t = b.end;
    }
    assert.equal(t, 24, f.id);
    for (const mode of ['all', 'craft']) {
      const m = metrics(f.id, mode);
      assert.equal(Object.values(computeTotals(m.schedule)).reduce((a, b) => a + b), 24, f.id);
      assert.equal(m.sessions.reduce((a, b) => a + b, 0), m.work, f.id);
      assert.ok(m.sleep > 0 && Number.isFinite(m.workSleepRatio), f.id);
      assert.ok(m.wakeToWork === null || (m.wakeToWork >= 0 && m.wakeToWork < 24));
    }
    assert.equal(metrics(f.id).work, metrics(f.id, 'craft').work + metrics(f.id, 'craft').other);
  }
});

test('modeled samples remove plans, unknowns and inseparable work without suppressing reported intervals', () => {
  for (const mode of ['all', 'craft']) {
    const list = archive.map(f => projectedDay(f, mode));
    const expected = list.filter(f => !f.exclusion && computeTotals(f.schedule).Unknown === 0 && computeTotals(f.schedule).Work > 0);
    assert.deepEqual(byScope(list, 'all'), expected);
    assert.deepEqual(byScope(list, 'clocked'), expected.filter(f => f.originalSelection));
    assert.deepEqual(byScope(list, 'reported'), list.filter(f => !f.exclusion && f.schedule.some(b => b.reported)));
    for (const id of ['benjamin-franklin', 'cs-lewis', 'erik-satie', 'maya-angelou']) {
      assert.ok(!expected.some(f => f.id === id));
    }
    assert.equal(expected.some(f => f.id === 'wallace-stevens'), mode === 'all');
    assert.ok(byScope(list, 'reported').some(f => f.id === 'maya-angelou'));
  }
});

test('reported timings, editorial estimates, paraphrases and unknown durations stay distinct', () => {
  const maya = get('maya-angelou');
  const writing = maya.schedule.find(b => b.category === 'Work');
  assert.deepEqual([writing.start, writing.end, writing.reported], [6.5, 12.5, true]);
  assert.equal(metrics(maya.id).work, 6);
  assert.equal(metrics(maya.id).unknown, 2);
  assert.deepEqual(metrics('charles-darwin').sessions, [1.5, 1.5, 1]);
  assert.equal(get('immanuel-kant').quoteStatus, 'paraphrase');
  assert.ok(get('haruki-murakami').schedule.filter(b => ['Work', 'Exercise'].includes(b.category)).every(b => !b.reported));
  assert.equal(get('benjamin-franklin').exclusion, 'Proposed schedule');
});

test('midnight joins sessions, not unrelated obligations', () => {
  const kafka = metrics('franz-kafka');
  assert.equal(kafka.work, 9.5);
  assert.deepEqual(kafka.sessions, [6, 3.5]);
  const craft = metrics('franz-kafka', 'craft');
  assert.equal(craft.longestSprint, 3.5);
  assert.equal(craft.workBlockCount, 1);
  assert.equal(craft.wakeToWork, 15);
  assert.equal(craft.other, 6);
  assert.equal(metrics('pina-bausch').exercise, 0);
  assert.equal(get('pina-bausch').schedule.filter(b => b.tags?.includes('Movement')).reduce((n, b) => n + b.end - b.start, 0), 8.5);
  assert.equal(metrics('arthur-schopenhauer').exercise, 2);
  assert.equal(get('barack-obama').schedule.find(b => b.start === 14).category, 'Work');
});

test('main sleep determines wake and the first work after it', () => {
  for (const [id, wake, firstWork, lag] of [['glenn-gould', 13.5, 15, 1.5], ['josephine-baker', 16, 18.5, 2.5]]) {
    const m = metrics(id);
    assert.deepEqual([m.wake, m.firstWork, m.wakeToWork], [wake, firstWork, lag]);
  }
  const day = get('napoleon-bonaparte');
  assert.equal(mainSleep(day).wake, 2);
  assert.equal(mainSleep({ ...day, mainSleepStart: 5 }).wake, 7);
  assert.equal(mainSleep(get('haruki-murakami')).wake, 4);
  assert.equal(medianBedtime([23, 1]), 0);
  assert.equal(medianBedtime([21, 23, 0, 2]), 23.5);
  for (const scope of ['clocked', 'all']) {
    const people = byScope(archive.map(f => projectedDay(f, 'all')), scope);
    assert.equal(medianBedtime(people.map(f => mainSleep(f).bedtime)), 23);
  }
});

test('net time, minute precision, breaks, and overnight work', () => {
  assert.equal(computeTotals(personalDay(classic)).Work, 8);
  assert.equal(computeTotals(personalDay(lunch)).Work, 7.25);
  assert.equal(formatDuration(computeTotals(personalDay({ ...lunch, lunchStart: '12:38' })).Work), '7h 23m');
  const night = { sleep: '07:00', wake: '15:00', workStart: '20:00', workEnd: '04:00',
    lunch: true, lunchStart: '23:45', lunchEnd: '00:15' };
  assert.equal(computeTotals(personalDay(night)).Work, 7.5);
  assert.throws(() => personalDay({ ...classic, sleep: '16:59' }), /overlap/);
  assert.throws(() => personalDay({ ...classic, workEnd: '09:00' }), /differ/);
  assert.throws(() => personalDay({ ...lunch, lunchEnd: '17:01' }), /Lunch/);
  assert.throws(() => personalDay({ ...lunch, lunchEnd: '' }), /time/);
});

test('calendar export previews only scheduled time with bounded, local recurrence', () => {
  const f = { id: 'user', name: 'A, B; C\nD', schedule: personalDay(classic) };
  assert.equal(calendarBlocks(f).length, 3);
  assert.ok(!calendarBlocks(get('maya-angelou')).some(b => b.category === 'Unknown'));
  const once = generateICS(f, '2026-12-31');
  assert.doesNotMatch(once, /RRULE|Unscheduled/);
  assert.match(once, /DTEND:20270101T000000\r\n/);
  assert.match(once, /DTSTART:20261231T090000\r\nDTEND:20261231T170000/);
  assert.ok(once.includes('A\\, B\\; C\\nD'));
  assert.throws(() => generateICS(f, '2027-02-29'));
  assert.throws(() => generateICS(f, '2027-02-01', 0));
  for (const count of [7, 30]) {
    const ics = generateICS(get('gabriel-garcia-marquez'), '2028-02-29', count);
    const events = (ics.match(/BEGIN:VEVENT/g) || []).length;
    assert.equal(ics.split('RRULE:FREQ=DAILY;COUNT=' + count).length - 1, events);
    assert.ok(ics.split('\r\n').every(s => Buffer.byteLength(s) <= 75));
    assert.doesNotMatch(ics, /(?<!\r)\n/);
    assert.ok(ics.replaceAll('\r\n ', '').includes('García Márquez'));
  }
});

test('search, saved comparisons and shared URLs', () => {
  for (const name of ['Poincare', 'Dali', 'Garcia Marquez']) {
    assert.ok(archive.some(f => normalizeSearch(f.name).includes(normalizeSearch(name))));
  }
  assert.deepEqual(cleanIds([], archive, 3), []);
  const ids = cleanIds(['bad', ...archive.slice(0, 4).flatMap(f => [f.id, f.id])], archive, 3);
  assert.deepEqual(ids, archive.slice(0, 3).map(f => f.id));
  const url = new URL(comparisonLink('https://example.org/?wake=12#personal', ids, 'craft'));
  assert.equal(url.search, '');
  assert.deepEqual(Object.fromEntries(new URLSearchParams(url.hash.slice(1))), { compare: ids.join(','), work: 'craft' });
});

test('daily work, longest sessions and pooled sessions have distinct denominators', () => {
  const group = [metrics('charles-darwin'), metrics('franz-kafka'), metrics('haruki-murakami')];
  assert.deepEqual(workSummary(group), { people: 3, sessions: 6, daily: 6, longest: 6, pooled: 2.5 });
  const all = byScope(archive.map(f => projectedDay(f, 'all')), 'all').map(analyzeFigureMetrics);
  const mostSleep = Math.max(...all.map(f => f.sleep));
  assert.deepEqual(all.filter(f => f.sleep === mostSleep).map(f => f.id).sort(),
    ['albert-einstein', 'josephine-baker', 'thomas-hobbes', 'yayoi-kusama']);
});
