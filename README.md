# How They Spent Their Day

[Open the atlas](https://hours.fangyuancao.me/) to compare reconstructed daily routines from five fields. Select a block to see its source, life period when known, and the basis for its timing. The archive is a nonrandom selection. Differences between groups are descriptive.

## Using the atlas

- Use **Aa** to enlarge the text or choose a sans serif reading face. The archive starts in dark mode. The size, typeface and theme are stored locally when you select them.
- Open **Compare at a specific time** to read what each person was doing at the same time on their own clock. Enter a time, step by half an hour or use **Now** for your local time. A missing activity stays unknown. This view can include your private schedule.
- Try a search such as `Kafka insurance`. Words can match across a name and a routine. The index shows an excerpt for matches outside the name, including the start time for a matching activity. Enter opens the only result or moves focus to the first match. Escape clears the search.

- Compare up to three profiles. Adding a fourth lets you choose whom to replace. Copy link shares only profile IDs and the definition of work. Opening a shared comparison leaves your saved choices in place until you explicitly save it. Profile and statistics links include the work definition. Statistics links also retain the sample and composite subgroup.
- Search names, habits, verified quotations, source locators and activities without accents. Results load 24 at a time. Use the arrow keys on a timeline, or open the list of time blocks below it. Press `/` to focus search. In a profile, use the arrow keys to move within the list you opened and Escape to return.
- Add your own schedule, optionally deduct lunch, and check net work before exporting. The closest routines compare overlap divided by combined time (the union), weighting work and sleep equally. Matching runs in the browser. Local storage keeps your settings, bookmarks and comparison, including an empty selection.
- Preview a personal schedule, a profile or a composite day before downloading an iCalendar file. The default is a single calendar day. Optional repeats cover 7 or 30 days including the first day. Times are local to the calendar, with overnight blocks split at midnight. Unknown and unscheduled time stays free. Historical and composite events default to free. Personal events default to busy. Check “Work only” to limit the export to work under the current definition. “Reserve this time” controls availability. Each download uses new event IDs, so importing the same routine twice can create duplicates.

The previous Pages address still serves the same deployment. Bookmarks and personal schedules are stored in the browser separately for each hostname. Comparison links use the custom domain and never contain a personal schedule.

## Reading the evidence

Solid blocks indicate a clock window found in the linked account. A reported range can have multiple possible endpoints. The detail text explains the value used. Hatching indicates editorial timing. Gaps mark unknown activity. Timing coverage measures the duration of the solid blocks. It says nothing about how typical that particular day was.

A reference may lead to an interview, a page or chapter in a specified edition, a bibliographic record, or a catalog search. The link label identifies what is available. A contents page locates the relevant entry. Only a checked passage supports a reported interval. Unverified quotations are hidden, and paraphrases are labeled.

Examples include [Angelou’s hotel routine](https://www.theparisreview.org/interviews/2279/the-art-of-fiction-no-119-maya-angelou), [Darwin’s study sessions](https://www.darwinproject.ac.uk/commentary/curious/darwin-and-working-home), [Murakami’s novel-writing period](https://www.theparisreview.org/blog/2021/08/03/redux-the-runner-trying-to-disappear/) and [Franklin’s plan](https://www.gutenberg.org/files/20203/20203-h/20203-h.htm). The print references include Mason Currey’s [Daily Rituals](https://toc.library.ethz.ch/objects/pdf03/e65_978-0-330-51249-7_01.pdf) and [Daily Rituals: Women at Work](https://catalog.freelibrary.org/Record/2443278/TOC).

## Statistics

| View | Included records |
| --- | --- |
| Reconstructed days | Complete modeled days with identifiable work under the selected definition. Excludes proposed or ideal days, satire and gaps. |
| Original selection | Eligible records in the previous “Time-Anchored” group. This preserves the earlier grouping for sensitivity checks. |
| Reported intervals | Only windows with checked timing. The evidence covers parts of days, so this view omits daily statistics. |
| Table 19 | The entire eligible archive split by membership in the original selection, independent of the sample filter. |

Each minute has one primary purpose. Movement and other secondary tags add context without increasing totals. “Primary craft” counts blocks assigned to the person’s central activity. “All professional work” also includes other duties, day jobs and inseparable mixed blocks. This distinction is editorial. Missing habit tags can reflect incomplete documentation.

A session joins adjacent work blocks, including across midnight. Daily totals and longest sessions each give one observation per person. The pooled median gives one observation per session. Split sleep means at least two modeled sleep episodes. It is independent of chronotype and the napping habit. The main sleep is the longest episode after joining midnight boundaries unless a record specifies `mainSleepStart`. Bedtimes are ordered from noon to noon. First work is the next work onset after waking. The composite shows the most frequent activity at each half-hour midpoint and can differ from the mean durations below it.

The composite percentages average the leading activity’s share across checkpoints. The continuous count requires the same person to have that activity for the entire block. Stripes identify ties, and the table lists all leaders. Calendar export requires a strict majority to agree throughout each exported interval. A representative day maximizes the mean time spent on the same activity as the other people in the group, including sleep.

The paired medians use only people eligible under both work definitions. The range shows the smallest and largest medians after removing one observation at a time. For groups of fewer than five, the era panel lists each person individually. Every chart has an equivalent data table.

Work coverage divides reported work time by all modeled work time for that sample and definition. Expand the result to see the contributing intervals and sources. Separate accounts of other periods appear in profiles and do not count as additional observations.

## Development

Serve the repository root as static files with `python3 -m http.server 8000`. No build step is required. The layout stylesheet is checked in. Chart.js loads from a CDN when a chart is requested. Each chart has a data table that also works without Chart.js. Portraits are optional external lookups. The Cardo font files are hosted locally under the [SIL Open Font License](assets/OFL-Cardo.txt).

- `index.html` defines the views and loads the scripts in order.
- Edit `assets/paper.css` directly for typography and layout. After adding or changing utility classes in HTML or JavaScript, regenerate `assets/layout.css` from the repository root with `npx --yes tailwindcss@3.4.17 -c tools/tailwind.config.cjs -i tools/layout.css -o assets/layout.css --minify` and commit the output. See the [Tailwind CSS license](assets/LICENSE-Tailwind.txt).
- `data/*.js` contains readable records grouped by field. Times are decimal hours from 0 to 24. Each block starts where the previous block ends. Use `Unknown` for an explicit gap. Add `reported: true` only after checking the cited passage and recording its locator and period.
- `core.js` contains the shared calculations, schedule validation and [iCalendar](https://www.rfc-editor.org/rfc/rfc5545.html) serialization.
- `routines.js` computes evidence, comparisons, composites and shareable state. `views.js` renders supporting controls and tables.
- `app.js` renders the page, manages navigation and stores preferences.
- Run `node --test` with Node.js 20 or later. The regression suite uses built-in modules and reads the same data scripts as the page. Update the archive-size assertion when intentionally adding or removing profiles.

## License

[MIT](LICENSE)
