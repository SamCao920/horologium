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

const allDays = archive.map(f => projectedDay(f, 'all'));
const full = byScope(allDays, 'all');
const originalScience = byScope(allDays, 'clocked').filter(f => f.profession === 'Science & Medicine');

test('composite checkpoint averages differ from continuous coverage', () => {
  const afternoon = buildCompositeSchedule(originalScience).find(b => b.start === 14.5);
  assert.deepEqual([afternoon.category, afternoon.end, afternoon.n], ['Work', 19, 10]);
  assert.deepEqual(afternoon.slots.map(s => s.counts.Work), [3, 5, 6, 6, 7, 8, 7, 6, 4]);
  assert.equal(afternoon.pct, 58);
  assert.equal(afternoon.throughout, 0);
  assert.deepEqual(afternoon.slots.at(-1).leaders, ['Work', 'Meals']);
  assert.equal(afternoon.tied, true);
  const other = buildCompositeSchedule(full).find(b => b.start === 14);
  assert.deepEqual([other.category, other.end, other.pct, other.throughout, other.n], ['Work', 18.5, 52, 19, 246]);
  assert.deepEqual(buildCompositeSchedule([]), []);
});

test('calendar consensus requires the same majority throughout each event', () => {
  for (const list of [full, originalScience]) {
    const blocks = buildCompositeSchedule(list);
    assert.equal(blocks.flatMap(b => b.slots).length, 48);
    const events = consensusSchedule(blocks, list);
    assert.ok(events.length);
    for (const event of events) {
      const duration = event.end - event.start;
      const voters = list.filter(f => computeCategoryOverlap(f.schedule, [event], event.category) === duration);
      assert.ok(voters.length > list.length / 2);
    }
  }
  const split = point => ({ schedule: [
    { start: 0, end: point, category: 'Work' }, { start: point, end: 24, category: 'Sleep' }
  ] });
  const two = [split(0.4), split(1)];
  const result = consensusSchedule(buildCompositeSchedule(two), two);
  assert.deepEqual(result.map(b => [b.start, b.end]), [[1, 24]]);
});

test('representatives use exact boundaries and include ties', () => {
  const winners = representativeDays(originalScience);
  assert.deepEqual(winners.map(x => [x.f.id, formatDuration(x.hours)]), [['henri-poincare', '13h 23m']]);
  const writers = full.filter(f => f.profession === 'Writers');
  assert.equal(representativeDays(writers)[0].f.id, 'bernard-malamud');
  assert.equal(representativeDays(writers.slice(0, 2)).length, 2);
  assert.deepEqual(representativeDays(writers.slice(0, 1)), []);
  const own = get('charles-darwin').schedule;
  const top = closestSchedules(own, allDays)[0];
  assert.equal(top.score, 1);
  assert.equal(top.f.id, 'charles-darwin');
});

test('the same people contribute to both definitions and omission ranges', () => {
  const matched = matchedWork(archive, 'clocked');
  for (const [field, n, all, craft] of [['Writers', 65, 6, 5], ['Science & Medicine', 10, 7.75, 4.75]]) {
    const rows = matched.filter(x => x.f.profession === field);
    assert.equal(rows.length, n);
    assert.equal(calcStats(rows.map(r => r.all)).median, all);
    assert.equal(calcStats(rows.map(r => r.craft)).median, craft);
    if (n === 10) assert.deepEqual(medianRange(rows.map(r => r.craft)), [4, 5.5]);
  }
  assert.equal(medianRange([1]), null);
  const evidence = activityEvidence(full);
  assert.deepEqual([evidence.people.length, evidence.checked, evidence.total, evidence.percent], [14, 70.25, 1947.5, '3.6']);
  assert.equal(byScope(allDays, 'reported').length, 16);
  assert.ok(!activityEvidence(byScope(archive.map(f => projectedDay(f, 'craft')), 'all'))
    .people.some(r => r.f.id === 'franz-kafka'));
});

