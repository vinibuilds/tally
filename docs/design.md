# Design notes

## Inspicado pass: not done

The Inspicado design-reference service was asked to supply real habit-tracker, to-do and
daily-checklist screens for this pass. It was still offline when Focus was started: every call
failed with a 503 (the service's own maintenance page). So there are no Inspicado links here, and
the decisions below come from the plan's direction (Krug, Nielsen) rather than from inspected
screens. Part 4 (Progress) tried again on 16 Dec 2026 (`get_capabilities` and `search_screens`) and got the
same 503, so the Progress decisions below also have no Inspicado links yet. When the service is
back, add canonical links next to each decision and revise any the references contradict.

## Decisions

1. **One main action per screen.** Today leads with a single "Do this first" card; Add is
   a button in the tab bar, so nothing floats over the list. Chosen because every checklist app we know of competes on the
   tick, not on chrome.
2. **Two separate lists.** "To do" and "Done today" never mix, so the state of the day reads at a
   glance. Ticking moves a row between them.
3. **Tap to tick, tap again to undo, toast instead of dialogs.** No confirm dialogs anywhere;
   every tick, untick and delete shows an Undo toast.
4. **Chips over forms.** Quick add is one text field plus chips (category, S/M/L, importance),
   recent titles as one-tap suggestions, and a time field.
5. **Each colour means one thing** (replaces "one accent colour"; see "Tally's look" below).
6. **44 px tap targets** for every control; the row's tick area is 56 px.
7. **Visible status.** The day's tally marks with "x of y done" as text, the reason line under
   the first task, and a "Saved on this phone" line (becomes "Synced" once sync exists).
8. **His own words** for areas (Work, Routine, Hobby) and categories (Gym, Jiu-jitsu, Work, Study,
   Post on Instagram, Something else).
9. **Missed is plain, not punishing.** Yesterday shows "Missed" on habits left undone and lets him
   backfill with the same tap. No red, no "lost".

## Tally's look (FOCU-38 plan, "Volt", "marks: keep")

Replaces the FOCU-16 look (Gruvbox, flat, hard shadow, 6 px corners). The feeling still comes from
the name: a tally is a count you keep, now drawn as light on graphite.

- **Tally marks.** The day count is drawn in groups of five (four strokes and a slash): lit strokes
  for what is done, dim strokes for what is left ("x of y done" stays as text). The fifth tick draws
  the slash once and calls `navigator.vibrate(10)` where it exists; the animation is off with reduced
  motion. Ticking strikes the title. Habit rows and a tapped year-grid day draw their count as lit
  strokes only. The first open of a day says "Yesterday's tally: N" once (kept in `meta.tallyShown`;
  shown only when N is above zero).
- **Volt, each colour one meaning.** Night is graphite (`#0a0b0e` page, `#16171a` cards), day is cool
  paper (`#f2f4f7`). Lime (`#c6ff3a` night, `#c2f72c` day, always with dark text) means "do this";
  teal (`#37e2d0` night, `#087f76` day) means done and the year grid; orange means Claude. Everything
  else is ink on surface tones; buttons and selected chips use the strong ink. Tokens in
  `src/index.css` that `tests/theme.test.ts` reads are opaque hex; the hairline is white at 10%
  (night) or ink at 12% (day). The lime edge of the Do this first card in day mode is decoration
  (1.09:1); its dark-on-lime label carries the meaning.
- **Type.** Geist for everything, Geist Mono for numbers, times and labels; both SIL OFL, latin
  subset, variable WOFF2 in `src/fonts` (licence beside them), precached by the service worker.
- **Shapes.** Cards 20 px, the Do this first card 24, rows 18, inputs 12, sheets 30 on top; chips,
  segmented controls, the tab bar, round buttons and toasts are pills. 1 px hairlines, no hard
  shadow.
- **Blur and gradients (replaces "no gradients or blur").** Real `backdrop-filter` only on the phone
  tab bar (22 px), sheets and the Settings dialog (28 px) and the dim layer behind them (3 px; the
  desktop task panel keeps a clear dim layer). Each has a solid fallback where `backdrop-filter` is
  missing or `prefers-reduced-transparency` is on. Gradients: the page's top glow and the Do this
  first card's tint. Glows (checks, the sync dot, lit strokes, the card's halo) exist only in the dark
  theme (`--k` is 0% by day). No motion under reduced motion.
- **Check.** A 26 px rounded square in a 44 px target; ticked it fills teal (lit at night) and draws
  its check once.
