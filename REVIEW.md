# REVIEW

Completed work awaiting human review. Unfinished work is in [TODO.md](TODO.md); ids and task rules are in [TODO.md](TODO.md#task-rules).

- Move an entry whole from `TODO.md` with its id; tick each deliverable and say what was delivered and where, or leave it unticked with the reason. Do not rewrite what was promised.
- Only the owner ticks the top checkbox; the agent then removes the entry. Address any `**Feedback:**` line first.
- Entries recorded before the id format kept only what was delivered, so their Context and Acceptance are marked Not recorded.

## Awaiting review

- [ ] T-077 Softer light mode
  - **Context:** Light mode was too bright.
  - **Acceptance:** Pages and panels are less bright but still pink, text stays readable, and dark mode is unchanged.
  - **Deliverables:**
    - [x] Softer page and panel colors, with slightly darker secondary text.
  - **Evidence:** Build and browser checks at 1280px and 375px.
  - **Review focus:** Whether the brightness feels right on your own screens.

- [ ] T-076 Optional reminder before a recurring run
  - **Context:** Nothing said that a bill was about to run.
  - **Acceptance:** Each schedule can notify some days ahead, off by default, once per run.
  - **Deliverables:**
    - [x] **Remind me** in the add forms and the schedule editor; the list shows the choice.
    - [x] Migration `0019`; a cleared reminder does not come back.
  - **Evidence:** `test_recurring_accounts.py` (expense and bank transfer), the full backend suite, and a browser check on a throwaway database.
  - **Review focus:** Reminders show only inside PiggyNest, not as phone notifications.

- [ ] T-075 Confirmation windows always in the middle of the screen
  - **Context:** On a long page, deleting a transaction or a PiggyBank opened the confirmation partly or wholly off screen.
  - **Acceptance:** Every confirmation opens in the middle of the screen.
  - **Deliverables:**
    - [x] `ConfirmModal` renders outside the page, so each place that uses it is covered.
  - **Evidence:** Measured in the browser on scrolled pages: Dashboard, PiggyBank, Recurring, Planning, Goals, Finance Notes, and Notifications; PiggyBank also at 375px.
  - **Review focus:** None beyond a quick look.

- [ ] T-074 Drag across a chart to zoom, and period details in the middle of the screen
  - **Context:** Looking closer at part of a chart meant typing two dates, and the details window opened in the middle of the long panel, often out of sight.
  - **Acceptance:** Holding, dragging, and letting go zooms to that stretch, and the details window always opens on screen.
  - **Deliverables:**
    - [x] Drag to zoom on the line and bar charts, with Zoom out; a plain click still opens the details.
    - [x] The details window is centered on the screen.
  - **Evidence:** `chartZoom.test.mjs`, lint, and build; browser checks on a throwaway database with a mouse at 1280px and simulated touch at 375px. No backend change.
  - **Review focus:** Hold and drag on a real phone.

- [ ] T-073 More is a page on phones
  - **Context:** More opened a small panel from the bottom, while the other tabs open pages, and main features looked the same as Lock.
  - **Acceptance:** More behaves like the other tabs, and its main features stand out.
  - **Deliverables:**
    - [x] `/more` with cards for Graph Analysis, Reports, and Finance Notes, and a short list for Settings, the theme, and Lock.
    - [x] Back from those pages returns to More.
  - **Evidence:** Lint and build; browser checks on a throwaway database at 320px, 375px (light and dark), and 1280px, including back, Settings, and Add. No backend change.
  - **Review focus:** Try the back gesture on a real phone.

- [ ] T-072 Coming Up on the Dashboard, and a side menu on wider screens
  - **Context:** Overdue and upcoming entries were only visible inside Ledger Queue, and Planning, Reports, and Graph Analysis were hidden behind the floating pig.
  - **Acceptance:** The Dashboard shows what is overdue or due within a week, and every page is one click away on a computer while the pig stays.
  - **Deliverables:**
    - [x] Coming Up list, with overdue entries also marked in Ledger Queue.
    - [x] Side menu with the pig as Add Transaction, icons only below 1024px; it replaces the floating pig and the header buttons.
  - **Evidence:** Frontend node tests (including `upcoming.test.mjs`), lint, and build; browser checks on a throwaway database at 375px, 800px, and 1280px, with dark mode at 1280px, and a Pending entry added from the menu. No backend change.
  - **Review focus:** Whether 7 days is the right window, and whether the pig feels right at the top of the menu.

- [ ] T-071 A layout made for phones
  - **Context:** On phones the header filled three rows, cards were cut off, filters took a whole screen, and the floating pig covered content.
  - **Acceptance:** Every page is easy to read and use at 375px, and the desktop layout stays the same.
  - **Deliverables:**
    - [x] Bottom bar with Add in the middle, compact lists, closed filters, and dialogs that rise from the bottom.
    - [x] Buttons and inputs use the app's font on every screen.
  - **Evidence:** 209 backend tests, frontend node tests, lint, and build; browser checks on a throwaway database at 320px, 375px, and 1280px, with dark mode checked at phone width.
  - **Review focus:** Try it on a real phone, especially typing with the keyboard open.

- [ ] T-070 Unlock a new browser or phone with only the password
  - **Context:** T-064 remembered the account per browser, so a phone still asked for the email the first time.
  - **Acceptance:** A new device asks only for the password, and nothing reveals whose account it is before that.
  - **Deliverables:**
    - [x] Password-only unlock for the only account, or the one named by `UNLOCK_EMAIL`; five wrong passwords within a minute pause it.
  - **Evidence:** 209 backend tests, lint, and types; browser checks on a throwaway database on desktop and at 375px.
  - **Review focus:** On a server that strangers can reach, the password alone now protects the account, so it must be a strong one.

- [ ] T-065 Use PiggyNest from the phone over Tailscale, with the computer on
  - **Context:** The first step of T-009, chosen by the owner on 2027-01-01.
  - **Acceptance:** With the computer on, the owner can sign in, browse, and add a transaction from the phone. The address does not open outside the tailnet, and the desktop workflow is unchanged.
  - **Deliverables:**
    - [x] One address — `npm run phone` serves the built pages and passes `/api` on, answering only the host names listed in `frontend/.env`.
    - [x] Installable — manifest and icons; an ended session returns to the unlock page.
    - [x] Steps and limits — `docs/workflows/phone-access-workflow.md`.
  - **Evidence:** Unlisted host names get 403; the HTTPS address answers from the computer; every page checked at 375px for sideways overflow. Not tried on a real phone.
  - **Review focus:** Open it on the phone, add it to the home screen, and add a transaction.

- [ ] T-015 Recurring schedules as editable plans with split PiggyBanks
  - **Context:** Not recorded.
  - **Acceptance:** Not recorded.
  - **Deliverables:**
    - [x] Recurring schedules as editable plans with split PiggyBanks — Ledger Queue > Recurring edits everything about a schedule, including posting automatically or waiting in Pending and fixed amounts split between PiggyBanks (`0015`). Varying dates are staged on the first day of the period. Pending items can be confirmed from another PiggyBank. Deleting a PiggyBank pauses its schedules instead of deleting them. `merge_recurring_schedules.py` joins two schedules' history.
  - **Evidence:** 148 backend tests, frontend lint, build, and node tests; vault changes rehearsed on a copy with every transaction identical; browser checks on a throwaway database at 1440px and 375px.
  - **Review focus:** Edit Rental, split it, and confirm the January runs in Pending.
