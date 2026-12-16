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

1. **One main action per screen.** Today leads with a single "Do this first" card; the + button is
   the only floating control. Chosen because every checklist app we know of competes on the
   tick, not on chrome.
2. **Two separate lists.** "To do" and "Done today" never mix, so the state of the day reads at a
   glance. Ticking moves a row between them.
3. **Tap to tick, tap again to undo, toast instead of dialogs.** No confirm dialogs anywhere;
   every tick, untick and delete shows an Undo toast.
4. **Chips over forms.** Quick add is one text field plus chips (category, S/M/L, importance),
   recent titles as one-tap suggestions, and a time field.
5. **One accent colour** (indigo) for the current tab, selected chips, the ring and the primary
   card. Everything else is neutral, light and dark follow the system.
6. **44 px tap targets** for every control; the row's tick area is 56 px.
7. **Visible status.** A done ring with an accessible "x of y done" label, the reason line under
   the first task, and a "Saved on this phone" line (becomes "Synced" once sync exists).
8. **His own words** for areas (Work, Routine, Hobby) and categories (Gym, Jiu-jitsu, Work, Study,
   Post on Instagram, Something else).
9. **Missed is plain, not punishing.** Yesterday shows "Missed" on habits left undone and lets him
   backfill with the same tap. No red, no "lost".

## Progress tab

10. **Lead with what is intact.** Top card: today's ring, "N habits on a run" and "5 of 7 planned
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
