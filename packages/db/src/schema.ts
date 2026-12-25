// SQLite schema for all v1 (+ a few forward-looking) tables.
// Column names match the TypeScript field names in @life-manager/shared exactly,
// so rows read back via `getAsObject()` need no camelCase<->snake_case mapping.
//
// Every table carries createdAt/updatedAt/deletedAt (soft delete) per structure.md §8,
// even where v1 doesn't use all of them yet — cheap now, avoids a migration later.

export const SCHEMA_STATEMENTS: string[] = [
  // imageUrl: a data: URI, either auto-fetched from Wikipedia by title at creation time (same
  // real-search-never-AI-guessed discipline as Entertainment's posters) or manually uploaded —
  // see structure.md's Goals section.
  `CREATE TABLE IF NOT EXISTS goals (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    description TEXT,
    category TEXT,
    type TEXT NOT NULL DEFAULT 'short-term',
    targetDate TEXT,
    status TEXT NOT NULL DEFAULT 'active',
    progressPct INTEGER NOT NULL DEFAULT 0,
    imageUrl TEXT,
    areaId TEXT,
    completedAt TEXT,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL,
    deletedAt TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS milestones (
    id TEXT PRIMARY KEY,
    goalId TEXT NOT NULL,
    title TEXT NOT NULL,
    dueDate TEXT,
    completed INTEGER NOT NULL DEFAULT 0,
    position INTEGER,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL,
    deletedAt TEXT
  )`,
  // Tasks are primarily created inside a Goal's detail view, but linkedGoalId
  // is optional — a task with none is a "quick task" (see GoalsScreen's
  // bottom Quick Tasks section) that can be assigned into a goal, or one
  // specific milestone within it (linkedMilestoneId), at any point later.
  // linkType/linkPath/linkHostname/linkTargetId are an optional single link:
  // a local file/folder path, or a Library book/video's id.
  `CREATE TABLE IF NOT EXISTS tasks (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    notes TEXT,
    dueDate TEXT,
    priority TEXT NOT NULL DEFAULT 'medium',
    status TEXT NOT NULL DEFAULT 'todo',
    linkedGoalId TEXT,
    linkedMilestoneId TEXT,
    linkType TEXT,
    linkPath TEXT,
    linkHostname TEXT,
    linkTargetId TEXT,
    assignedWatchlist INTEGER NOT NULL DEFAULT 0,
    completedAt TEXT,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL,
    deletedAt TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS events (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    description TEXT,
    startAt TEXT NOT NULL,
    endAt TEXT,
    allDay INTEGER NOT NULL DEFAULT 0,
    color TEXT NOT NULL DEFAULT 'blue',
    linkedGoalId TEXT,
    linkedTaskId TEXT,
    repeat TEXT NOT NULL DEFAULT 'none',
    repeatUntil TEXT,
    skipDates TEXT,
    reminders TEXT,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL,
    deletedAt TEXT
  )`,
  // Calendar — birthdays are a distinct, month/day-recurring concept, not a one-off dated event:
  // no `year` column tying a row to a single occurrence, so the same row shows up on the same day
  // every year the calendar renders. `year` here means birth year (optional, for showing an age),
  // never the year it recurs on.
  `CREATE TABLE IF NOT EXISTS birthdays (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    month INTEGER NOT NULL,
    day INTEGER NOT NULL,
    year INTEGER,
    notes TEXT,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL,
    deletedAt TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS accounts (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    type TEXT NOT NULL DEFAULT 'cash',
    currency TEXT NOT NULL DEFAULT 'USD',
    startingBalance REAL NOT NULL DEFAULT 0,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL,
    deletedAt TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS transactions (
    id TEXT PRIMARY KEY,
    accountId TEXT NOT NULL,
    amount REAL NOT NULL,
    type TEXT NOT NULL DEFAULT 'expense',
    category TEXT,
    date TEXT NOT NULL,
    note TEXT,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL,
    deletedAt TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS budgets (
    id TEXT PRIMARY KEY,
    category TEXT NOT NULL,
    monthlyLimit REAL NOT NULL,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL,
    deletedAt TEXT
  )`,
  // Money was simplified from full accounts/transactions/budgets bookkeeping
  // (still defined above, kept dormant rather than dropped — no destructive
  // migration without the user's explicit say-so) to a single personal
  // savings total + a wishlist, per the user's ask: they don't need
  // full-fledged daily-expense tracking, just "what's my total" and "what am
  // I saving toward." See structure.md's Money section.
  `CREATE TABLE IF NOT EXISTS savingsEntries (
    id TEXT PRIMARY KEY,
    amount REAL NOT NULL,
    type TEXT NOT NULL DEFAULT 'add',
    note TEXT,
    date TEXT NOT NULL,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL,
    deletedAt TEXT
  )`,
  // purchaseEntryId links a 'done' item to the exact savingsEntries row created for it, so undoing
  // (back to planned/cancelled) removes precisely that transaction rather than re-deriving one.
  `CREATE TABLE IF NOT EXISTS wishlistItems (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'other',
    priority TEXT NOT NULL DEFAULT 'want',
    estimatedCost REAL,
    notes TEXT,
    status TEXT NOT NULL DEFAULT 'planned',
    purchaseEntryId TEXT,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL,
    deletedAt TEXT
  )`,
  // Generic cross-module linking table (structure.md's "linking/tags" system).
  // Not surfaced in the v1 UI yet, but the table exists so nothing needs
  // migrating when a later module starts writing to it.
  `CREATE TABLE IF NOT EXISTS links (
    id TEXT PRIMARY KEY,
    entityType TEXT NOT NULL,
    entityId TEXT NOT NULL,
    linkedType TEXT NOT NULL,
    linkedId TEXT NOT NULL,
    createdAt TEXT NOT NULL,
    updatedAt TEXT,
    deletedAt TEXT
  )`,
  // Simple key-value store for app-level settings that need to persist
  // (reader executable path, etc.) — theme lives in renderer localStorage
  // since it's per-device by nature, but reader config should sync with
  // everything else once Drive sync lands, hence it lives in the DB.
  // updatedAt lets sync merge two devices' settings key by key (newest wins), see merge.ts.
  `CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT,
    updatedAt TEXT
  )`,
  // A record that a row was genuinely deleted (hardRemove, or purged from Trash). Without it, merge
  // sync can't tell "deleted here" from "never arrived here" and would bring the row back.
  // id is `${tableName}:${rowId}`.
  `CREATE TABLE IF NOT EXISTS tombstones (
    id TEXT PRIMARY KEY,
    tableName TEXT NOT NULL,
    rowId TEXT NOT NULL,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL,
    deletedAt TEXT
  )`,
  // Library — books tracked by a local file path. hostname records which
  // machine the path was added from, since a synced book list won't
  // necessarily have the file physically present on every machine.
  `CREATE TABLE IF NOT EXISTS books (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    filePath TEXT,
    hostname TEXT,
    coverImage TEXT,
    bookmarkPage INTEGER NOT NULL DEFAULT 1,
    status TEXT NOT NULL DEFAULT 'to-read',
    notes TEXT,
    category TEXT,
    syncedToDrive INTEGER NOT NULL DEFAULT 0,
    driveFileId TEXT,
    finishedAt TEXT,
    pageCount INTEGER,
    tags TEXT,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL,
    deletedAt TEXT
  )`,
  // Library — per-device local copies of a book's PDF. A book's own filePath/hostname columns
  // record only where it was *originally* added; this table additionally records every other
  // device that's since downloaded its own copy via Drive (mobile downloading desktop's synced
  // book, or vice versa), so one device's download can never clobber another device's ability to
  // open its own local copy — see structure.md's Library section for the bug this fixes.
  // deletedAt is never actually set (cleanup always goes through hardRemove, see useBooksStore's
  // removeBook) but has to exist anyway: DataStore's generic list()/create() unconditionally
  // assume every table has it (list() always filters `WHERE deletedAt IS NULL`; create() inserts
  // whatever keys the row object carries, and BookLocalFile extends BaseRow). Omitting it isn't a
  // style choice that can be skipped — it's a real "no such column: deletedAt" SQL error on every
  // single list()/create() call against this table, confirmed live (this is exactly the bug that
  // slipped through here before being caught and fixed).
  `CREATE TABLE IF NOT EXISTS bookLocalFiles (
    id TEXT PRIMARY KEY,
    bookId TEXT NOT NULL,
    hostname TEXT NOT NULL,
    filePath TEXT NOT NULL,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL,
    deletedAt TEXT
  )`,
  // One row per book per day, id `<bookId>:<date>`.
  `CREATE TABLE IF NOT EXISTS readingLogs (
    id TEXT PRIMARY KEY,
    bookId TEXT NOT NULL,
    date TEXT NOT NULL,
    fromPage INTEGER NOT NULL,
    toPage INTEGER NOT NULL,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL,
    deletedAt TEXT
  )`,

  `CREATE TABLE IF NOT EXISTS highlights (
    id TEXT PRIMARY KEY,
    bookId TEXT NOT NULL,
    page INTEGER NOT NULL,
    text TEXT NOT NULL DEFAULT '',
    note TEXT,
    color TEXT NOT NULL DEFAULT 'yellow',
    rects TEXT NOT NULL DEFAULT '[]',
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL,
    deletedAt TEXT
  )`,

  // Library — videos/playlists tracked by URL (YouTube etc.), with a
  // locally-cached thumbnail so nothing needs a live network call to render.
  `CREATE TABLE IF NOT EXISTS videos (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    url TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'video',
    thumbnail TEXT,
    status TEXT NOT NULL DEFAULT 'to-watch',
    notes TEXT,
    category TEXT,
    tags TEXT,
    minutes INTEGER,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL,
    deletedAt TEXT
  )`,
  // Library — saved article/web-page links (a 3rd Library tab alongside
  // books/videos): just a URL worth exploring later, with a preview
  // image/favicon fetched once at add time, same as every other thumbnail
  // in this app (fetch in main, inline as a data: URI).
  `CREATE TABLE IF NOT EXISTS webLinks (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    url TEXT NOT NULL,
    previewImage TEXT,
    favicon TEXT,
    notes TEXT,
    status TEXT NOT NULL DEFAULT 'to-explore',
    readLength TEXT NOT NULL DEFAULT 'short',
    tags TEXT,
    article TEXT,
    minutes INTEGER,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL,
    deletedAt TEXT
  )`,
  // Life Quotes / Reminders (structure.md's Dashboard widget). Managed from
  // Settings; the Dashboard shows one at random each time it's viewed.
  `CREATE TABLE IF NOT EXISTS quotes (
    id TEXT PRIMARY KEY,
    text TEXT NOT NULL,
    author TEXT,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL,
    deletedAt TEXT
  )`,
  // News & Updates categories. 'custom' has an editable name+prompt (e.g. the
  // seeded "Cybersecurity" one); 'global-politics'/'country'/'city' are fixed
  // built-ins — country/city need a locationValue set before they'll fetch.
  // 'blog' is a user-added site url with a fetched preview image/favicon
  // instead of an RSS/AI digest — see structure.md's News section.
  `CREATE TABLE IF NOT EXISTS newsCategories (
    id TEXT PRIMARY KEY,
    type TEXT NOT NULL,
    name TEXT NOT NULL,
    prompt TEXT,
    locationValue TEXT,
    url TEXT,
    previewImage TEXT,
    previewFavicon TEXT,
    lastFetchedAt TEXT,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL,
    deletedAt TEXT
  )`,
  // Holds only the *latest* fetch per category (replaced wholesale on
  // refresh, see ElectronDataStore.replaceNewsItems) — this is a live digest,
  // not an archive, so there's no unbounded growth to worry about.
  `CREATE TABLE IF NOT EXISTS newsItems (
    id TEXT PRIMARY KEY,
    categoryId TEXT NOT NULL,
    title TEXT NOT NULL,
    summary TEXT,
    url TEXT NOT NULL,
    source TEXT,
    publishedAt TEXT,
    category TEXT,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL,
    deletedAt TEXT
  )`,
  // Entertainment / Leisure — the "worth your time" verdict fields are filled
  // in by the AI shortly after a row is created (async, non-blocking — the
  // card shows up immediately, verdict fields populate a moment later), and
  // are always advisory: userNotes lets the user record their own take
  // regardless of what the AI said.
  `CREATE TABLE IF NOT EXISTS entertainment (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    type TEXT NOT NULL DEFAULT 'other',
    status TEXT NOT NULL DEFAULT 'considering',
    verdict TEXT,
    reasoning TEXT,
    skillsImproved TEXT,
    benefits TEXT,
    timeCostEstimate TEXT,
    addictiveness TEXT,
    mentalEffects TEXT,
    aiGeneratedAt TEXT,
    aiProvider TEXT,
    notes TEXT,
    thumbnail TEXT,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL,
    deletedAt TEXT
  )`,
  // Earning Ways — the guide* fields are generated on demand the first time
  // the detail view opens for a row (not eagerly on create, unlike
  // Entertainment's verdict), then cached here until "Regenerate" is used.
  // Multi-item fields (steps, pitfalls, resources) are newline-separated
  // plain text rather than JSON, consistent with the rest of this schema.
  `CREATE TABLE IF NOT EXISTS earningWays (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'other',
    status TEXT NOT NULL DEFAULT 'idea',
    source TEXT NOT NULL DEFAULT 'user',
    notes TEXT,
    guideOverview TEXT,
    guideSteps TEXT,
    guideSkillsNeeded TEXT,
    guideTools TEXT,
    guideTimeline TEXT,
    guideIncomePotential TEXT,
    guidePitfalls TEXT,
    guideResources TEXT,
    guideGeneratedAt TEXT,
    guideProvider TEXT,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL,
    deletedAt TEXT
  )`,
  // Jobs — saved searches (keywords + an AI framing prompt for what to
  // prioritize). jobListings holds only the latest fetch per search
  // (hard-deleted/reinserted, same live-digest pattern as newsItems), sourced
  // from real job APIs/feeds — never AI-generated, see ai/jobs.ts.
  `CREATE TABLE IF NOT EXISTS jobSearches (
    id TEXT PRIMARY KEY,
    label TEXT NOT NULL,
    keywords TEXT NOT NULL,
    prompt TEXT,
    lastFetchedAt TEXT,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL,
    deletedAt TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS jobListings (
    id TEXT PRIMARY KEY,
    searchId TEXT NOT NULL,
    title TEXT NOT NULL,
    company TEXT,
    location TEXT,
    url TEXT NOT NULL,
    source TEXT NOT NULL,
    tags TEXT,
    aiNote TEXT,
    postedAt TEXT,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL,
    deletedAt TEXT
  )`,
  // File Manager (optional, enabled from Settings) — a self-referencing
  // category tree (parentId) for organizing links to real folders/files on
  // disk. Each link records the hostname it was added from; opening one is
  // only ever attempted when that matches the current machine — see
  // structure.md for why (this is not a synced file store, just organized
  // shortcuts, and a path from another machine may not exist here at all).
  `CREATE TABLE IF NOT EXISTS fileCategories (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    parentId TEXT,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL,
    deletedAt TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS fileLinks (
    id TEXT PRIMARY KEY,
    categoryId TEXT NOT NULL,
    label TEXT NOT NULL,
    path TEXT NOT NULL,
    isFolder INTEGER NOT NULL DEFAULT 1,
    hostname TEXT NOT NULL,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL,
    deletedAt TEXT
  )`,
  // Time Table — a recurring *weekly* routine, distinct from Calendar's
  // date-specific events. Multiple named tables (Normal routine, Holiday, Leave, ...) can exist
  // side by side — 'default' is the one every install starts with (its id is a literal constant,
  // not a generated one, so the ALTER TABLE migration below can backfill every pre-existing
  // daySchedules/timeSlots row to it with a plain column DEFAULT, no separate backfill code
  // needed). One daySchedules row per (tableId, dayOfWeek) — 0=Sun..6=Sat, always exactly 7 per
  // table, seeded once per table and only ever updated, never added/removed individually — holds
  // that day's wake/sleep time; timeSlots hold what to do within it, also keyed by (tableId,
  // dayOfWeek) so they repeat every week rather than being tied to one date.
  `CREATE TABLE IF NOT EXISTS timeTables (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    autoFrom TEXT,
    autoTo TEXT,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL,
    deletedAt TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS daySchedules (
    id TEXT PRIMARY KEY,
    tableId TEXT NOT NULL DEFAULT 'default',
    dayOfWeek INTEGER NOT NULL,
    wakeTime TEXT NOT NULL DEFAULT '07:00',
    sleepTime TEXT NOT NULL DEFAULT '23:00',
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL,
    deletedAt TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS timeSlots (
    id TEXT PRIMARY KEY,
    tableId TEXT NOT NULL DEFAULT 'default',
    dayOfWeek INTEGER NOT NULL,
    startTime TEXT NOT NULL,
    endTime TEXT NOT NULL,
    label TEXT NOT NULL,
    notes TEXT,
    color TEXT NOT NULL DEFAULT 'blue',
    areaId TEXT,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL,
    deletedAt TEXT
  )`,
  // Links a Goals/Milestone task (one on the Assigned Tasks watchlist — see Task.assignedWatchlist)
  // to a specific Time Table slot, so it shows up on that slot and "what do I need to do right now"
  // is visible from Time Table itself. Many-to-many by design: the same task can link to several
  // slots (e.g. a Monday AND a Tuesday occurrence, even across different named routines), and a
  // slot could in principle have more than one linked task.
  `CREATE TABLE IF NOT EXISTS taskSlotLinks (
    id TEXT PRIMARY KEY,
    taskId TEXT NOT NULL,
    slotId TEXT NOT NULL,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL,
    deletedAt TEXT
  )`,
  // Health — four sub-areas sharing one screen (tabs), one store, and this
  // one schema comment. exercises repeat weekly like Time Table (daysOfWeek,
  // not a date); doctorAppointments are date-specific; foods get AI-generated
  // benefits/calories/considerations shortly after being added, same
  // async-enrichment pattern as Entertainment; bodyMetrics is a simple
  // dated weight log for a trend view.
  `CREATE TABLE IF NOT EXISTS exercises (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'strength',
    daysOfWeek TEXT NOT NULL DEFAULT '',
    durationMinutes INTEGER,
    sets INTEGER,
    reps INTEGER,
    notes TEXT,
    videoUrl TEXT,
    videoThumbnail TEXT,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL,
    deletedAt TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS doctorAppointments (
    id TEXT PRIMARY KEY,
    doctorName TEXT NOT NULL,
    specialty TEXT,
    appointmentAt TEXT NOT NULL,
    reason TEXT,
    notes TEXT,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL,
    deletedAt TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS foods (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    quantity TEXT NOT NULL,
    price REAL,
    benefits TEXT,
    caloriesEstimate TEXT,
    considerations TEXT,
    aiGeneratedAt TEXT,
    aiProvider TEXT,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL,
    deletedAt TEXT
  )`,
  // Mind Maps — one row per map; the whole canvas (nodes/edges/strokes/
  // viewport) is a single JSON document in `data` (see MindMapData in
  // packages/shared). Hard-deleted on remove, like Library items, since a
  // map can carry sizable inlined data: URI images.
  `CREATE TABLE IF NOT EXISTS mindMaps (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    data TEXT NOT NULL DEFAULT '{}',
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL,
    deletedAt TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS bodyMetrics (
    id TEXT PRIMARY KEY,
    date TEXT NOT NULL,
    weight REAL NOT NULL,
    unit TEXT NOT NULL DEFAULT 'kg',
    notes TEXT,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL,
    deletedAt TEXT
  )`,
  // Planner — see packages/shared/src/planner.ts for what each one means.
  `CREATE TABLE IF NOT EXISTS habits (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    color TEXT NOT NULL DEFAULT 'emerald',
    daysOfWeek TEXT NOT NULL DEFAULT '0,1,2,3,4,5,6',
    timesPerWeek INTEGER,
    goalId TEXT,
    areaId TEXT,
    archived INTEGER NOT NULL DEFAULT 0,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL,
    deletedAt TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS dailyLogs (
    id TEXT PRIMARY KEY,
    refId TEXT NOT NULL,
    date TEXT NOT NULL,
    done INTEGER NOT NULL DEFAULT 1,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL,
    deletedAt TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS lifeAreas (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    color TEXT NOT NULL DEFAULT 'blue',
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL,
    deletedAt TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS inboxItems (
    id TEXT PRIMARY KEY,
    text TEXT NOT NULL,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL,
    deletedAt TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS notes (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL DEFAULT '',
    body TEXT NOT NULL DEFAULT '',
    links TEXT NOT NULL DEFAULT '[]',
    pinned INTEGER NOT NULL DEFAULT 0,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL,
    deletedAt TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS people (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    relation TEXT,
    phone TEXT,
    email TEXT,
    birthdayId TEXT,
    giftIdeas TEXT,
    notes TEXT,
    lastTalked TEXT,
    contactEveryDays INTEGER,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL,
    deletedAt TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS bills (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    amount REAL NOT NULL,
    cycle TEXT NOT NULL DEFAULT 'monthly',
    nextDate TEXT NOT NULL,
    anchorDay INTEGER NOT NULL DEFAULT 1,
    remindDays INTEGER NOT NULL DEFAULT 3,
    active INTEGER NOT NULL DEFAULT 1,
    notes TEXT,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL,
    deletedAt TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS loans (
    id TEXT PRIMARY KEY,
    person TEXT NOT NULL,
    direction TEXT NOT NULL DEFAULT 'lent',
    amount REAL NOT NULL,
    date TEXT NOT NULL,
    dueDate TEXT,
    settledAt TEXT,
    notes TEXT,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL,
    deletedAt TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS savingTargets (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    targetAmount REAL NOT NULL,
    wishlistItemId TEXT,
    goalId TEXT,
    targetDate TEXT,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL,
    deletedAt TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS targetDeposits (
    id TEXT PRIMARY KEY,
    targetId TEXT NOT NULL,
    amount REAL NOT NULL,
    date TEXT NOT NULL,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL,
    deletedAt TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS reviews (
    id TEXT PRIMARY KEY,
    type TEXT NOT NULL,
    date TEXT NOT NULL,
    topThree TEXT NOT NULL DEFAULT '[]',
    wentWell TEXT,
    improve TEXT,
    notes TEXT,
    aiSummary TEXT,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL,
    deletedAt TEXT
  )`,
];

