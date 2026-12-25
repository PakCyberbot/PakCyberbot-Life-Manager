# SUGGESTIONS

Ideas and fixes for the desktop and mobile apps, based on v1.4.1 (reviewed 25 December 2026).
Nothing here has been built. **Tick what you want** (`- [ ]` → `- [x]`), then ask Claude Code to build the ticked items. You can write notes under any item.

**Size:** `S` = small change · `M` = a proper feature · `L` = big, best done alone
**Where:** 🖥️ desktop · 📱 mobile · 🔁 both
**Proof (sections 1 and 2):** ✅ = I reproduced it or saw it on screen · 🔍 = found by reading the code, not run

## If you only pick ten

| Order | Items | Why |
|---|---|---|
| 1 | A1 | With Auto Sync on and no internet, the desktop app may never open |
| 2 | A2, A3, A4 | These can lose your data |
| 3 | B1, B2 | Daily annoyances: a book's status is stuck, and deleting a goal hides its tasks |
| 4 | D1, D2 | The two changes that make it feel like a new app: a Today page and Ctrl+K |
| 5 | E1, E2 | The best new modules for managing your life: habits and a daily/weekly review |

---

## 1. Fix first: your data

- [ ] **A1. App can fail to open when offline** ✅ 🖥️ `S`
  With Auto Sync on and Drive connected, startup contacts Google before creating the window. With no internet that call throws an error nothing catches, so the window is never created. I confirmed the uncaught error with a simulated network failure, not in the installed app. Fix: catch it, open anyway, and show "offline, will sync later".
- [ ] **A2. Stop sync from overwriting newer data** 🔍 🔁 `M`
  Push never checks whether Drive has a newer copy. If you edit on the phone and the PC before either one syncs, one side's edits are silently lost. Fix: check first, then ask "keep this device / keep Drive / save both".
- [ ] **A3. Allow only one running copy of the desktop app** 🔍 🖥️ `S`
  Each open copy holds the whole database in memory, so two copies overwrite each other's changes. Opening it again should bring the existing window to the front.
- [ ] **A4. Automatic backups** 🔍 🖥️ `M`
  Keep dated local copies (for example 7 daily and 4 weekly), plus one before every pull or import, with a "Restore from…" list in Settings. Today a pull or import on desktop replaces everything with no copy kept.
- [ ] **A5. Safer saving on desktop** 🔍 🖥️ `S`
  The database file is overwritten directly. A crash or power cut during a save could damage it. Write to a temporary file, then swap it in.
- [ ] **A6. Undo and Trash** 🔁 `M`
  Most delete buttons act immediately, with no question and no undo. Add a "Deleted · Undo" message and a 30-day Trash. Most deletes only mark the row as deleted, so much of this already exists underneath.
- [ ] **A7. Sync you can see** 🔍 🔁 `M`
  A small cloud icon: synced / syncing / waiting / failed / reconnect needed. Failed background pushes are currently hidden, and "Connected" only means a login was saved, not that it still works.
- [ ] **A8. One broken row shouldn't blank the whole app** ✅ 🔁 `S`
  One invalid value in my test data turned the entire window white. Add an error screen per section with "Reload" and "Export backup".
- [ ] **A9. True merge sync** 🔁 `L`
  Merge row by row instead of replacing the whole file, so both devices' edits survive. A2 is the cheap protection; this is the full solution.

## 2. Bugs

- [ ] **B1. Book status can never change** 🔍 🔁 `S`
  Nothing in either app sets "reading" or "finished", so every book stays "to-read". Add the dropdown that videos have, and switch to "reading" when a book is first opened.
- [ ] **B2. Deleting a goal strands its tasks** ✅ 🔁 `S`
  They stay attached to the deleted goal, so they don't appear in Quick Tasks. Ask: delete them too, or move them to Quick Tasks?
- [ ] **B3. All-day events archive too early** ✅ 🔁 `S`
  In Pakistan time, today's all-day event moves to Archived at 5 am. Timed events with no end time archive the minute they start.
- [ ] **B4. Wrong date after midnight** 🔍 🔁 `S`
  Between 12 am and 5 am, new savings entries and completed wishlist purchases (both apps) and new weight entries (desktop) default to yesterday.