- **Phone.** A floating glass tab bar (pill, 12 px from the edges): a calendar showing today's date,
  a tag for Areas, Add as a white pill, a 3x3 grid for Progress; the current tab sits on a lime pill.
  Sheets rise with a grab handle.
- **Desktop (lg and up).** A 236 px flat rail with the tabs, Add with an `N` key hint, and a note
  that `N` adds and Space ticks the first task. Today is two columns. The task page is a 440 px side
  panel. Settings is a centred 700 px two-column dialog of grouped cards. The add and edit sheet and
  Why first? are centred dialogs.
- **Today** shows this week's seven squares beside the count (future days dashed, today outlined).
  **Progress** opens with the year total in big type, then the year grid in the palette's teals;
  a tapped day shows its tally marks. Untracked days stay hollow (decision 13).
- **Voice.** Count, don't judge: "Skipped last time", never "lost" or "you broke". pt-BR keeps the
  same keys in natural phrasing ("Placar de hoje").
- **Icons.** One design, the favicon `public/icon.svg`: a bundle of five in lit teal on graphite, in
  a rounded square. `pnpm icons` draws every PNG from its paths: the 192 and 512 icons and the
  extension icon keep its clear corners; the maskable icons and the 180 px apple-touch-icon fill the
  square, since launchers mask them and iPhone paints clear pixels black. The marks reach 36% of the
  width from the centre, inside the 40% safe zone. The manifest and `theme-color` are `#0a0b0e`.
- Gruvbox, paper-and-ink, buddy and plain are not built. The Inspicado service was unavailable again
  for this pass, so Areas and Progress take the same tokens and shapes as the drawn screens.

## Progress tab

10. **Lead with what is intact.** Top card: the year total, "N habits on a run" and "5 of 7 planned
    days done since 13 Dec". Habit rows come before charts.
11. **Forgiving streaks, no "lost".** One missed planned day is allowed; two in a row end the run.
    With one miss already used the row says "At risk · tick it today to keep going". After a break
    it says "Fresh start", and the best streak stays on the row.
12. **Open items are not misses.** Today's unticked items count as planned but not as resolved, so
    the "x of y" numbers never penalise the current day.
13. **Untracked is not zero.** Days before the first tracked day draw as dashed empty bars with a
    "–" label and read "not tracked"; a plain miss is an empty solid bar with "0/2".
14. **Charts are small hand-drawn SVG**, no chart library (the whole tab adds no dependency).
    Every bar carries a text value; calendar days carry a shape (filled check, half, dashed, open
    ring) next to the number, and a legend. Screen readers get a list of the same facts.
15. **Week / Month / Year** switches the history bars (7 days, 4 weeks, 12 months) and the per-area
    split; habit rows always read the last 30 days.
16. **Year grid counts, the calendar judges.** "Tasks done" is a GitHub-style grid: 53 weeks,
    Monday first, one square per day shaded by how many tasks were ticked (one-offs included,
    unticks and deleted tasks left out). It never shows a miss; the month calendar below keeps
    the planned-versus-done view, so the two answer different questions. Shades are five steps of
    teal over grey (`--g0` to `--g4`), scaled to the busiest day but never coarser than one task per step;
    untracked days are hollow, as in decision 13. The grid is one control: it scrolls sideways
    and opens on this week, a tap (or hover with a mouse) picks the nearest square, arrow keys
    move a week or a day, and a line under it reads the picked day ("Monday 14 Dec: 3 tasks
    done"), since single squares are far below 44 px.

## Do this first: the order

The ladder lives in `src/lib/rank.ts` (pure, tested from the seed); streak numbers come from
`habitStats` in `src/lib/stats.ts`, the same forgiving streak the Progress tab shows. The first step with anything in it wins:

1. Fixed time starting within 60 minutes, earliest first. A time that already passed stays here
   until the task is done. Looking at a past day switches every clock rule off.
2. Don't miss twice: a recurring task missed on its last scheduled day (days before the task
   existed don't count).
3. Due today: deadlines today or overdue (earliest first) and today's scheduled routine.
4. The rest by importance weight (1/2/3) divided by minutes (30 when unset).

Inside steps 2 to 4, during peak hours Study and Work rise; after peak, tasks of 15 minutes or
less rise (step 3 sorts by deadline before this). Ties go to the shorter task, then the older one.
A streak survives one missed scheduled day and breaks on two in a row; the app says "at risk",
never "lost". Each routine is asked once for its cue ("When will you do it?"); a time answer
sets the task's time, which puts it in step 1 when it is near. Ego depletion is deliberately not
used (failed a large replication). Sources are listed in the "Why first?" sheet.