/** Columns added to a table after it first shipped, as [table, column, definition]. Both drivers run
 * this one list at startup (skipping columns that already exist), since `CREATE TABLE IF NOT EXISTS`
 * does nothing for someone who already has the table. A new column needs an entry here *and* in its
 * CREATE TABLE above.
 *
 * NOT NULL columns need a DEFAULT, which SQLite also applies to every existing row. That is what
 * makes old web links "short reads" and puts old schedules in the 'default' time table without any
 * separate backfill. */
export const COLUMN_MIGRATIONS: [table: string, column: string, definition: string][] = [
  ['exercises', 'videoUrl', 'TEXT'],
  ['exercises', 'videoThumbnail', 'TEXT'],
  ['entertainment', 'thumbnail', 'TEXT'],
  ['tasks', 'linkType', 'TEXT'],
  ['tasks', 'linkPath', 'TEXT'],
  ['tasks', 'linkHostname', 'TEXT'],
  ['tasks', 'linkTargetId', 'TEXT'],
  ['books', 'category', 'TEXT'],
  ['videos', 'category', 'TEXT'],
  ['newsCategories', 'url', 'TEXT'],
  ['newsCategories', 'previewImage', 'TEXT'],
  ['newsCategories', 'previewFavicon', 'TEXT'],
  ['wishlistItems', 'purchaseEntryId', 'TEXT'],
  ['goals', 'imageUrl', 'TEXT'],
  ['tasks', 'linkedMilestoneId', 'TEXT'],
  ['books', 'syncedToDrive', 'INTEGER NOT NULL DEFAULT 0'],
  ['books', 'driveFileId', 'TEXT'],
  ['webLinks', 'readLength', "TEXT NOT NULL DEFAULT 'short'"],
  ['daySchedules', 'tableId', "TEXT NOT NULL DEFAULT 'default'"],
  ['timeSlots', 'tableId', "TEXT NOT NULL DEFAULT 'default'"],
  // bookLocalFiles and links both shipped without columns the generic list()/create() require.
  ['bookLocalFiles', 'deletedAt', 'TEXT'],
  ['newsItems', 'category', 'TEXT'],
  ['wishlistItems', 'priority', "TEXT NOT NULL DEFAULT 'want'"],
  ['tasks', 'assignedWatchlist', 'INTEGER NOT NULL DEFAULT 0'],
  ['links', 'updatedAt', 'TEXT'],
  ['links', 'deletedAt', 'TEXT'],
  ['settings', 'updatedAt', 'TEXT'],
  ['events', 'repeat', "TEXT NOT NULL DEFAULT 'none'"],
  ['events', 'repeatUntil', 'TEXT'],
  ['events', 'skipDates', 'TEXT'],
  ['events', 'reminders', 'TEXT'],
  ['milestones', 'position', 'INTEGER'],
  ['tasks', 'completedAt', 'TEXT'],
  ['goals', 'areaId', 'TEXT'],
  ['goals', 'completedAt', 'TEXT'],
  ['books', 'finishedAt', 'TEXT'],
  ['books', 'pageCount', 'INTEGER'],
  ['books', 'tags', 'TEXT'],
  ['videos', 'tags', 'TEXT'],
  ['videos', 'minutes', 'INTEGER'],
  ['webLinks', 'tags', 'TEXT'],
  ['webLinks', 'article', 'TEXT'],
  ['webLinks', 'minutes', 'INTEGER'],
  ['timeSlots', 'areaId', 'TEXT'],
  ['timeTables', 'autoFrom', 'TEXT'],
  ['timeTables', 'autoTo', 'TEXT'],
];

/** Live digests, replaced wholesale on every refresh. Their deletions aren't worth a tombstone. */
export const EPHEMERAL_TABLES: ReadonlySet<string> = new Set(['newsItems', 'jobListings']);

/** Deleted rows stay recoverable in Trash for this long before being removed for good. */
export const TRASH_DAYS = 30;
