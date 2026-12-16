# Design notes

## Inspicado pass: not done

The Inspicado design-reference service was asked to supply real habit-tracker, to-do and
daily-checklist screens for this pass. It was still offline when Focus was started: every call
failed with a 503 (the service's own maintenance page). So there are no Inspicado links here, and
the decisions below come from the plan's direction (Krug, Nielsen) rather than from inspected
screens. Part 4 (Progress) does a second pass; when the service is back, add canonical links next
to each decision below and revise any that the references contradict.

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