test('duration, clock evidence, sleep pattern and habit remain separate', () => {
  assert.deepEqual(metrics('chuck-close').sessions, [3, 3]);
  assert.equal(reportedHours(get('chuck-close')), 7);
  const meditation = get('david-lynch').schedule.filter(b => b.title.endsWith('meditation'));
  assert.deepEqual(meditation.map(b => Math.round((b.end - b.start) * 60)), [20, 20]);
  assert.ok(meditation.every(b => !b.reported));
  assert.equal(get('franz-kafka').sleepEpisodes, 2);
  assert.equal(get('franz-kafka').chronotype, 'Night Owl');
  assert.ok(get('josephine-baker').habits.includes('Napper'));
  assert.equal(get('josephine-baker').sleepEpisodes, 1);
  for (const f of archive) {
    for (const p of f.periods || []) {
      assert.ok(p.label && p.note && p.source.locator && p.source.citation);
      assert.equal(new URL(p.source.url).protocol, 'https:');
    }
  }
});

test('search covers verified words, locators, periods and activity titles', () => {
  for (const [query, id] of [['I have kept a hotel room', 'maya-angelou'], ['Heinz Klaus Strick', 'henri-poincare'],
    ['Sandwalk', 'charles-darwin'], ['Assicurazioni Generali', 'franz-kafka']]) {
    assert.ok(searchText(get(id)).includes(normalizeSearch(query)));
  }
  const unverified = get('chuck-close');
  assert.equal(searchText(unverified).includes(normalizeSearch(unverified.quote)), false);
});

test('calendar recurrence, free and busy flags, work-only filtering and unique IDs', () => {
  const date = '2027-01-03';
  const f = get('charles-darwin');
  const user = { name: 'My schedule', id: 'personal', schedule: personalDay(classic) };
  const later = { ...user, schedule: personalDay({ ...classic, workEnd: '18:00' }) };
  const consensus = { name: 'Group', id: 'average-group', schedule: consensusSchedule(buildCompositeSchedule(full), full) };
  for (const count of [1, 7, 30]) {
    for (const figure of [user, f, consensus]) {
      const ics = generateICS(figure, date, count);
      const entries = ics.split('BEGIN:VEVENT').slice(1);
      assert.ok(entries.length);
      for (const event of entries) {
        assert.ok(event.includes(figure === user ? 'TRANSP:OPAQUE' : 'TRANSP:TRANSPARENT'));
        assert.equal(event.includes('RRULE'), count > 1);
        if (count > 1) assert.ok(event.includes('COUNT=' + count));
      }
    }
    const options = { workOnly: true, busy: true };
    assert.equal(calendarPreview(f).busyHours, 0);
    assert.equal(calendarPreview(f, options).busyHours, 4);
    assert.equal(calendarPreview(user, { busy: false }).busyHours, 0);
    const events = generateICS(f, date, count, options).split('BEGIN:VEVENT').slice(1);
    assert.equal(events.length, 3);
    assert.ok(events.every(e => e.includes('TRANSP:OPAQUE') && e.includes('CATEGORIES:Work')));
    const uid = profile => generateICS(profile, date, count, options).match(/UID:([^\r]+)/)[1];
    assert.notEqual(uid(user), uid(later));
  }
  assert.throws(() => generateICS({ schedule: [] }, date));
});

test('a bookmark in a shared comparison leaves saved preferences alone', () => {
  const mine = { compareIds: ['marcel-proust', 'franz-kafka', 'glenn-gould'], workMode: 'all' };
  const pair = viewFromHash('#compare=charles-darwin%2Cmaya-angelou&work=craft', mine, [], archive);
  assert.deepEqual(pair.compareIds, ['charles-darwin', 'maya-angelou']);
  assert.deepEqual(savedView(pair, mine, false), mine);
  assert.deepEqual(savedView(pair, mine, true), mine);
  const accepted = savedView({ ...pair, shared: false }, mine, true);
  assert.equal(accepted.workMode, 'craft');
  assert.deepEqual(accepted.compareIds, pair.compareIds);
  assert.deepEqual(viewFromHash('', mine, [], archive).compareIds, mine.compareIds);
});

test('profiles and statistics keep the work definition and composite subgroup on reload', () => {
  const mine = { compareIds: [], workMode: 'craft' };
  const group = 'prof:Science & Medicine';
  const view = { activeView: 'stats', statsScope: 'clocked', workMode: 'all', avgSubgroup: group };
  const restored = viewFromHash(viewHash(view), mine, [group], archive);
  for (const key of Object.keys(view)) assert.equal(restored[key], view[key]);
  const hash = viewHash({ activeView: 'atlas', workMode: 'all', activeDetailId: 'henri-poincare' });
  const profile = viewFromHash(hash, mine, [], archive);
  assert.equal(profile.workMode, 'all');
  assert.equal(profile.figure, 'henri-poincare');
  assert.equal(savedView(profile, mine, false).workMode, 'craft');
  assert.equal(viewFromHash('#stats&group=oops', mine, [group], archive).avgSubgroup, 'all');
});