- [ ] **B5. Wishlist cost changes don't always reach Savings** ✅ 🔁 `S`
  Adding a cost to a finished item creates no expense. Clearing the cost leaves the old expense there.
- [ ] **B6. Time Table reminders may open an Android settings page** 🔍 📱 `S`
  Calendar reminders already have the fix for this; Time Table reminders don't. On Android 12+ without the "Alarms & reminders" permission, it can happen each time the app starts.
- [ ] **B7. "Upcoming events" never goes above 3** ✅ 🔁 `S`
  The dashboard counts a list already cut to three.
- [ ] **B8. The "12" is cut off on the Classic clock** ✅ 🔁 `S`
- [ ] **B9. Dashboard ignores event colours** ✅ 🔁 `S`
  Every event has a blue dot, whatever colour you picked.
- [ ] **B10. Closing quote mark floats at the far right** ✅ 🔁 `S`
  On the quote card it should follow the last word.
- [ ] **B11. Sidebar is too tall for the smallest window** ✅ 🖥️ `S`
  The bottom is cut off, and zooming in makes it worse. Make the menu scroll.
- [ ] **B12. Weight change mixes kg and lb** 🔍 🖥️ `S`
  It also always shows gaining as red, which is wrong if you're trying to gain. Let me set a target instead.
- [ ] **B13. Esc closes two popups at once** 🔍 🖥️ `S`
  Pressing Esc in a task popup also closes the goal behind it. Clicking outside a popup also throws away what you typed.
- [ ] **B14. "No AI info, configure a provider" when the call simply failed** 🔍 🖥️ `S`
  Food and Entertainment should show the real reason and a Retry button.
- [ ] **B15. Outdated text in Settings** ✅ 🖥️ `S`
  "What's coming next", "accounts in Money", and "see the chat for exact steps" no longer make sense. Replace the last one with real Google setup steps.

## 3. Finish what's half-built

The database already supports most of these; only the screens are missing.

- [ ] **C1. Full event editing** 🖥️ `S`: end time, description, and changing the date
- [ ] **C2. Repeating events** 🔁 `M`: daily, weekly, monthly, yearly
- [ ] **C3. Edit savings entries, exercises and appointments** 🖥️ `S`: today you must delete and re-add them
- [ ] **C4. Milestones: rename, due date, drag to reorder** 🖥️ `S`
- [ ] **C5. Full savings history** 🖥️ `S`: only 12 entries are shown; add "show all", month filter and search
- [ ] **C6. Attach or replace a PDF on an existing book, and rename it** 🖥️ `S`
- [ ] **C7. Edit videos and web links on desktop** 🖥️ `S`: mobile can already do this
- [ ] **C8. Filter and sort Goals** 🖥️ `S`: active / completed, category, due date; completed ones collapse
- [ ] **C9. Hide completed quick tasks** 🔁 `S`: "Show done" switch and "Clear completed"

## 4. Design and feel

- [ ] **D1. A real "Today" dashboard** 🔁 `M`
  One page answering "what do I do now?": current time slot and what's next, tasks due or overdue, events, birthdays, exercises, appointments. The dashboard currently leaves out tasks, birthdays, exercises and appointments.
- [ ] **D2. Ctrl+K search and commands** 🖥️ `M`
  Find any goal, task, book, link, event or mind map, jump to any screen, or create something, all from the keyboard.
- [ ] **D3. Quick Add everywhere** 🔁 `M`
  One "+" (Ctrl+N on desktop, a floating button on mobile) for a task, event, expense, link or note.
- [ ] **D4. Use the full screen** ✅ 🖥️ `M`
  On a 1920 px monitor, content fills only about half the width. Add wider layouts and more columns.
- [ ] **D5. Better sidebar** 🖥️ `M`
  Group the 13 items (Plan · Money · Learn · Life · Tools), collapse to icons, drag to reorder, pin favourites.
- [ ] **D6. Settings with tabs and search** ✅ 🖥️ `M`
  It's one page about six screens long. Split it: General · Sync & Backup · AI · News & Jobs · Library.
- [ ] **D7. Movable dashboard cards** 🖥️ `M`
  Choose, reorder and resize cards.
