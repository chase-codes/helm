# Helm UX interaction grammar

Twelve rules the operator UI follows. The code already encodes them — mostly as comments
beside the guard that enforces each one — and this file consolidates them so a new
surface inherits the rules instead of re-deciding them. Each rule cites the code and tests
that enforce it. The rules came out of the 2026-08-15 operator UX eval and the issue cluster
it produced: #85, #86, #87, #88, #89, #90, #91, #92, with #22 (shift-click pivot) and #58
(double-click takes) behind rules 6 and 3.

What the controls are called (the ten words, ‹ Previous / Next ›, the rail hint sentence,
page names) lives in `docs/ux-vocabulary.md`.

The rules are stated for the **operator** window. The audience/leader output is a
different surface with its own constraints (see rule 8's carve-out).

## 1. Red means on-air. Only red.

One colour, `T.live`, says "the congregation sees this" on every page and in every theme
family. Green (`T.go`) is reserved for the opposite meaning — "put this on screen" — and
never reports state. Every page's status chip takes its words and tone from one helper,
`screenStatus()` (`src/shared/presentation/screenOwner.ts`), and its colour from
`screenToneColor()` (`src/renderer/operator/transport.ts`): own content `T.live`
(`LIVE ON SCREEN`), another page's content `T.faint` (`LIVE FROM SONGS` / `SERMON` /
`PRE-SERVICE`), logo `T.accent`, black `T.dim` (`NOTHING ON SCREEN`). On the Sermon page
"own" means the track the chip sits on: a verse that is live reads `LIVE ON SCREEN` on
Scripture and `LIVE FROM SCRIPTURE`, faint, on Message and Slides (`MESSAGE` and `SLIDES`
likewise), so the chip is never red over a hero that is not what the congregation sees. The Header chip
keeps its own resolver (`Header.tsx:52`) because it is global.

On rows and heroes the signal is one ring and one word: whatever is on the audience
screen wears `liveRing(T)` (2px `T.live`) and the red `LIVE` badge, on every rail and both
heroes. The cued item, the delete-selection and the `QUEUED` badge wear the track colour
(`T.accent` for Songs and Pre-service, `T.scripture`, `T.message`, `T.sermon` for Slides),
never red.

The cued item says so with one badge, `CuedBadge`: a dot and `CUED` in quiet grey (`T.dim`)
on every rail, schedule and library, whatever the track, so the only coloured state words
are the red `LIVE` and the track-colour `QUEUED`. On Pre-service, where a click cues, the
ring of a card that is only picked (a right-click, or the card the cue moved on from) is
quieter than the cued card's ring.

Every page's centre pane opens with the same row, `PageHeaderRow`: what is cued on the
left, and the status chip at the right end, directly under the header's own chip. The left
side is a title and one quiet line under it: the song with its author and key, the
reference with its translations, the tape with its number and date, the presentation with
`Slide 2 of 5`, the pre-service card with `CUED` and its kind. Both lines keep their height
when nothing is cued and their text truncates; the chip keeps its footprint. The hero
under the row names only the part: the section on Songs, the paragraph on Message.