test('old Pages links and the custom domain open the same comparisons', () => {
  const ids = ['charles-darwin', 'maya-angelou'];
  const old = 'https://horologium-9bi.pages.dev/?wake=06:15#stats';
  const expected = 'https://hours.fangyuancao.me/#compare=charles-darwin%2Cmaya-angelou&work=craft';
  assert.equal(comparisonLink(old, ids, 'craft'), expected);
  assert.equal(comparisonLink('https://hours.fangyuancao.me/', ids, 'craft'), expected);
  assert.equal(viewFromHash(new URL(expected).hash, {}, [], archive).workMode, 'craft');
  const page = read('index.html');
  assert.ok(page.includes('<title>How They Spent Their Day</title>'));
  assert.ok(page.includes('<link rel="canonical" href="https://hours.fangyuancao.me/"'));
  assert.ok(page.includes('<meta property="og:url" content="https://hours.fangyuancao.me/"'));
});

test('the first paint is dark unless the reader saved light mode', () => {
  const page = read('index.html');
  const initial = page.match(/<html [^>]*data-theme="(\w+)"/)[1];
  const head = page.split('<link rel="stylesheet"')[0];
  const setup = Array.from(head.matchAll(/<script>([\s\S]*?)<\/script>/g), m => m[1])
    .find(code => code.includes("getItem('theme')"));
  assert.equal(initial, 'dark');
  for (const saved of [null, 'dark', 'light', 'invalid', 'blocked']) {
    const dataset = { theme: initial };
    const localStorage = { getItem(key) {
      if (saved === 'blocked') throw Error('Storage blocked');
      return key === 'theme' ? saved : null;
    }};
    require('node:vm').runInNewContext(setup, { localStorage, document: { documentElement: { dataset } } });
    assert.equal(dataset.theme, saved === 'light' ? 'light' : 'dark');
  }
});

test('search connects names with activities, shows context and protects unverified quotations', () => {
  const kafka = get('franz-kafka');
  for (const query of ['insurance kafka', 'kafka insurance']) {
    const match = searchMatch(kafka, query);
    assert.equal(match.label, '8:30 AM');
    assert.match(match.excerpt, /^Insurance Institute Day Job/);
  }
  assert.equal(searchMatch(kafka, 'kafka teapot'), null);
  assert.equal(searchMatch(get('henri-poincare'), 'henri poincare').rank, 0);
  const darwin = searchMatch(get('charles-darwin'), 'sandwalk');
  assert.match(darwin.excerpt, /sandwalk/i);
  assert.equal(darwin.label, '12:00 PM');
  const person = get('chuck-close');
  assert.equal(searchMatch(person, normalizeSearch(person.quote)), null);
  assert.equal(searchMatch(get('maya-angelou'), 'i have kept a hotel room').label, 'Quotation');
  assert.equal(searchMatch(get('charles-darwin'), '<script>'), null);
});

test('comparison times use minute boundaries, handle missing information and wrap overnight', () => {
  const angelou = get('maya-angelou').schedule;
  assert.equal(activityAt(angelou, parseClock('06:29')).category, 'Personal');
  assert.equal(activityAt(angelou, parseClock('06:30')).category, 'Work');
  assert.equal(activityAt(angelou, parseClock('15:00')).category, 'Unknown');
  assert.equal(activityAt(personalDay(lunch), parseClock('12:45')).title, 'Lunch');
  assert.equal(stepClock('00:15', -30), '23:45');
  assert.equal(stepClock('23:45', 30), '00:15');
  for (const f of archive) {
    assert.ok(activityAt(f.schedule, 0));
    assert.ok(activityAt(f.schedule, 1439));
  }
});

test('the initial view uses local layout styles without waiting for a chart or CSS service', () => {
  const page = read('index.html');
  assert.match(page, /href="assets\/layout\.css"/);
  assert.doesNotMatch(page, /cdn\.tailwindcss|<script[^>]*src="[^"]*chart\.js/);
  assert.ok(read('assets/layout.css').includes('.hidden{display:none}'));
});