- [ ] **D8. Show urgency** ✅ 🔁 `S`
  An overdue goal looks the same as any other. Use red for overdue, amber for soon, and plain words such as "6 days late".
- [ ] **D9. Charts** 🔁 `M`
  Savings over time, spending by month, weight trend, tasks finished per week.
- [ ] **D10. Themes** 🔁 `M`
  Choose an accent colour, plus a pure black (AMOLED) theme and a PakCyberbot "hacker green" theme.
- [ ] **D11. One colour per section** 🔁 `S`
  Thirteen sections share six colours, so Savings, Earning Ways and the main buttons all look green.
- [ ] **D12. Arrows on dropdowns** ✅ 🔁 `S`
  They look like plain text boxes. Wishlist rows also show the status twice.
- [ ] **D13. Consistent messages** 🔁 `S`
  Short success, error and undo pop-ups, instead of silence or browser-style alert boxes.
- [ ] **D14. Small animations** 🔁 `S`
  Soft page changes, a tick effect for finished tasks, a small celebration for finished goals. Respects "reduce motion".
- [ ] **D15. Bundle the intended font** 🔁 `S`
  The design asks for Inter but doesn't include it, so each computer uses its own fallback.
- [ ] **D16. First-run setup** 🔁 `M`
  Pick sections, currency and theme, connect Drive and AI, or explore with sample data.
- [ ] **D17. Keyboard and screen-reader support** 🔁 `M`
  Labels on icon buttons, focus kept inside popups, visible focus outline.
- [ ] **D18. Remember where I was** 🔁 `S`
  Reopen on the last screen and tab, with back and forward on desktop.

## 5. New features for managing your life

- [ ] **E1. Habit tracker** 🔁 `L`
  Daily or weekly habits, streaks, a year heatmap, optional link to a goal. "Never miss twice" rather than punishing one missed day.
- [ ] **E2. Daily and weekly review** 🔁 `M`
  Morning: pick your top three. Evening: what went well, move unfinished tasks. Sunday: a guided weekly review. `framework.md` §8 already describes these rituals, but the app doesn't support them.
- [ ] **E3. Journal** 🔁 `M`
  One entry a day with mood and energy, "on this day" memories and search.
- [ ] **E4. Focus timer** 🔁 `M`
  Pomodoro sessions on a task or time slot, with totals per goal so you see where your hours really go.
- [ ] **E5. Plan vs. actual** 🔁 `M`
  Mark time slots done or skipped, then see how closely the week followed your Time Table.
- [ ] **E6. Inbox** 🔁 `M`
  Drop any thought in one place and sort it later into a task, event, goal, link or note.
- [ ] **E7. Task board and priority matrix** 🖥️ `M`
  See all tasks across goals as To do / Doing / Done, or as urgent / important.
- [ ] **E8. Repeating tasks and subtasks** 🔁 `M`
- [ ] **E9. Notes** 🔁 `L`
  Markdown notes that link to goals, books and events, and to each other.
- [ ] **E10. Subscriptions and bills** 🔁 `M`
  Renewal dates, monthly total, a reminder before you're charged.
- [ ] **E11. Spending categories and budgets** 🔁 `M`
  Categorise expenses, set monthly limits, get a warning at 80%.
- [ ] **E12. Saving targets** 🔁 `M`
  Set money aside for a wishlist item or goal and see "at this pace: March 2027".
- [ ] **E13. Loans: who owes whom** 🔁 `S`
- [ ] **E14. Net worth and assets** 🔁 `M`
  Laptop, phone and gold, with purchase date, value and warranty end.
- [ ] **E15. People** 🔁 `M`
  Contacts with birthdays, gift ideas, last-talked date and a "get in touch" nudge.
- [ ] **E16. Important documents** 🔁 `L`
  CNIC, passport, certificates and warranties with expiry reminders. Needs I1 first.
- [ ] **E17. Skills and certifications** 🔁 `M`
  Level, hours, courses and exam dates, linked to books, videos and goals.
- [ ] **E18. Life areas** 🔁 `M`
  Give goals, habits and time an area (Health, Career, Money, Family…) and see which one you're neglecting.
- [ ] **E19. Year in review** 🔁 `M`
  Goals finished, books read, money saved and best streaks, as a shareable image.