**Enforced by**
- `src/shared/theme.ts:4` — `live` token on the `Theme` interface; every one of the ten palettes (`theme.ts:18-31`) defines it as a red, and `go` as a green.
- `src/shared/presentation/screenOwner.ts` — `pageOfKey` maps each live-key kind to its Header tab and `trackOfKey` to its Sermon track; `screenStatus` returns the chip's words and tone, and takes the track from `SermonCenter` (`TRACK_OF_VARIANT`). `src/renderer/operator/transport.ts:95` `screenToneColor` turns the tone into a theme colour.
- `src/renderer/operator/SongsMode.tsx:733`, `SermonCenter.tsx:101`, `PreServiceMode.tsx:273` — every page chip calls `screenStatus`; the Pre-service comment records the hard-coded green this replaced (#87).
- `src/renderer/operator/Header.tsx:52` — the global chip's own resolver.
- `src/renderer/operator/transport.ts:11-13` — `go` documented as "the only colour that ever means put this on screen".
- `src/renderer/operator/PreServiceMode.test.tsx:506` — "paints LIVE ON SCREEN with %s live" pins the chip to `T.live` across two families and asserts `#3fb950` never renders; `src/shared/presentation/screenOwner.test.ts`, `SermonCenter.test.tsx:169` and `SongsMode.test.tsx:1375` pin the `LIVE FROM <PAGE>` words and the faint tone; the first two also pin `LIVE FROM <TRACK>`.
- `src/renderer/operator/railTint.ts:135` `liveRing`, `listRows.ts` `listRowStyle` (live outranks the selection), `:61` `railRowStyle` (live ring is red, outranks a range).
- `src/renderer/operator/StateBadge.tsx` — `LiveBadge`, `CuedBadge`, `QueuedBadge`, `RowStateMark` (LIVE over QUEUED over CUED). `CuedBadge` is the only place `CUED` is drawn in the operator window: the three rails (`SectionRail.tsx`, `ChapterRail.tsx`, `ParagraphRail.tsx`), the Songs rail (`SongSearchRail.tsx`), the schedules and the media library through `RowStateMark`, and the Pre-service rail and preview header (`PreServiceMode.tsx`, with the ring order in its `rowStyle`; `PreServiceMode.test.tsx` "a picked card wears a quieter ring than the cued one").
- `data-hero-card` on every page (`SongsMode.tsx`, `SermonCenter.tsx`, `PreServiceMode.tsx`), styled by `heroCardStyle` (`heroCard.ts`): red ring and LIVE badge only while the hero is on screen.
- Tests: `railTint.test.ts` and `StateBadge.test.tsx` "live and queued signals"; the "live and queued signals" describes in `SchedulePanel.test.tsx`, `SlidesTrack.test.tsx`, `MessageSearchRail.test.tsx`, `SongSearchRail.test.tsx`; `theme.test.ts` "the Slides track colour is not a second green".
- `src/renderer/operator/PageHeaderRow.tsx` — the one header row (`data-page-header`, ending in `data-status-chip`), drawn by `SongsMode.tsx`, `SermonCenter.tsx` (all three tracks, `headerTitle` / `headerMeta`) and `PreServiceMode.tsx`. Pinned by `PageHeaderRow.test.tsx`, "the status chip sits top right" in `SongsMode.test.tsx` and `SermonCenter.test.tsx`, and "centre pane layout matches Songs and Sermon" in `PreServiceMode.test.tsx`.

**Why:** the operator's most important signal must not change colour with the page they are on.

## 2. Transport bars are stable ground.

Take down and Go live have fixed slots at a fixed width (`150px`) in every state; Take down
is always rendered (ghosted when there is nothing to take down) and the primary slot only
ever means "put this on screen". Anything variable-width sits to the *left* of the flex
spacer, so state changes recolour and relabel, never reflow. The primary is labelled Go
live in every state, including while a song or reading is queued; what it will put up rides
in the tooltip (`Go live with <title>`), never the label. The step buttons left of the
spacer read `‹ Previous` and `Next ›` on every page; the unit lives in their tooltip. On
Songs a step with nowhere to go (Next › on the last section) keeps its slot and fades
(`transportGhostBtn(T, false)`), so it never looks ready and does nothing.

Pre-service draws the same row: ‹ Previous and Next ›, the loop verb (Start loop / Stop loop) and the
dwell control left of the spacer, then Take down and the primary slot, which carries Show
this card. Stop loop puts nothing on screen, so it stays out of the green slot; its
`neutral` look (accent, never green or red) is there for whichever slot it sits in. Which
pre-service verb owns the slot is decided in one function, `preVerbs` (`preTransport.ts`).

**Enforced by**
- `src/renderer/operator/transport.ts:5-9` — `TRANSPORT_VERB_W = '150px'`, applied unconditionally at `:23` by `primaryBtnStyle`; `:10-18` the `go | down | ghost` looks; `:45-62` Prev/Next content-sized because they sit left of the spacer; `:90-97` the divider between adjacent opposite verbs.
- `src/renderer/operator/SongsMode.tsx:1020-1047` — the bar: spacer, Take down, divider, primary; `:1041` the queued song's title in `title=`, the label always Go live.
- `src/renderer/operator/SermonCenter.tsx:256-290` — same slots; the version picker stays left of the verbs; `:39` `queuedTitle` arms Go live and names the queued item in the tooltip.
- `src/renderer/operator/SermonCenter.test.tsx:69-110` and `SongsMode.test.tsx:1245-1291` — "the transport is stable ground (#85)": Take down always present, primary never relabels to the opposite verb, right-anchored ordering under a wide picker.
- `src/renderer/operator/preTransport.ts:85` — `preVerbs`, the one place the pre-service green slot is chosen; `PreServiceMode.tsx:534` the row that renders it.

**Why:** the transport is the one row an operator must be able to hit without looking.

## 3. Click cues, double-click takes, Enter commits.

The screen has exactly four verbs, all decided in main against authoritative state:

| Verb | Starts projecting | Stops projecting | Gesture |
|---|---|---|---|
| `applyCue` | no | no | single click / selection; a scripture cursor MOVE (not activation) also cues so the leader display can follow while output is down (#188) |
| `showLive` | no | no (follows within the same kind) | cursor navigation, arrows |
| `takeLive` | yes | **never** (idempotent) | double-click, Shift+Enter, "put this up" |
| `goLive` | yes | yes (same key → black) | the Go live button and Enter |

Only `goLive` toggles, and since #85 the Go live button and Enter ghost when the cued item
is already live, so in the operator UI only Take down, the Header chip and Escape take the
screen down; `goLive`'s toggle branch remains in the kernel. A card gesture routes through
`takeLive` and can never black the projector. Deletes use a
fifth, non-gesture verb, `invalidate`: deleted content that is live goes black, a black or
logo screen keeps its mode. Enter is the button's twin and ghosts where the button ghosts.
On Pre-service, Enter runs the primary slot's verb (Show this card); neither pre-service
verb blacks the screen, so Enter never does there.

**QUEUED.** When content of one kind holds the screen and the operator clicks a different
item of that kind, the click lines it up instead of switching: the row says `QUEUED` in the
track colour and Go live, Enter or a double click takes it. Songs (`armedNextId`), the
Scripture schedule (`queuedReadingId`), Message quote rows (`queuedQuote` for the tape on
screen, `isQueuedBehind` for another tape) and Slides (`isQueuedBehind`, `core.ts:50`).
Escape clears a queue before it touches the screen; taking the screen down turns the
queued item into the cue.

**Exception:** scripture's verse rail and Message's paragraph rail are cursor models, not
cue models: while their content is live, a plain tap on a verse or paragraph card (and the
arrows) moves the cursor onto the screen. That is allowed only because the rail says so in its hint
(`railHint('verse', ...)` in `ChapterRail.tsx`; `railHints.ts` is the sentence's single
source), on the rail while the list is short and in the heading's tooltip after that
(rule 6). The Scripture **schedule** and Message **quote rows**
are not part of the exception: a click (or the reading hotkey) while that content is live
only queues it (decision 3, 2026-10-11, `SermonMode.tsx:652` `pickReading`; the quote-row
default of 2026-10-12, `MessageMode.tsx:433` `pickQuote`); double click or Go live takes it.
Pre-service is the same shape as the verse rail: a tap switches cards only while
pre-service is already projecting, never starts it.

The Message hero's **sentence picker** is not a cursor model. A click on a sentence of
the cued paragraph cues only that part (Shift-click builds a range from the last plain
click, double-click takes it live); from the keyboard, Tab reaches the picker, Left and
Right walk the sentences, Space is the click and Shift+Space the Shift-click. While that
quote is on screen a pick is only marked, with a track-colour outline, the way a `QUEUED`
item is lined up: Go live, Enter or a double-click shows it, Escape drops it, so the
congregation never watches a range being built. `Whole paragraph` follows the same rule.
The hint sits under the hero label (`SENTENCE_HINT`, `SermonCenter.tsx`). A part keeps its
paragraph's key, so `sameFlow` reads it as that paragraph; LIVE and QUEUED compare the
words with the live slide (`MessageMode.tsx` `onScreen`), so a **schedule row** filed as a
part only queues while its tape is live, even when its own paragraph is the one on screen.

In the **Songs search field**, Up and Down move the highlight through the results,
including Also in lyrics. Enter cues or queues the highlighted song. Shift+Enter takes it
live at its first section, just like a double-click. While a new search is pending, the
previous results cannot be cued or taken. With the schedule on, Mod+Enter adds the
highlighted song or, when typing ahead, the top match for the new query. If Title
finds no titles, Mod+Enter waits for the first lyric suggestion. A dialog blocks
these shortcuts. On a live row the keyboard highlight adds a track-colour bar
inside the red ring.

Message **search results** answer the keyboard the way the Scripture results do: while a
query is up, the arrows move a highlight (never the cursor), Enter is a click on the
highlighted row and Shift+Enter its double-click (`MessageSearchRail.tsx` `onQKeyDown`).
Enter on the quote that is already cued or queued takes it, so Enter, Enter goes from a
typed query to the screen; it is a take, so it can never black the projector. The
highlight rests on the first quote, moves with the pointer only when the pointer moves,
and Enter and the arrows wait while the rows still answer the previous query.

**Enforced by**
- `src/shared/presentation/core.ts:46-51` `applyCue`; `:52-58` `goLive` (toggle branch); `:59-75` `takeLive` (identity return so `stateStore.take` skips the broadcast); `:76-98` `showLive` (`sameKind` guard); `:108-129` `invalidate`; `:99-107` `setOutput` refuses `'live'` with no key.
- `docs/superpowers/specs/2026-08-14-double-click-go-live-design.md` — the eight double-click surfaces, `onActivate` mirrors `onSelect`, no debounce, `userSelect: 'none'`.
- `src/renderer/operator/SermonMode.tsx:631-637`, `:696-701` — Shift+Enter and search-hit activation use `take`, not `goLive`, "blanking is never what was asked for".
- `src/renderer/operator/keyDispatch.ts:71-76` — `go.live` → `handler.onGoLive()` behind the modal guard.
- `src/renderer/operator/ChapterRail.tsx` — the cursor-model hint (`HINT`) and the rail's contract; `SermonMode.tsx:492-516` the show effect (cue-on-move + show) + `:523` `cuedIsLive` via `sameKind`.
- `src/renderer/operator/PreServiceMode.tsx` — `PRE_RAIL_HINT` and the BUG-018 promise.
- `src/shared/presentation/core.test.ts` — `takeLive` idempotent on the live key; `isQueuedBehind`; `SongsMode.test.tsx:1273` — Enter is a no-op, not a take-down, when the cue is already live.
- `SermonMode.test.tsx` "a schedule click while scripture is live queues it (decision 3)" and "a quote row in the tape on screen only queues (2026-10-12 default)".
- `SermonMode.test.tsx` "showing part of a quote" (a sentence click cues the part under the paragraph key; a filed part of the paragraph on screen queues), "picking a part while the quote is on screen" and "quote search from the keyboard"; `MessageSearchRail.test.tsx` "results from the keyboard".
- `src/renderer/operator/railHints.ts` — `railHint()`, the one rail hint sentence; used by `SectionRail.tsx`, `ChapterRail.tsx`, `ParagraphRail.tsx`, `SlidesTrack.tsx`, `PreServiceMode.tsx` and the three schedules; `railHints.test.ts`.
- `src/renderer/operator/PreServiceMode.tsx:194` — `onGoLive` runs `verbs.primary` behind its `enabled` flag; `PreServiceMode.test.tsx:536` — "Enter does exactly what clicking the primary slot does" across five screen states.

**Why:** an impatient extra click on the card already showing must never black the projector (#58).

## 4. In-service actions never confirm — they undo.

Deleting from any in-service schedule is immediate and optimistic, with a self-clearing
toast, `Deleted <thing>` plus Undo (5 s), whose undo restores the list *exactly*, position included. Schedules share
one implementation, `useDeferredRemove`, and one `removeMany` covers single delete,
shift-range and Clear all. Clear all is a `DangerGhostButton` in the list header of every
schedule (Scripture, Message); libraries and the pre-service loop have none. Dialogs and
two-step confirms belong to Settings and to libraries.

**The line between the two: what was written confirms, what only points undoes.** A
Scripture reading or a Message quote is a pointer: delete it by mistake and it is back in
seconds, so it goes at once with Undo. A song, a media item and a pre-service card are
things the operator wrote or imported, and re-adding a reference does not bring them back,
so they confirm first. (Decided 2026-11-12, after a prayer list was deleted by a Backspace
meant for a typo.)

**The song schedule is a schedule.** When it is turned on (Settings → Songs), a scheduled
song is a pointer at a library song, so it deletes at once with Undo, has Clear all, and
answers the Delete key, like the Scripture and Message schedules. One narrowing: the Delete
key takes only a Shift-click range, because a plain click on a scheduled song is how the
operator cues it all service long, and a stray Backspace after one must do nothing; and
a range lives only while the schedule list is on screen. Deleting the queued song drops
the queue with it. An add is undoable too (`Added <title>` with Undo). The Library tab's
rows still confirm (`SongsMode.tsx` `removeScheduled`, `scheduleUndo`;
`SongSchedule.test.tsx` "delete with undo (rule 4)").

**Carve-out: libraries confirm.** The song library and the media library confirm instead
of undoing. A schedule is this Sunday's plan; a library is every Sunday's store, so
deleting from it is library management that happens to live on an in-service page, and
deleting media also removes its files from disk. Both use one two-step confirm,
`useLibraryDelete`: right-click "Delete from library", then "Really delete?" in place in
the same menu; the item on screen is refused with the reason. Neither answers the Delete
key or multi-select: no single keystroke and no range may empty a library.

**Pre-service cards confirm, then undo.** A card takes the same two-step: right-click
"Delete card" (or "Delete 3 cards" inside a range), then "Really delete?"; the editor's
Delete card button re-labels in place the same way. Backspace and Delete do nothing on the
page, because a click selects a card and a bare key that deleted the selection could not be
told from erasing a letter. Once confirmed the card goes at once and the usual
`Deleted <card>` Undo follows, restoring each card at its original index (`useTimedUndo`
plus `preservice.restoreCard`), not through `useDeferredRemove`'s deferred commit: the
rotation lives in main, and a card left pending there for five seconds could rotate onto
the audience screen after the operator deleted it.

**Quitting Helm while the audience sees something asks first.** Quitting blacks every
screen and nothing can bring the moment back, so it is the one in-service action with no
undo to offer. Closing the operator window (X, Alt+F4, Cmd+Q) while an output is attached
and something is up shows a system dialog, `Keep Helm open` by default, `Quit anyway` beside
it (`liveSession.ts` `closeNeedsConfirm`, the `close` handler in `main/index.ts`). With the
screens black, or none attached, Helm quits at once. A Restore from Settings → Backups has
already taken its two clicks and does not ask again.

**Closing an editor is the same rule.** Cancel, Escape or a click beside the pre-service
card editor closes it at once; if anything had been typed, the rail shows `Closed without
saving` with Undo for the same five seconds, and Undo brings the draft back exactly as it
was. The page hides the editor instead of unmounting it, so there is no draft to copy.

**Enforced by**
- `src/renderer/operator/PreServiceMode.tsx` `cancelEditor` / `reopenDraft` (the hidden editor and its `useTimedUndo`), `PreCardEditor.tsx` `hidden`, `onCancel`, `onDirtyChange`; `PreServiceMode.test.tsx` "a closed draft can be undone (rule 4)".
- `src/renderer/operator/useDeferredRemove.ts:39-58` — the rule-bearer: deferred commit, position-restoring undo; `:12-27` the `pendingNow()` contract; `:115-125` `filterPending`.
- `src/renderer/operator/useTimedUndo.ts:13-18` (the 5000 ms primitive) and `PreServiceMode.tsx:79`, `:85-104` `removeCards`/`undoRemove`, with `src/main/preserviceEngine.ts:176` `restoreCard`: the pre-service commit-now exception.
- `src/renderer/operator/UndoToast.tsx:14` — track-agnostic `Deleted <label>` toast, accent follows the host track (#92); `UndoToast.test.tsx`.
- `src/renderer/operator/DangerGhostButton.tsx:9-24` — Clear all: real button footprint, "No confirmation dialog, on purpose"; adopters `SchedulePanel.tsx:214` (Scripture) and `MessageSearchRail.tsx:287` (Message).
- Adopters: `SermonMode.tsx:149` (scripture) and `MessageMode.tsx:115` (quotes); main half of pre-service in `src/main/preCardsRepo.ts:32`.
- Settings side: `src/renderer/operator/SettingsModal.tsx:59`, `:83-87`, `:170-193`, `:404-407` — the 4 s two-click Bible uninstall; `ModalShell.tsx:27-35` the one modal shell.
- Library carve-out: `src/renderer/operator/useLibraryDelete.ts:42` (labels `:13-15`, arm guard, lapse, live refusal); adopters `SongsMode.tsx:468` `onSongContextMenu` and `SlidesTrack.tsx:208` `deleteItem`; `ContextMenu.tsx:19-23` `keepOpen`; `useLibraryDelete.test.tsx`, `SongsMode.test.tsx:1039` and `SlidesTrack.test.tsx:329` ("Delete from library confirms rather than undoing").
- `src/renderer/operator/SongKeysWindow.tsx` `applySweep` / `onUndo`: `Move keys out of titles` looks first (the `TitleKeyReview.tsx` list, flagged rows unchecked, never a dialog), writes one `setMusicKeys` batch, then `Moved 412 keys` with Undo for five seconds, which `songs:restoreMusicKeys` turns back into every old title, key, source and skip time in one transaction; `songsRepo.test.ts` "title sweep", `SongKeysWindow.test.tsx` "Move keys out of titles".
- `src/renderer/operator/SongKeysWindow.tsx` `applySheet`: `+ Import keys from a spreadsheet` looks first too (`KeySheetReview.tsx`: only Ready starts checked, and a key a person set changes only when its row is checked), writes one `setMusicKeys` batch with source `csv`, then `Set 128 keys` with Undo, restoring each song's key, source and skip time (`keyImportBatch` in `src/shared/songs/keySheet.ts`); `keySheet.test.ts`, `SongKeysWindow.test.tsx` "the spreadsheet round-trip".
- `src/renderer/operator/PreServiceMode.tsx` `cardDelete` (the page's `useLibraryDelete`, with `label` and `blockedLabel`), no `onDelete` in its key handler; `PreCardEditor.tsx` `confirm` on the Delete card button. `PreServiceMode.test.tsx` — "deleting a card takes a confirming click, then offers Undo (#86, #90)".

**Why:** mid-service, a blocking dialog is worse than a recoverable mistake, and an undo that re-appends silently reorders the schedule.

## 5. Dynamic text never resizes its container.

Titles, references and labels appear only where the footprint is fixed and the text
truncates: `flexShrink: 0` on the badge, `minWidth: 0` + nowrap + ellipsis on the sibling.
Buttons say what the click *does*, not what state is, so their width is constant. Modals
with variable steps get a fixed frame.

**Enforced by**
- `src/renderer/operator/transport.ts:9`, `:23` — fixed verb width, ghosts still occupy the slot.
- `src/renderer/operator/StateBadge.tsx`, `railTint.ts:142` `queuedBadgeStyle` — QUEUED badge `flexShrink: 0`, nowrap; on the Songs rail (`SongSearchRail.tsx:136-137`) it dims on the row whose click clears it rather than swapping copy; title/author truncate.
- `src/renderer/operator/SermonCenter.tsx:233-237`, `SlidesTrack.tsx:598-601`, `SongsMode.tsx:918`, `UndoToast.tsx:28-30` — the `minWidth: 0` + ellipsis pair.
- `src/renderer/operator/SlidesTrack.tsx` `rowTitleStyle`, `rowMetaLineStyle` — a media library row: the name clamps to two lines (it is fixed per item, so it never re-wraps), and the state badge sits at the end of the one-line count beneath it, which is what clips. A badge beside the name would re-wrap it on every cue. Pinned by "a library row keeps its name readable at the default width" in `SlidesTrack.test.tsx`.
- `src/renderer/operator/Header.tsx:47-51` — the live chip is a state word plus a detail clamped to 30 chars; `:123` `outDetailStyle` makes that detail the one header item that truncates. Every other header item is nowrap and holds its width, and the service title gives only after the chip is down to its fixed parts, so the header stays on one line down to the minimum window.
- `src/renderer/operator/transport.ts:51` `transportGhostBtn` — ‹ Previous / Next › are nowrap and unshrinkable, so the bar never grows a second line.
- `src/renderer/operator/railTint.ts:115-130` — two-line clamp for rail bodies.
- `src/renderer/operator/PreServiceMode.tsx:236-239` — labels say what the click does (#92), which is what makes the row width constant.
- `src/renderer/operator/ModalShell.tsx:16-17` — fixed `height` so a wizard does not resize under the operator; `SettingsModal.tsx:423` takes one (560px) so switching sections never moves the section list or Done. `PreCardEditor.tsx` takes one too (680px), so switching card type never moves the tabs, the preview or the save button; each of its two columns scrolls its own list.
- `src/renderer/operator/SlidesTrack.tsx:448-450`, `Header.tsx:245` — tabular numerals so counters do not jitter.

**Why:** a control whose position depends on the song library cannot be hit by muscle memory.

## 6. Every list gets the same powers.

A schedule-shaped list is built from one kit: `useListSelection` for single/multi
selection, `ModeKeyHandler.onDelete` for the Delete key, and `deleteMenuItems` for the
right-click menu (`Delete N <noun>` inside a multi-selection, otherwise select-then-`Delete`).
Shift-click ranges from an anchor that stays put — a second shift-click re-ranges, it never
grows — and the scripture rail's `railSelect` makes the same anchor-vs-selection split for
verses, including the idempotence a shift-double-click depends on. The same kit answers the
keyboard: Escape clears the selection before it can touch the screen, and digits 1 to 9
click row N (rule 9). `deleteMenuItems`
takes an optional `canDelete` filter for rows that may never go (the pre-service logo
card); the label counts only what will actually be deleted.

Every rail has its add control in one place: a full-width chip that is the first control
under the rail's input (Songs, Scripture, Message) or under its header (Slides,
Pre-service), never in a list header and never at the foot of the list. It names what it
will file (`+ Add John 3:16`, `+ Add ¶3`, `+ Add a card`), or says Import when the source
is a file (Slides). The chip is one look, `railAddStyle` in `controls.ts`: one line in the
track colour, its label centred and short; what does not fit in a few words goes in the
tooltip, and a label that outgrows the rail clips at its end. Importing from outside sits
beneath it as a secondary button (Message's `+ Import`): the chip's footprint with an
outline in place of the tint (`railSecondaryStyle`), never a text link. Songs keeps
import off the rail: bringing a library over from another program is a migration, not an
every-Sunday control, so it lives in Settings → Songs, and an empty song library offers it
from the list's own invitation instead (rule 7, #5).
Right-click Edit is offered wherever a row has an editor (Songs, Pre-service), for a single
row only; a song row adds Set key beside it, single-row too. Pre-service adds two more single-row entries: Move up / Move down, which reorder
the loop without touching what is cued or on screen (dragging a card does the same over any
distance, with a track-colour line showing where it will land; a drag never fires a click,
so it cannot cue or switch a card), and Add an item on a list card, which
opens a one-line field on the rail (Enter adds and keeps the field open, Escape closes it
and is consumed there).

The song schedule (opt-in) is built from the same kit: `useListSelection`,
`deleteMenuItems` with the noun `songs`, and Move up / Move down and drag to reorder as on
Pre-service (no drag while a song is live). Digits stay Verse N on Songs, so its rows show
a plain place number rather than a digit key, and the schedule steps with N and P instead (`song.scheduleNext`, `song.schedulePrev`). Its add
control is the one departure from the full-width chip: a fixed `+` slot beside every
library row, because the chip on this rail already means "write a new song" and the thing
being filed is the row itself.

Every list is drawn with the same row. A search result (Songs, Scripture, Message), a
schedule row (all three schedules) and a library row (Songs, Slides) are one row,
`listRowStyle`: flat at rest, with no card and no icon tile, the title over one quiet line.
What a row wears is the same on every page: the red ring when it is live (rule 1), a
1.5px track-colour ring when it is in the delete-selection or under the results' keyboard
highlight, a thin track-colour ring over a raised ground when it is cued, and the same
thin ring alone when it is queued. The state word (`LIVE`, `QUEUED`, `CUED`) sits at the
end of the title line. The row has two heights: two lines, and one dense line for the
song schedule, whose rows need no second line. A result adds the words that matched under
its title, clamped (two lines for a verse or a lyric, three for a quote) with the matched
words in bold. Bold is what was found, no more: in a verse row a typed word bolds itself
and its other endings, not every longer word that starts with it, and a long verse shows
from its matched words on. Headings inside a list (`REFERENCE`, `PASSAGES`, `IN ACTS`,
`CLOSE MATCHES`, `QUOTES`, `ALSO IN LYRICS`) are one style too. A list that holds more
than it shows says so in one faint line at its end (`And 11 more. Another word will
narrow it.`), never by silently stopping.

Every list explains itself the same way too. A rail or schedule has one hint, the rail
hint sentence, drawn by `RailHint` under its heading. It shows while the list has three
rows or fewer (`HINT_MAX_ROWS`), when the operator is likely new to it and there is room;
past that the rows get the room and the same sentence is the heading's tooltip, where it
always is. An empty list shows its invitation instead (rule 7). No page carries a second,
longer explanation: Pre-service's paragraph under the preview is gone. The Message hero's
sentence picker and the card editor's verse list are tools, not lists, and keep their line.

The powers survive a page switch: all three pages stay mounted (`App.tsx` keep-alive) and
register their keyboard delegate only while `active`, so a selection or a pending undo is
still there on return. Every side rail resizes through `usePanelWidth` + `PanelDivider`.

**Enforced by**
- `src/renderer/operator/listRows.ts` (`listRowStyle`, `listTitleStyle`, `listMetaStyle`, `listBodyStyle`, `listHeadingStyle`, `listScrollStyle`) and `ListRow.tsx` (`ScheduleRow`, `RowHits`): the one row. Taken by `SchedulePanel.tsx`, `ScriptureSearchResults.tsx` (and so the card editor's verse finder), `MessageSearchRail.tsx`, `SongSearchRail.tsx` and `SlidesTrack.tsx`. Pinned by `listRows.test.tsx` "every search result and schedule row is the same row".
- `src/renderer/operator/RailHint.tsx` and `railHints.ts` `HINT_MAX_ROWS` / `railHintShows`: the one hint line; each rail and schedule passes its sentence and row count and puts the same sentence in its heading's `title`. `RailHint.test.tsx`, `railHints.test.ts`, and "gives a long … the room" in `ChapterRail.test.tsx`, `SchedulePanel.test.tsx`, `MessageSearchRail.test.tsx`, `PreServiceMode.test.tsx` and `SongSchedule.test.tsx`.
- `src/renderer/operator/useListSelection.ts:4-17` — the `ListSelection` API; `:19-26` the kit stated; `:41-55` `selectTo` pivot; `:68-104` `DeleteMenuOptions` and `deleteMenuItems`.
- `src/shared/scripture/selection.ts:16-22`, `:24-45`, `:68-89` — `RailSelection.anchor`, the anchor precedence ladder, the carried/typed anchor rules (#22, #58).
- `src/renderer/operator/App.tsx:42-47` — `onDelete` contract; `keyDispatch.ts:77-83` — `item.delete` guarded behind Settings/modals; `src/shared/hotkeys/actions.ts:48`.
- Adopters: `SermonMode.tsx:145`/`:984` (`'verses'`), `MessageMode.tsx:114`/`:535` (`'quotes'`). `PreServiceMode.tsx` keeps `useListSelection` for its ranges but neither the Delete key nor `deleteMenuItems`: its cards confirm (rule 4).
- Deliberate non-adopters: the song library (`SongsMode.tsx`'s library rows) and `SlidesTrack.tsx`, the two libraries (rule 4 carve-out). The song schedule, on the same page, adopts the kit.
- Add chips: `controls.ts` `railAddStyle` and `railSecondaryStyle` (`controls.test.ts`), taken by `SongSearchRail.tsx` `addChipStyle`, `SchedulePanel.tsx` `schedAddStyle`, `MessageSearchRail.tsx` `addChipStyle` and `importRowStyle`, `SlidesTrack.tsx` `importChipStyle`, `PreServiceMode.tsx` `addChipStyle`. Pinned by "+ Add a card is the shared add chip" in `PreServiceMode.test.tsx` and "+ Import is an outlined button the size of the add chip" in `MessageSearchRail.test.tsx`.
- `src/renderer/operator/App.tsx:168-179` — Pre-service joins the keep-alive wrapper; `PreServiceMode.tsx:89` `railPanel` and `:91-96` the menu-close guard while hidden. Pinned by "kept alive across page switches" and "the card rail resizes like every other side rail" in `PreServiceMode.test.tsx`.
- `src/renderer/operator/PreServiceMode.tsx` (`move`, `addItem` in the row's context menu; `commitQuickAdd`), `src/main/preserviceEngine.ts` `moveCard`, `src/main/preCardsRepo.ts` `move`; `finishDrag` and the `draggable` row for drag and drop; "reordering the loop", "dragging a card to reorder" and "adding an item from the rail" in `PreServiceMode.test.tsx`.
- `src/shared/scripture/selection.test.ts:148` — "the same semantics `useListSelection.selectTo` gives the schedule."
- `docs/superpowers/specs/2026-07-06-interaction-primitives-design.md`, `2026-08-15-scripture-schedule-multiselect-design.md`.

**Why:** a gesture that works in one rail and not another is worse than none — the operator learns to trust it.

## 7. Empty is an invitation.

Every list and panel has a first-run line that names what would live there *and* the
control that fills it (in `<b>`), never a bare "Nothing yet". Go live ghosts and stops
responding when there is nothing to take; Take down ghosts when nothing is on screen; both
tooltips say why.

**Enforced by**
- `src/renderer/operator/ListEmpty.tsx:4-18` — the shared empty state and its prop contract (#88).
- Every status chip says `NOTHING ON SCREEN` when black (`screenStatus`), as do the Header and leader view.
- First-run lines: `SongSearchRail.tsx:367-378` (the empty song library's line carries the `+ Import a song library` button itself, the rail's only import control; `SongSearchRail.test.tsx` "puts the import button inside the empty-library invitation"), `SchedulePanel.tsx:222-224`, `SlidesTrack.tsx:520-522`, `MessageSearchRail.tsx:298-306`, `PreServiceMode.tsx:335-337` (names `+ Add a card` in bold; `PreServiceMode.test.tsx:382`), `ScriptureSearchResults.tsx:133-134`.
- `src/renderer/operator/SermonCenter.tsx:30-34` — `canGoLive` contract; `:172-174`, `:267-274` ghost + "Nothing to take" tooltip; `:259` "Nothing on screen".
- `src/renderer/operator/SongsMode.tsx:882-885`, `:1002`, `:1010`; `preTransport.ts:57-73` (Show this card ghosts with "add a card first" on an empty loop, pinned in `preTransport.test.ts`).
- `src/renderer/operator/transport.ts:36-42` — the ghost look, "the slot holds its ground, disabled".
- `src/renderer/operator/PreCardEditor.tsx` `blocked`: Add to loop ghosts on a card with nothing on it (no verse, no items) and its tooltip says what is missing; the verse finder's empty pane (`PreVersePicker.tsx`) names the entry that fills it. `PreCardEditor.test.tsx` "ghosts Add to loop".
- `src/shared/presentation/core.ts:99-107` — kernel counterpart: `'live'` with no key is refused.

**Why:** a green, armed button over an empty hero promises something that cannot happen.

## 8. Colors come from the theme, nowhere else.

Operator chrome takes every colour from `src/shared/theme.ts` via `ThemeCtx`; tints are
derived by suffixing a hex token with alpha (`railTint`, `tintChip`), never spelled as raw
`rgba()`. A new semantic gets a token or it does not ship. Z-index (`zLayers.ts`) and
the typefaces (`fonts.ts`) follow the same one-ladder rule; sizes and corners have their
own ladder (rule 12).

Hover, press and keyboard focus are the one part of operator chrome that lives in a
stylesheet, because an inline style cannot express them. `global.css` says where they go;
their colours are still theme tokens, handed over as custom properties on the app root: a
wash of `T.text` over whatever the control already wears, and a ring in `T.accent` (or the
track colour, on the Scripture and Message entries). A control that does nothing in its
current state does not answer the pointer: `disabled` and `aria-disabled` opt out, and a
button kept enabled only for its tooltip carries `data-inert`.

**Carve-out:** the audience and mirror canvases (`SlideCanvas`,
`VideoCanvas`, `OutputRoot`/`OutputApp`/`MirrorView`) render on the projector, which does
not follow the operator's theme pick. Their palettes and `#000` backgrounds are not themed
chrome. `LeaderView` renders operator-dark by design (`theme.ts:42`) and uses `DARK`.

**Enforced by**
- `src/shared/theme.ts:1-13` — the 19 tokens + derived `floatShadow`/`modalShadow`/`scrim`; `:18-31` ten palettes; `:44-52` `themeFor`.
- `src/renderer/operator/ThemeCtx.ts`, `useAppearance.ts` — distribution and persistence.
- `src/renderer/operator/railTint.ts:5-16`, `:25-40` — `railTint` / `tintChip`, hex-token-plus-alpha only (#91, #140).
- `src/renderer/operator/ModalShell.tsx:27-35` — `T.scrim` / `T.modalShadow` replaced six hand-rolled rgba pairs.
- `src/renderer/operator/zLayers.ts`, `src/renderer/shared/fonts.ts`.
- `src/renderer/operator/controls.ts` — the one segmented control (`segWrapStyle`, `segBtnStyle`, in two sizes) and the one modal footer (`modalFooterStyle`; `modalCancelStyle`, `modalPrimaryStyle`, whose disabled look is the transport's ghost; `modalDoneStyle`, the lone `Done` of a dialog with nothing to commit: Settings, Song keys, an import's last step, a notice. No dialog closes with `Close` or a header `✕`; `SongKeysWindow.test.tsx` "closes with Done at the foot"). Settings, the popovers and every modal take these; the page-level switches (Header tabs, `TrackTabs`, the Songs rail's Schedule / Library) keep their own, a size up.
- `src/renderer/operator/global.css:44` — the interaction layer: hover and press wash, `button:focus-visible`, the field ring (`[data-field]` for a bare input inside a framed wrapper). `src/renderer/operator/interactionVars.ts:21` `interactionVars` (set on the root at `App.tsx:162`) and `:31` `focusRing`; `interactionVars.test.ts` holds every palette's `text` to a 6-digit hex so the wash cannot silently vanish.
- `src/shared/theme.test.ts` — contrast floor on the palettes.
- `src/renderer/operator/PreServiceMode.test.tsx:449` — the one literal-hex guard.

**Why:** a colour written once in a component is a colour that ignores four of the five theme families.

## 9. Every page answers the same keys.

Escape backs out one layer per press, in one order on every page: close the popover or
modal, cancel the edit in progress, clear the selection (or the queued song), leave the
text field, and only then take the screen down, and only while something is live. A
popover that keeps its own open state closes itself before the page ladder runs. `/`
focuses the page's search and Mod+Backspace clears it; Slides and Pre-service have no
search, so the key does nothing there and Settings → Shortcuts says so. Digits 1 to 9 act
as a click on row N of the page's schedule, and the first nine rows wear their digit;
Songs reads digits as Verse N and Slides as slide N of the cued deck, whose rail is already
numbered. Shift+Enter is an entry-field gesture (the Scripture entry's "take this reference
live") and has no page-level binding.

A verse is looked up through one entry wherever it is looked up. The Scripture track and
the pre-service card editor render the same field (`ScriptureEntry`), run the same state
machine (`refBuilder`: book ghost, space or Tab commits, digits clamp to the book) and the
same search (`useVerseSearch`). Only the commit differs: the track files a reading or
takes the screen, the editor fills a card. Mod and Alt chords pass through the entry
untouched, so paste and the registry's shortcuts work in both.

The entry reads what hands type, not one spelling of it. A colon, a dot, a comma, a
semicolon or a space ends the chapter (`john 3.16`, the number pad has no colon); a digit
straight after the book starts it (`john3:16`); a numbered book completes from its number
and a few letters (`1 thes`). On the Scripture track a number alone is a place in the
chapter on the rail (`16`, `16-18`, `4:2`), and the ghost says where it leads
(`→ John 3:16`) before Enter can act on it. The search then has one order everywhere:
what was typed read forgivingly as a reference (`phillipians 4 13`, `first john 4 8`)
first, under `REFERENCE`; then stories named by the words; then verses, the ones in a
book typed first (`acts repent`) under `IN ACTS`, and near misses last under `CLOSE
MATCHES`. A verse that says the typed words outright goes above a story that was only
matched by a line quoted from it. Among verses that match equally, the well-known one
leads (`famous.ts`).

**Enforced by**
- `src/renderer/operator/escapeLadder.ts:21-36`: `EscapeLadder` and `runEscapeLadder`, the rung order; `:40` `blurFocusedField`, `:49` `takeDownWhenLive`, `:59` `clearSelectionRung`; `escapeLadder.test.ts`.
- Adopters: `SongsMode.tsx:745` (`onEscape`), `SermonMode.tsx:1040` (`onEscape`; `:1049` routes `clearSelection` and `:1078` routes `onAction` to `MessageKeyHandler` / `SlidesKeyHandler`), `MessageMode.tsx:409-421`, `SlidesTrack.tsx:385`, `PreServiceMode.tsx:152` (`onEscape`), `:177` (`onAction`).
- `src/renderer/operator/useEscapeToClose.ts:11`: capture-phase close for `VersionPicker.tsx:29` and `OutputViewPopover.tsx:31`, and for the song import wizard stacked over Settings (`SettingsModal.tsx:132`: Escape closes the wizard and leaves Settings open, and is swallowed while a commit runs, the same guard `SongsMode.tsx:750` gives the page's own copy; `SettingsModal.test.tsx` "SettingsModal: Songs"); `ContextMenu.tsx:165` keeps the same contract for its own keys. `KeyPicker.tsx` (the song key picker) takes every plain key in the capture phase while open, steps Escape back through its own layers (Capo… line, typed highlight, close), and counts as a modal in `SongsMode`'s `isModalOpen`, so Enter there saves a key and never reaches Go live; `KeyPicker.test.tsx`, `SongsMode.test.tsx` "song keys".
- `src/renderer/operator/SongKeysWindow.tsx`: the Song keys window owns `/`, Mod+Backspace and ↑/↓ (the picker leaves them to it through `hostKeys`), turns Enter and Escape in its search field into leaving the field, and counts as a modal in `SongsMode` (whose `onArrow` is a no-op while it is open), so Escape steps Capo… → typed highlight → search field → close (the `Move keys out of titles` and spreadsheet reviews are one more layer, back to the list, after a Not found search field) and never reaches Take down, and neither Enter nor an arrow can reach the screen; `SongKeysWindow.test.tsx`.
- `src/shared/hotkeys/actions.ts:60-68`: the global `item.jump` digit block, shadowed on Songs by `song.verse` (`:73`); `:24` `note`, rendered by `ShortcutsSettings.tsx:152-159`.
- `src/renderer/operator/keyDispatch.ts:34`: Escape first; `:85` registry actions behind the typing and modal guards; `keyDispatch.test.ts:160` pins digits on every scope.
- `src/renderer/operator/RowNumber.tsx:8`: `SchedulePanel.tsx:238`, `MessageSearchRail.tsx:286`, `PreServiceMode.tsx:458`.
- `src/renderer/operator/ScriptureEntry.tsx`, `useVerseSearch.ts`: the shared entry and search; adopters `SchedulePanel.tsx` + `SermonMode.tsx` (`onEntryKeyDown`) and `PreVersePicker.tsx` + `usePreVerse.ts` (`onKeyDown`, which also clears the entry on the first Escape before the page ladder closes the editor). `PreCardEditor.test.tsx` "completes a book name the way the Scripture track does" and "Escape clears the entry first"; `SermonMode.test.tsx` "leaves the paste chord to the browser".
- `src/shared/scripture/refBuilder.ts` (`CHAPTER_MARKS`, `RANGE_MARKS`, `hereRef`, `searchScope`) and `looseRef.ts` (`looseRefs`): what the entry accepts; `refBuilder.test.ts` "a dot, comma or semicolon ends the chapter as a colon does", "hereRef never guesses", `looseRef.test.ts`. `SermonMode.test.tsx` "a bare number is a verse of the chapter on the rail" and "a misspelt reference is offered as the first row, and Shift+Enter takes it".
- `src/shared/search/verseIndex.ts` (`searchVerseIndex`): the one verse ranking, held in memory per translation and warmed after launch (`main/index.ts`); `verseIndex.test.ts`, and `main/bibleSearchRanking.test.ts` pins what real phrases find in the bundled KJV. `useVerseSearch.test.tsx` pins the order of the list.
- Mode tests: "Escape backs out progressively" (`SermonMode.test.tsx:1274`) and the quote schedule list kit (`:2284`), "SongsMode escape chain" (`SongsMode.test.tsx:680`), "the Escape ladder" (`PreServiceMode.test.tsx:570`).

**Why:** an operator moving between pages must not have to remember which page blacks the screen on the first Escape, or which page ignores the number keys.

## 10. The preview is the slide.

The big preview in the centre pane shows what Go live would put up, drawn as the audience
will see it: the cued item's own slide through `SlideCanvas`, so the Screen look, the fit
and the line breaks are the projector's. It is the same slide literal the page sends
(`slideFor` on Songs, `buildScriptureSlide` on Scripture, `slidesOf` on Slides,
`preSlideFor` on Pre-service), never a second rendering in the operator's own type. One
frame holds it on every page: the hero card (`heroCardStyle`), and inside it the largest
16:9 box that fits (`SlideHero`). The slide keeps its own colours in a light theme, as the
output does (rule 8's carve-out).

Message is the one working surface: its hero stays the sentence picker (rule 3), and the
slide sits small in a strip under it, outside the picker's scroll, with one line saying
whether it is on the screen now or what Go live will put there. A pick marked while the
quote is live shows in the strip before it is committed.

When there is no slide to show, the hero says why in words rather than drawing a stand-in:
no Bible installed reads `INSTALL_HINT`; no song leaves the stage empty.

**Enforced by**
- `src/renderer/operator/heroCard.ts` `heroCardStyle`; `SlideHero.tsx` — `SlideHero` (`data-slide-box`, `SLIDE_HERO_WIDTH`), `SlideThumb`.
- `SongsMode.tsx` `heroSlide`, `SermonMode.tsx` `heroSlide`, `MessageMode.tsx` `heroSlide`, `SlidesTrack.tsx` `curSlide`, `PreServiceMode.tsx` `preSlideFor(cardForSlide)`.
- `SongsMode.test.tsx` "SongsMode hero: the real slide"; `SermonCenter.test.tsx` "the verse hero is the real slide in the same box", "a verse hero with no slide says how to install a Bible, in words", "the quote hero keeps its picker and scroll, with the slide small under it".

**Why:** the operator should never have to guess what the congregation is about to see.

## 11. Settings says it in two lines, and has one solid button.

Every Settings section opens the same way: its title, then two quiet lines at most
(`SettingsHead`, with the words in `SETTINGS_HINT`). The two lines say what the section is
for and the one thing the operator must know before touching it. Anything more belongs to
one control, so it goes in that control's tooltip (`SETTINGS_TIP`), where it is read when
it is needed: what `Restore` keeps, how long `Quick` is, what `Mirror` shows. A second
part of a section (Fade between slides, Song schedule) is headed the same way and gets its
own two lines.

A button in Settings is solid or outlined by one rule (`settingsBtnStyle`):

- **Solid amber** is the action the section is there for, the one that brings something
  into Helm: `Install` (Bibles), `Install the tapes` (Message), `+ Import a song library`
  (Songs), `Back up now` (Backups). A section has at most one kind of solid button, and a
  section that is a set of choices (Appearance, Displays, Screen look, Shortcuts) has none:
  there, amber marks what is chosen.
- **Outlined** is everything else: a second way to do the same thing
  (`+ Import a transcript`, `+ Import a picture`), anything that takes away or turns back
  (`Delete`, `Restore`, `Reset`, `Back to Helm's look`), and utilities
  (`Open backups folder`, `Check for updates`).
- **Red is an outline too**, never a fill: a confirm that has been armed (`Really delete?`,
  `Really restore?`) and `Retry` after a failure.

A button that can do nothing ghosts in place, as a modal's commit button does (rule 7).
This is the same split the rest of the window makes: the amber commit beside a quiet
Cancel at the foot of a dialog, the tinted add chip over an outlined `+ Import` on a rail.

**Enforced by**
- `src/renderer/operator/SettingsHead.tsx` and `settingsCopy.ts` (`SETTINGS_HINT`, `SETTINGS_HINT_MAX`, `SETTINGS_TIP`); `settingsCopy.test.ts` holds every hint to the two-line budget. Taken by `SettingsModal.tsx` (Bibles, Message, Songs, Song schedule), `AppearanceSettings.tsx`, `BackupsSettings.tsx`, `DisplaysSettings.tsx`, `FadeSettings.tsx`, `ScreenLookSettings.tsx`, `ShortcutsSettings.tsx`.
- `src/renderer/operator/controls.ts` `settingsBtnStyle` (`solid`, `outline`, `danger`; `sm` for a dense row and the update footer), `settingsTitleStyle`, `settingsHintStyle`; `controls.test.ts` "Settings buttons".
- `SettingsModal.test.tsx` "one solid button per section", `DisplaysSettings.test.tsx` "says so on the page when two screens share one identity" (a caveat that changes what a click does is shown while it applies, not left to a tooltip), `BackupsSettings.test.tsx` "Back up now is the solid button; Restore is outlined".

**Why:** a paragraph over every section is read once and then hides the controls, and a solid button that means "start" in one section and nothing in the next teaches the operator to ignore it.

## 12. Sizes come from the scale, nowhere else.

Type and corners are named, like colours (rule 8). Every `fontSize` and `borderRadius` in
operator chrome is a step of one scale, `src/renderer/operator/scale.ts`, picked by what
the thing is and never by eye. Two controls that are meant to match then do, because
neither wrote its own number.

| `TYPE` | px | What it is |
|---|---|---|
| `micro` | 9 | the letters inside a badge or key cap: `LIVE`, `CUED`, `QUEUED` |
| `caps` | 10 | upper-case, letter-spaced headings over a list or a field |
| `meta` | 11 | the quiet second line of a row, counts, labels set in mono |
| `small` | 12 | hints, notes and secondary words; text that wraps in a rail |
| `body` | 13 | the working size: row titles, controls, fields |
| `lead` | 14 | the verbs: transport buttons and a dialog's foot; also the app root's size |
| `title` | 16 | the title of a part of a surface: a Settings section, the service name |
| `heading` | 18 | the title of a dialog |
| `display` | 24 | what is cued, at the top of the page |

| `RADIUS` | px | What it is |
|---|---|---|
| `bar` | 2 | the ends of a thin bar: a progress track, a drop line, a grip |
| `sm` | 6 | small things inside something else: badges, key caps, thumbnails, an option in a track |
| `md` | 8 | controls: buttons, chips, fields, list rows |
| `lg` | 10 | containers: cards, rail cards, segmented tracks, menus, popovers, the transport verbs |
| `xl` | 14 | the largest surfaces: the hero card and dialogs |
| `round` | 50% | dots and round buttons |

Sizes are whole pixels. A thing nested in another takes the corner step below its
container's, so the two curves stay parallel. Text that wraps inside a rail (an empty
list's invitation, a hint, a pre-service card's words, a paragraph) is `small`, because a
rail is narrow and a bigger size re-wraps it. If nothing on the scale fits, the design is
asking for a new role: add the step to `scale.ts` and to these tables, never a number at
the call site.

**Carve-outs:** text that is fitted to its box is sized by its fit, not by the scale: the
verse and section rails size their words from the rail's width (`railFont`, `railTint.ts`),
and the Message hero's quote from the window's (`SermonCenter.tsx` `quoteTextStyle`).
Everything drawn on the audience screen is outside the scale, as it is outside the theme
(rule 8's carve-out). Heights, widths, padding and gaps are layout, not scale.

**Enforced by**
- `src/renderer/operator/scale.ts` — `TYPE` (and `TYPE_PX` for the one caller that needs a number), `RADIUS`.
- `src/renderer/operator/scale.test.ts` — reads every operator source file and fails on a `fontSize` or `borderRadius` written as a literal, a ternary's arms included; the fitted-text carve-outs are listed there by file and expression, and the test fails if one stops being used.
- `src/renderer/operator/controls.ts` — the shared control looks (segmented control, modal foot, rail chips, Settings buttons) take their sizes from the scale, so everything built from them is on it.
- `src/renderer/operator/global.css` — the two radii a stylesheet has to spell (a bare button's focus ring, the scrollbar thumb) are `RADIUS.sm`'s 6px.

**Why:** nineteen font sizes, ten of them half-pixel steps, and twelve corner radii meant near-identical controls sat slightly off beside each other, and every new surface picked a twentieth.

## The walkthrough

Not a thirteenth rule, but a surface that leans on several. The walkthrough
(`src/renderer/operator/tour/`) is one engine for the first launch, for a what's-new
tour after an update, and for Tips and tricks: `tours.ts` holds the steps as data,
`TourOverlay.tsx` draws any of them. What it promises:

- **It can never touch the screen.** Nothing under the overlay can be clicked, and every
  key stops at the overlay in the capture phase: its own (Right, Enter, Left, Escape) and
  any other, Release screens included, so a key a tip shows can be tried without it
  doing anything. App also treats an open tour as an open dialog. It does not open at launch while
  something is live (`tourAtLaunch`, `tourState.ts`); the next launch asks again.
- **It is shown once.** However a tour ends (Done, Skip, Escape), the profile remembers
  its id under the `tours` setting. The first-run walkthrough also marks every what's-new
  tour shipped at that moment, so a new install is never told what is new.
- **It points at the real thing.** A step names a `data-tour` attribute, and
  `tours.test.ts` fails if nothing in the operator window carries it. The engine takes
  the operator to the page, Sermon track or Settings section the step is about, and puts
  them back on the page they started from at the end.
- **Its buttons hold still** (rule 2): `‹ Previous` ghosts on the first step and `Next ›`
  becomes `Done` on the last, in the same slots at the same width.

- **A key it teaches is the key the operator has.** A step lists keys in `keys`, by
  their id in `HOTKEY_ACTIONS`, and the card draws whatever that action is bound to now
  in the key chip of Settings → Shortcuts (`keyCaps.ts`). A key that belongs to one field
  and cannot be rebound (Shift+Enter in the Scripture entry) is written out. A tip never
  names a rebindable key in its sentences; `tours.test.ts` holds that.
- **Tips and tricks never opens by itself.** It is for an operator who knows the basics,
  so only Settings → Walkthrough (`See tips and tricks`) and Help → Show Tips and Tricks
  start it (`TIPS`, `tours.ts`). The walkthrough's last step says where it is.

To add a what's-new tour for a release, append to `WHATS_NEW` in `tours.ts`; the note at
the top of that file is the how-to.

## Known gaps

Facts as of 2026-10-12, not tasks:

- Rule 8 has no lint enforcement. `eslint.config.mjs:24-28` carries no raw-colour rule; the only automated check is the single `not.toContain('3fb950')` assertion.
- `T.live` doubles as the danger/error colour (`ContextMenu.tsx:200`, `DangerGhostButton.tsx:34`, `SettingsModal.tsx:275-295`, `QuickAdd.tsx:287`, and others), so rule 1's "only red" holds for on-air state but red does not mean *only* on-air.
- There is no `goInk` token alongside `accentInk`; `'#fff'` is hard-coded on the green verb at `transport.ts:37` and `TrackTabs.tsx:37`.
- `src/renderer/output/LeaderView.tsx:209` and `:225` hard-code `#221d10` and `#b4b1aa`, which are `CLASSIC_DARK.selBg` and `CLASSIC_DARK.lineDim`.
- Message's `+ Import` opens Settings (`MessageMode.tsx:585` `onOpenSettings`) rather than the import modal itself; Slides imports in place. Songs imports from Settings → Songs, except on an empty library, where the rail's invitation opens the wizard in place (#5).
- The Message import over Settings has no Escape guard of its own: Escape closes Settings, and the import with it. The song import wizard over Settings does have one (`SettingsModal.tsx:132`).
- The `Header` live chip changes height with state (`Header.tsx:102`, 28 → 32 px), a documented exception (`transport.ts:64-67`).
- The Message quote schedule has no add path (`MessageSearchRail.tsx` empty-state comment), so its digit jumps and row numbers have nothing to act on until one lands.
- Escape's clear-selection rung fires on any non-empty selection, and a plain click selects a row on Scripture, Message and Pre-service, so after a click Escape takes two presses to reach the screen. `clearSelectionRung` is the one place to change if that should apply to ranges only.