## 6. Upgrades to existing sections

**Calendar and Time Table**
- [ ] **F1. Week and day views** with drag to move or resize 🖥️ `L`
- [ ] **F2. Show everything with a date**: tasks, goals, milestones and appointments, each switchable 🔁 `M`
- [ ] **F3. Windows notifications and tray icon** for events and time slots 🖥️ `M`
- [ ] **F4. Custom reminders per event** (10 min, 1 hour, 1 day) 🔁 `S`
- [ ] **F5. Google Calendar or .ics import/export** 🔁 `L`
- [ ] **F6. Drag time slots, and warn when they overlap** 🖥️ `M`
- [ ] **F7. Automatic table switch**, for example "Holiday" between two dates 🔁 `S`

**Library**
- [ ] **F8. Search, sort, tags and status filter** 🔁 `M`
- [ ] **F9. Reading progress**: pages, %, pages per day and a yearly book goal 🔁 `M`
- [ ] **F10. Highlights and notes in the PDF reader** 🔁 `L`
- [ ] **F11. Reader mode**: save the article text to read offline 🔁 `L`
- [ ] **F12. "Pick something for me"**: "I have 15 minutes" suggests a short read or video 🔁 `S`

**Goals**
- [ ] **F13. Goal templates**: exam, fitness, saving, launching a project 🔁 `S`
- [ ] **F14. Measurable goals**: a number target such as 100,000 PKR or 10 km, updated automatically from Savings or Health 🔁 `M`
- [ ] **F15. Timeline view** of goals and milestones 🖥️ `M`

**Health**
- [ ] **F16. Mark exercises done** and see streaks and history 🔁 `M`
- [ ] **F17. Water, sleep, steps and custom measurements** 🔁 `M`
- [ ] **F18. Medicine reminders** 🔁 `M`
- [ ] **F19. Target weight with a trend line** 🔁 `S`

**Mind Maps**
- [ ] **F20. Export as PNG or PDF** 🖥️ `S`
- [ ] **F21. Auto-arrange and ready-made templates** 🖥️ `M`
- [ ] **F22. Turn an idea into a goal or task** 🖥️ `S`

**Jobs, Earning Ways, News, Entertainment**
- [ ] **F23. Save jobs and track applications**: saved → applied → interview → offer. Refreshing currently replaces the whole list 🔁 `M`
- [ ] **F24. Income log per earning way**, feeding into Savings 🔁 `M`
- [ ] **F25. Turn an earning guide into a goal with tasks** 🖥️ `S`
- [ ] **F26. News: save to Library, mark as read, hide a source** 🔁 `S`
- [ ] **F27. Automatic morning refresh** of news and jobs 🖥️ `S`
- [ ] **F28. Entertainment: filter, my own rating, time spent** 🔁 `S`

## 7. Mobile

You chose to keep mobile mostly view-only, so tick only what you'd really use on the phone.

- [ ] **G1. Add and edit Calendar events** 📱 `M`
- [ ] **G2. One-tap Quick Task** 📱 `S`: today it's More → Goals → Edit → Add
- [ ] **G3. Your own bottom bar**: choose the tabs. Goals and Calendar are hidden under More 📱 `S`
- [ ] **G4. Home-screen widgets**: today's tasks, next slot, quick add 📱 `L`
- [ ] **G5. Time Table screen**: other days and switching routine; mobile only shows today 📱 `M`
- [ ] **G6. Log health on the phone**: exercise done, weight, food 📱 `M`
- [ ] **G7. Tap a job to open it**: job cards do nothing when tapped 📱 `S`
- [ ] **G8. Full Entertainment, Earning and Food details**: currently cut short or missing 📱 `S`
- [ ] **G9. Fingerprint or PIN lock** 📱 `M`
- [ ] **G10. Pull down to refresh, swipe to finish or delete** 📱 `M`
- [ ] **G11. Buttons on notifications**: Done, Snooze 📱 `M`
- [ ] **G12. More reminders**: tasks, birthdays, appointments 📱 `S`
- [ ] **G13. Sync when the app comes back to the front**, not only at startup 📱 `S`
- [ ] **G14. Share PDFs and images into the app** 📱 `M`
- [ ] **G15. Larger touch targets and light vibration** 📱 `S`
- [ ] **G16. Tablet and landscape layout** 📱 `M`

## 8. AI

- [ ] **H1. Ask your life** 🔁 `L`: "What did I spend on food?", "What's overdue?". It shows which data it will send first
- [ ] **H2. Type naturally** 🔁 `M`: "dentist Tuesday 5pm" becomes an event you confirm
- [ ] **H3. Break a goal into milestones and tasks** 🖥️ `M`: you approve each one
- [ ] **H4. AI weekly review** 🖥️ `M`: patterns, wins and one suggestion
- [ ] **H5. Plan my day** 🖥️ `M`: fits due tasks into free time slots
- [ ] **H6. Summarise a book chapter or saved article** 🖥️ `M`
- [ ] **H7. Edit your framework inside the app** 🖥️ `M`
  `framework.md` is still mostly placeholders, although AI verdicts use it. The installed app reads its own bundled copy, so editing the project file doesn't change it until a rebuild.
- [ ] **H8. Choose the AI model per provider** 🖥️ `S`: only opencode has a model picker; the others are fixed in code
- [ ] **H9. Local AI with Ollama** 🖥️ `M`: private, free and offline

## 9. Security and privacy

- [ ] **I1. Protect saved keys properly** 🔁 `L`
  API keys and Google tokens are encrypted, but the encryption key is in the source code, and the encrypted values travel inside Drive copies and backups. Anyone with both can read them. Use a password you choose or per-device Windows/Android protection. Your Realme phone had an Android key-store failure before, so it needs a fallback.
- [ ] **I2. Leave keys out of exported backups** 🔁 `S`: works as a quick improvement before I1
- [ ] **I3. Password-protected backups** 🔁 `M`
- [ ] **I4. App lock on desktop** 🖥️ `M`
- [ ] **I5. Only open safe links** 🖥️ `S`: links, including ones from news feeds, go to Windows without checking that they are http or https
- [ ] **I6. Upgrade Electron** 🖥️ `M`: version 31 no longer gets security updates
- [ ] **I7. Stronger Google sign-in and website preview windows** 🔁 `S`: add PKCE/state checks to sign-in and limit what preview pages can open
- [ ] **I8. Privacy mode** 🔁 `S`: one click hides money and health numbers, useful when recording videos

## 10. Speed and maintenance

- [ ] **J1. Store images outside the database** 🔁 `L`: every small edit re-saves, and with Auto Sync re-uploads, the entire database including pictures
- [ ] **J2. Limit image size and download time on desktop** 🖥️ `S`: mobile already does both
- [ ] **J3. Storage page** 🔁 `S`: what's using space, plus "clean up deleted items"
- [ ] **J4. Update notice** 🔁 `S`: "Version X is available" with a download link
- [ ] **J5. Automatic updates** 🖥️ `M`
- [ ] **J6. Export to CSV or JSON** 🔁 `S`: savings, tasks and books
- [ ] **J7. Automatic checks on GitHub** `S`: run the tests on every push. All 118 pass today
- [ ] **J8. Tests for sync, and screen tests** `M`: the riskiest code has the least coverage
- [ ] **J9. "Copy error details" button** 🔁 `S`: makes bug reports easier
- [ ] **J10. Urdu and right-to-left support** 🔁 `L`

---

## Suggested order

1. **Safety release:** A1–A8 and all of section 2. Mostly small, and it makes everything after it safer.
2. **"Feels new" release:** D1, D2, D3, D4, D6, D8, D12, and section 3.
3. **Life-management release:** E1, E2, E4, F2, F3, F16.
4. **Mobile release:** G1, G2, G3, G5, G12, then widgets (G4).

Do A2 before adding more mobile editing: the more you edit on both devices, the more likely a sync overwrite becomes.

## My own ideas

- [ ]
- [ ]
- [ ]

## How this was checked

I read the main screens, data stores, sync, AI and notification code, and skimmed or skipped some of the rest (such as most of the Mind Map editor and the PDF reader). I also viewed 12 screens of the two apps in a browser with made-up data. The tests and type checks pass. I did not open your real database, run the installed app, test on a phone, or use your Google or AI accounts.
