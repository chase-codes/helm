# Helm operator vocabulary

The companion to `docs/ux-grammar.md`. The grammar says how operator controls behave;
this file says what they are called. Use these words, with these meanings, on every page:
Pre-service, Songs, and Sermon with its Scripture, Message and Slides tracks. Anything not
listed here is a page noun: section (Songs), verse and reading (Scripture), paragraph,
sentence and quote (Message), slide (Slides), card (Pre-service).

Decided by Chase on 2026-10-11. Where a word is decided but the code does not use it yet,
the "Status" line under the table says which change delivers it.

## The ten words

| Word | Means | Where it appears | Retired |
|---|---|---|---|
| **Live** | The congregation sees this now. Always red (`T.live`). When another page owns the screen, the page chip says `LIVE FROM SONGS`, `LIVE FROM SERMON` or `LIVE FROM PRE-SERVICE`, in faint (`T.faint`), never red: the Header already carries the red. On the Sermon page the chip belongs to the track, so a sibling track's content reads `LIVE FROM SCRIPTURE`, `LIVE FROM MESSAGE` or `LIVE FROM SLIDES` the same way. | Row badges (`LIVE`), page status chip (`LIVE ON SCREEN`), Header chip | PROJECTING, ON SCREEN as a badge, ANOTHER FLOW LIVE |
| **Cued** | Selected and previewed: what Go live would put up. | Row badges (`CUED`, one grey badge on every rail, schedule and library: `CuedBadge`), hero ring | ARMED, a bare dot, a track-colour `CUED` |
| **Queued** | Something lined up behind what is live, waiting for Go live. | `QUEUED` badge on Songs, Slides, Message and the Scripture schedule | NEXT and NEXT? as badges |
| **Up next** | The item after the cued one, in sequence. | The on-deck strip (`UP NEXT`) | "Cue next", "TAP OR PRESS" |
| **Go live** | Put the cued thing on screen. Green (`T.go`), right-most slot. | Button, Enter (Shortcuts label `Go live`), double-click | "Go live / take down" |
| **Take down** | Black the audience screen. Fixed slot beside Go live. Tooltip on every page: "Black the audience screen". | Button, Header chip (`TAKE DOWN`), last Escape rung | "Clear the audience screen" |
| **Nothing on screen** | Output is black. | Page status chip, Header chip, leader view, the ghosted Take down tooltip | SCREEN BLACK, OFF SCREEN, BLACK |
| **Add** | File one thing the operator typed or picked into this page's list or library. | `+ Add ...` buttons; the save button of a create modal (`Add to library`, `Add to loop`) | "Save to library" on create |
| **Import** | Bring things in from a file or another program. Always with `+`. | `+ Import`, `+ Import a song library` (Settings → Songs, and the empty Songs rail's invitation) | Import without the `+` |
| **Delete** | Take something out of a list. Scripture readings and Message quotes delete at once and show `Deleted <thing>` with Undo for five seconds. Anything written or imported asks for a confirm click first: songs and media (no undo), and pre-service cards (the Undo still follows). | Context menu (`Delete`, `Delete 3 verses`), toast, pre-service card (`Delete card` or `Delete 3 cards`, then `Really delete?`, in the menu and in the editor), song library (`Delete from library`, then `Really delete?`), Shortcuts (`Delete selected`), Clear all tooltip | Remove, Removed; a bare `Delete` on a pre-service card |

The status chip words come from `screenStatus()`; the step labels from SermonCenter,
SongsMode and PreServiceMode; the toast from `UndoToast.tsx`.

Status: the `QUEUED` badge (decision 7), the Scripture schedule's cue-only click
(decision 3) and the Pre-service transport row (decision 4) are delivered by separate
changes. Until they land, Songs still shows `NEXT`, a Scripture schedule click still moves
the live cursor, and Pre-service still steps with bare `‹` / `›`.

## Supporting words

- **Back up now**, **Restore** and **Really restore?** (Settings → Backups): a backup is a
  copy of the library; Restore puts one back and restarts Helm, after the same two-click
  confirm as `Delete from library`. The library in use is kept as a backup first, so the
  way to undo a restore is another restore.
- **‹ Previous** and **Next ›**: the step buttons, identical on every page. The unit goes in
  the tooltip only: "Previous section", "Next verse", "Next paragraph", "Next slide",
  "Next card". Retired: `‹ Back`, `‹ Prev`, `Cue next ›`, `Next verse ›`, bare `‹` and `›`.
  On Songs, at either end of the song the step that would do nothing fades, with the
  tooltip `This is the last section` (or `first`).
- **LAST**: beside the label of a song's last section in the Sections rail
  (`VERSE 4 · LAST`, faint), so the end of the song is seen coming. Not on a song with one
  section (`LAST_SECTION`, `SectionRail.tsx`).
- **NOW SINGING**: the words before the section name on the Songs hero (`NOW SINGING ·
  VERSE 1`), only while that section is on the audience screen. A section that is cued but
  not live shows its name alone, as Scripture's hero shows its reference. Never over a
  black screen, a logo, or another page's content (`NOW_SINGING`, `SongsMode.tsx`).
- **The header row** (Chase, 2026-12-18): the top of every page's centre pane names what
  is cued, with one quiet line under it, and ends in the status chip (`PageHeaderRow.tsx`).
  Songs: the title over `John Newton · Key Eb`. Scripture: the reference (`John 3:16`) over
  its translations (`KJV · ESV`). Message: the tape's title over `Tape 65-1204 · 1965-12-04`;
  the hero then says only `¶76 · 2 of 3`. Slides: the presentation over
  `Slide 2 of 5 · PowerPoint` (one slide: `Image`, `Video clip`, `1 slide · Made in Helm`).
  Pre-service: the card's title and `CUED`, over its kind in the editor's words and
  `In loop` or `Skipped` (`Big message · In loop`; `PRE_KIND`). Retired:
  `PREVIEW — CURRENT CARD`, and the reference inside the Scripture hero.
- **THE SLIDE** (Message): the label beside the small slide under the sentence picker
  (docs/ux-grammar.md, rule 10). The line under it reads `On the screen now.` while that
  quote is live with nothing marked, and `What Go live puts on the screen.` otherwise
  (`SLIDE_ON_SCREEN`, `SLIDE_ON_GO_LIVE`, `SermonCenter.tsx`). No other page labels its
  preview: there the slide is the hero.
- **Done**, and **Cancel** beside the commit: the two ways a dialog closes. A dialog that
  writes when you commit (Add a song, the card editor, the slide maker, an import, Send
  feedback) has `Cancel` and its commit button. A dialog with nothing left to commit has
  one `Done`: Settings and Song keys, which save each change as it is made, and the last
  step of an import or a notice. Retired: `Close`, and a lone `✕` in a dialog's header.
- **Walkthrough** (Chase, 2026-12-18): the guided look at Helm that opens on the first
  launch and again from Settings → Walkthrough (`Start the walkthrough`) or Help → Show
  the Walkthrough. It dims the window, rings one thing and says one thing about it
  (`src/renderer/operator/tour/`). Its card counts its steps (`WALKTHROUGH · 3 OF 21`) and
  steps with the same `‹ Previous` and `Next ›` as every page; the last step's button is
  `Done`, and `Skip` ends it at any step. **What's new** is the same thing after an
  update: a few steps on what changed, shown once (`WHATS_NEW` in `tour/tours.ts`), and
  again from `See what’s new` beside the Settings button. Never tour, tutorial or guide.
  Its words send the operator to Settings → Walkthrough and never to the Help menu, which
  Windows hides until Alt is pressed; its first step says so, because `Skip` is on every
  step. While one is up, Settings sits left of centre with the card on its right, and any
  other open dialog is out of sight until it ends (`ModalShell`, `TourOpenCtx`).
- **Tips and tricks** (Chase, 2026-12-18): the same card and ring, for an operator who
  already knows their way around: one tip a step, in the order of the service, with its
  keys drawn as key chips. Its card counts `TIPS AND TRICKS · 3 OF 18`. It never
  opens by itself. `See tips and tricks`, the outlined button beside `Start the
  walkthrough`, and Help → Show Tips and Tricks start it. A tip is a **tip**; the set is
  always **Tips and tricks**, never hints, shortcuts guide or cheat sheet. Its last step
  is titled `That’s all the tips`.
- **Click, double-click, Shift-click**: operator copy never says tap.
- **Schedule**: this Sunday's list on a page. **Library**: every Sunday's store
  (`SONG LIBRARY`).
- **Edit** opens an item's editor; **Save changes** commits an edit; **Undo** reverses a
  delete, and reopens a card editor that was closed with something typed in it (the toast
  reads `Closed without saving`).
- **Move up** and **Move down** shift a pre-service card one place in the loop
  (right-click); dragging a card moves it any distance. Both change the order only, never
  what is cued or on screen. The rail hint says "Drag a card to move it."
- **Add an item** puts one more line on a pre-service list card from the rail (the `+`
  chip on the card, or right-click).
- **Section** and **Sub-item** (pre-service list cards): a section is a named group of
  items on one card ("This week"); a sub-item is a line tucked under the item above it.
  Both are typed, never set in a menu: a short line ending in a colon is a section, and
  Tab makes a sub-item (Shift+Tab brings it back). The two buttons over the items field
  carry the same words. A blank line leaves a gap.
- **Part** and **Whole paragraph** (Message): a part is some of a paragraph's sentences,
  picked in the hero (click a sentence, Shift-click to build a range). It goes on screen as
  written, with nothing added. The add chip says so in brackets, `+ Add ¶76 (part)`; its
  schedule row is titled with the part's own first words, over `¶76 (part) · The Rapture`.
  `Whole paragraph` is the button beside the hero label that drops the part; it is always
  drawn and ghosts while the whole paragraph is cued. **Sentence** is the page noun the
  hero's hint uses.
- **Screens** (Message, Chase 2026-12-17): a paragraph longer than 55 words goes up a
  screen at a time, whole sentences each, and Next › walks through them before the next
  paragraph, as Scripture walks verses. Always written with its count: `2 of 3` after the
  hero label, on the break line in the hero where screen 2 starts, and at the end of the
  source line on the audience screen; `3 screens` on the paragraph card. A part picked by
  hand is still a part, and `Whole paragraph` shows all of it at once. Not to be confused
  with the audience screen itself, which keeps its own words (Live, Take down).
- **The results' keys line** (Message search, shown while results are up):
  `↑ ↓ move · Enter cues · again goes live` (`RESULT_KEYS_HINT`).
- **Clear** empties a field or a list (`Clear field`, `Clear all`). It never means the
  screen; that is Take down.
- **Release / take back screens**: hand every output to other apps and back
  (Shortcuts label; the button says "Take the screens back").
- **Page names** are the Header tab names: Pre-service, Songs, Sermon. Tracks are named
  after the page: "Sermon page · Scripture track". Status chips use page and track names
  in capitals.

## Song keys

Added with song keys, Phase 1b (`docs/superpowers/specs/2026-11-17-song-keys-design.md`);
Move keys out of titles and See them with Phase 1d (`TitleKeyReview.tsx`); the spreadsheet
round-trip with Phase 2 (`KeySheetReview.tsx`, `src/shared/songs/keySheet.ts`).
The picker is `KeyPicker.tsx`; it opens from QuickAdd's key button, right-click on a song
row and the hero's meta line, and sits in the Song keys window (Phase 1c,
`SongKeysWindow.tsx`).

| Word | Means | Where it appears |
|---|---|---|
| **Key** | The key the church plays the song in: the sounding key, what the band hears. Never the recorded key or a capo shape. Written `Key Eb`. | Leader view, audience label, hero meta line, the song row's key slot, QuickAdd's key button |
| **Set key** | Open the key picker for one song. | Right-click a song row, the hero meta line and QuickAdd's key button when the song has no key |
| **Clear key** | Leave the song with no key. | Picker |
| **Major / Minor** | The picker's mode toggle. It relabels the twelve keys; it never resizes them. | Picker |
| **Capo…** | Work out the key from a capo position and chord shapes: "Capo 2 playing G shapes → Key A". Saves the sounding key; the capo is not stored. | Picker |
| **Song keys** | The window for filling in and checking keys, one song at a time. | The window's title |
| **Fill in song keys** | Open the Song keys window. | The Songs rail, the row under `+ Add a song` |
| **Skip** | Leave this song's key blank for now. It moves to the end of No key. | Picker, in the Song keys window only |
| **No key / Sung lately / All** | The Song keys tabs. No key lists songs with no key (or an old value that was not one key, shown as "Was: capo 2 G"), most-sung first; Sung lately lists songs that went live in the last eight weeks, keyed or not; All is the library by title. | Song keys window |
| **Move keys out of titles** | Take "(Eb)" off the end of song titles and make it the song's key, after a look at the list. Flagged titles (a key change, two keys, one letter, a song that already has a different key) start unchecked. Followed by `Moved 412 keys` with Undo. | The Song keys window's one-line banner ("412 titles end in a key, like *A Child Of The King (Eb)*.") and its review button (`Move 412 keys`) |
| **Export songs without a key…** | Save the No key songs, in that tab's order, as a spreadsheet (CSV) to fill in at home: Title, Author, CCLI, First line, and a blank Key column. Followed by "Saved 2,814 songs to Song keys to fill in.csv" on the progress line. | Song keys window, top right |
| **+ Import keys from a spreadsheet** | Read a filled-in spreadsheet (CSV, or another planner's song export where the columns map) and review it before anything is set. An Excel file gets one sentence: "Save it as CSV first (File → Save As → CSV), then import that." | Song keys window, top right |
| **Ready / Pick one / Already has a different key / Not a key / Not found** | The spreadsheet review's groups. Ready matched one song with no key and starts checked. Pick one matched several songs or a close title: nothing is set until a song is picked. Already has a different key shows "Helm: C · Sheet: D" and keeps Helm's unless checked. Not a key shows the cell and why ("two keys", "capo: which is it?", "a key change", "not a key"). Not found has a search to match the song by hand. Rows with no key, or the key the song already has, are left out in one line ("312 rows had no key and were left out."). | The review's tabs |
| **Set 128 keys** | Apply the checked rows as one batch. Followed by `Set 128 keys` with Undo. | The review's button, and its toast |
| **See them** | Open the list of keys found in titles during an import: the same list as Move keys out of titles. | The import review's line "Keys found in 412 song titles. They'll move from the title to the song's key." |

The Song keys window says where a key came from in plain words: "Typed in Helm", "From
the song's title" (moved out of a title, by the sweep or an import), "From the EasyWorship import", "From a spreadsheet", "From
Planning Center", "From a chord chart", "Detected from chords" (`songKeysText.ts`). Its
one progress line is scoped, never the whole library: "Sung lately: 9 of 14 have a key."

Keys are spelled as stored: flats for the majors (Db, Eb, Ab, Bb), the fewer-accidentals
spelling for the minors (C#m, G#m), F# and Ebm on the ties. The picker shows the other
spelling small under an ambiguous key (Db over C#).

## Song search

**All** searches titles, authors, lyrics and exact CCLI numbers. Type `CCLI #123456`
to look up only that identifier. Bare numbers also match titles and lyrics.
**Title** and **Lyric** search one field. A title list with fewer than three songs
can show up to three more under **ALSO IN LYRICS**. The first result starts highlighted.
Up and Down move the highlight, Enter cues or queues the song and Shift+Enter takes it live.
**More songs match. Another word will narrow it.** appears below nine results when more
are available.

## Song schedule

A mode the operator turns on in Settings → Songs (`Song schedule`, `Off` / `On`; off unless
turned on, setting key `songSchedule`). Off, the Songs page is the library alone. On, the
rail has two tabs, **Schedule** and **Library**, one list at a time so a long set has the
rail to itself (`SongSearchRail.tsx`, `schedule` prop; `SongsMode.tsx`; stored by
`songScheduleRepo.ts`). Every launch opens on Schedule, with the set's first song cued.
While the tabs are on the rail the search-field pills go neutral, so the rail has one
amber switch, and on the Schedule tab `Fill in song keys` steps aside. A reorder inside a
delete's five seconds commits that delete (its Undo goes), so both lists count the same rows.

| Word | Means | Where it appears |
|---|---|---|
| **Schedule / Library** | The rail's two tabs. Schedule shows its count (`Schedule 12`). | Top of the Songs rail, in place of `SONG LIBRARY` |
| **SONG SCHEDULE** | This Sunday's songs, in order, one line each (place in the set, title, state, key). A song appears once. The place is a plain number on every row, not a digit key: digits stay Verse 1 to 9. A song that has been on screen since the app opened dims. | The list label on the Schedule tab, with `Clear all`, pinned above the list |
| **NOT IN THE SCHEDULE** | The live, queued or cued song when it is not in the set (an unplanned song), so the Schedule tab never hides what is on screen or what Go live would take. | Under the set, only when there is one |
| **Added \<title\>** | A song went into the schedule; Undo takes it straight back out. Five seconds. | The rail's toast, after `+`, the menu or Mod+Enter |
| **+** | Add this song to the end of the schedule; the operator stays where they are. A song already in it shows a tick in the same slot ("In the schedule"). Mod+Enter in the search adds the highlighted match and clears the field. If nothing was added (no match, or already in the set) the words stay. | Beside every Library and search row; tooltip "Add to the schedule" |
| **Add to the schedule** | The same, from the menu. | Right-click a library row |
| **Move up / Move down** | Shift a scheduled song one place. Order only. Dragging a song moves it any distance, except while a song is live: then a row does not drag, so a click that slips still queues. | Right-click a schedule row |
| **Delete** | Take the song out of the schedule, at once, with `Deleted <title>` and Undo. The song stays in the library. | Right-click a schedule row (`Delete 3 songs` in a range), the Delete key on a Shift-click range |
| **Next / Previous song in the schedule** | A click on the next or previous scheduled song from the keyboard (N, P): cues it, or queues it while a song is live. After an unplanned song it carries on from where the set was left. | Shortcuts |

The schedule's hint: "Click a song to cue it. Double-click to go live. Shift-click to select
a range. Drag a song to move it." (`SONG_SCHEDULE_HINT`), shown while the set has three
songs or fewer and kept in the label's tooltip after that. Its empty line: "No songs in the
schedule yet. Search for a song, or open the **Library** tab, and add it with **+**." While a
search is typed the rail shows the results alone, from either tab; clearing the field
brings the tab back. A set longer than the rail scrolls itself to keep the queued song (or
the live or cued one) in view.

## Scripture search

Typing words that are not a reference into the Scripture entry (the track's, or the
pre-service card editor's) lists what they find in place of the schedule
(`ScriptureSearchResults.tsx`, `useVerseSearch.ts`). Enter picks the highlighted row into
the entry; Shift+Enter or a double-click takes it to the screen.

| Word | Means | Where it appears |
|---|---|---|
| **12 VERSES · KJV** | How many verses hold every word typed, in the translation read from. Not the number of rows: near misses and stories are not counted. `1 VERSE`. | The line above the results |
| **3 IN ACTS · KJV** | The same count when a book was typed first (`acts repent`) and that book has matches: the verses in that book. | The line above the results |
| **REFERENCE** | What was typed, read as a reference after all: a misspelt book (`phillipians 4 13`), a spoken form (`first john 4 8`, `john chapter 3 verse 16`). The row is the reference over the verse's words. Always first. | Heading over the first row |
| **PASSAGES** | Stories and well-known passages found by name or by a line from them, one row per place the story is told. | Heading in the results |
| **IN ACTS** | Verses that hold the words typed after a book's name, in that book. | Heading in the results, the book in capitals |
| **VERSES** | Verses that hold every word. The heading shows only when another list sits above. | Heading in the results |
| **CLOSE MATCHES** | Verses that miss one word of several, for a line remembered almost right. At most five, after everything else. | Heading at the end of the results |
| **And 11 more. Another word will narrow it.** | The list shows fifty verses; this says how many more matched. | A faint line under the last row |
| **No verses match “…”.** | Nothing was found: no reference, story, verse or close match. | The empty results |
| **→ John 3:16** | Where a number typed on its own leads: `16` is verse 16 of the chapter on the rail, `4:2` chapter 4 verse 2 of that book. Tab puts the whole reference in the entry. Scripture track only. | The entry's ghost |

## Import notes

`+ Import notes` on the Scripture rail, under the add chip (`NotesImport.tsx`,
`IMPORT_NOTES_LABEL`; read by `src/shared/notes/scan.ts` and `src/main/notesImport.ts`).
The operator pastes the pastor's notes or chooses a file (Word, PDF, text or Markdown), and
Helm lists every verse, tape number and quoted line in the order of the notes. Nothing is
filed until the button at the foot is pressed. Fully offline.

| Word | Means | Where it appears |
|---|---|---|
| **+ Import notes** | Open the dialog. Import, with its `+`, because it reads a file or a paste. | Scripture rail, the outlined button under `+ Add` |
| **THE NOTES / FOUND IN THE NOTES** | The two panes: the words as Helm read them (they can be edited), and what it found. The count line beside the second reads `9 verses · 3 quotes · 2 to check`, in amber while there is something to check. | The panes' labels |
| **VERSE / QUOTE / NOTE** | A row's kind: a verse files to the Scripture schedule, a quote to the Message schedule, a note files nothing and says why (a tape that is not in the library, words found nowhere). | The tag on each row, in the track's colour |
| **line 12** | Where the row is in the notes; a click selects it there. | Right end of each row |
| **As printed / As headed / Both** | The choice on a verse row whose header names other verses than the ones printed under it (`The header says John 1:1–3. Printed under it: John 1:1–4.`). The widest reading is chosen to start with, so nothing in the notes is left out. | Segmented control on a flagged row |
| **As printed / As numbered / Both** | The same for a quote whose paragraph number disagrees with the words pasted beside it. | Segmented control on a flagged row |
| **64-0823M / 64-0823E** | The choice on a quote row whose tape number has no letter when the day has two tapes and no words are printed to tell them apart (`The notes say 64-0823. The library has 64-0823M and 64-0823E.`). | Segmented control on a flagged row |
| **Printed under it / Printed before it** | Where Helm found the words it compared with the header: after the reference, or straight before one written after its text. | The flag on a row |
| **Read as Philippians / Read as 64-0823M** | Helm read a misspelt book, or a tape number written without its letter, as the nearest one it has. | The row's quiet line |
| **A whole chapter, named in passing. Tick it to add.** | A bare chapter in the middle of a sentence (`Revelation 10 said...`). Listed, but unticked: a whole chapter is a lot to file on a mention. | The row's quiet line |
| **The whole chapter: the notes name no verses.** | A bare chapter standing as a header with nothing printed under it files the whole chapter, and says so. | The row's quiet line |
| **The words under it are Romans 8:28.** | The words printed under a header are another verse altogether: a slip of the number. Both / As headed / As printed. | The flag on a row |
| **Read from the verse numbers** | The wording under the header is a translation Helm does not have, so the printed verse numbers were compared instead. | The flag on a row |
| **Found by its words** | A quoted line with no reference that Helm placed in the Bible or the tapes. | The row's quiet line |
| **Already in the schedule / Same as the one just above / Part of the one just above** | Why a row starts unticked: the schedule holds it already, the notes say the same thing twice in one spot, or a sub-point cites a verse of the reading right above it. Added to the row's flag when it has one. | The row's quiet line |
| **Also on line 12. Filed again here.** | The notes come back to a verse or a quote further down. It stays ticked and files a second time, so the schedule follows the sermon. | The row's quiet line |
| **Add 9 verses and 3 quotes** | File the ticked rows. Counts are schedule rows. Mod+Enter is its key. Followed by `Added 9 verses and 3 quotes` with Undo for five seconds. | The dialog's button, and the rail's toast |

A flag that needs a look is amber (`T.accent`), never red: red is the screen (grammar
rule 1). A flag that only informs is faint.

## Screen look

Settings → Screen look (`ScreenLookSettings.tsx`, setting key `screenLook`,
`src/shared/screenLook.ts`): the background, fonts and colours songs, scripture, quotes and
announcements go on screen with. One look for the whole service. A change shows on the
screen at once and in every preview. **Slides made in Helm keep their own look**, and so
do pictures, videos, decks and the follow-along view.

| Word | Means | Where it appears |
|---|---|---|
| **Screen look** | The section, and the thing it sets. Not theme (that is the operator screen, Settings → Appearance), not style (that is a made slide's). | Settings section list, the section title |
| **Background** | One of seven dark backgrounds (**Helm**, Ocean, Dusk, Ember, Grove, Wine, Black) or the **Picture**. Helm is the one the app always had. | Swatches, each named underneath |
| **+ Import a picture** | Pick one picture file to use as the background. It replaces the last one imported. The **Picture** swatch appears once there is one. | Under the swatches |
| **Darken picture / As it is** | The same two words as the slide maker. Always drawn; they ghost until the picture is the background. | Beside `+ Import a picture` |
| **Font** | Two rows, **Songs and announcements** and **Scripture and quotes**, each one of Hanken Grotesk, Montserrat, Newsreader, Lora. Each name is set in its own face. | Segmented rows |
| **Colour** | **Text** (White, Cream, Yellow, Sky) and **Accent** (Gold, White, Sky, Mint, Rose): the accent paints the scripture reference, list titles and bullets, and the quote mark. | Colour dots, named in their tooltips |
| **Back to Helm's look** | Put the background, fonts and colours back as Helm ships them. The imported picture is kept. Ghosts when there is nothing to put back. | Bottom of the section |

## Fade between slides

Settings → Displays, under the screens list (`FadeSettings.tsx`, setting key `slideFade`,
milliseconds; `src/shared/presentation/fade.ts`). One segmented control, **Off / Quick /
Medium / Slow** (a hard cut, 0.2s, 0.5s, 1s). Medium unless changed. Each change on the
audience screen fades into the next, and Take down fades to black; the stage screen, the
Leader view and the livestream (whose lower thirds sit over the video) always cut. The word is **fade**, and Off is a **cut**:
never transition, dissolve or crossfade in operator copy.

## The rail hint sentence

Every rail that explains its gestures uses one sentence, built by `railHint()` in
`src/renderer/operator/railHints.ts`, with only the noun changing:

> Click a *verse* to cue it; while it's live the screen follows. Double-click to go live.

Where the rail selects ranges it adds "Shift-click to select a range." (the verse rail
says "build a range", because its range goes into the reference builder). The Scripture
schedule never moves the screen on a single click (decision 3), so its hint drops the
follow clause: "Click a reading to cue it. Double-click to go live. Shift-click to select
a range."

Used by `SectionRail.tsx` (sections), `ChapterRail.tsx` (verses), `ParagraphRail.tsx`
(paragraphs), the `SlidesTrack.tsx` deck rail (slides), the `PreServiceMode.tsx` rail
(cards, `PRE_RAIL_HINT`, which adds "Drag a card to move it. Toggle cards in or out of the
rotation."), and the three schedules: readings (`SCHEDULE_HINT`), quotes
(`QUOTE_SCHEDULE_HINT`, "Click a quote to cue it. Double-click to go live. Shift-click to
select a range.") and songs (`SONG_SCHEDULE_HINT`).

Where it shows is one rule (`RailHint.tsx`, ux-grammar rule 6): under the list's heading
while the list has three rows or fewer, and in the heading's tooltip always. Past three
rows the tooltip is the only place. An empty list shows its empty line instead.

The pre-service card editor's verse list has nothing to cue and nothing live, so it keeps
the words and changes the verb: "Click a verse to put it on the card. Shift-click to build
a range." (`PreVersePicker.tsx`). Its save button is `Add to loop` on a new card and
`Save changes` on an existing one; Mod+Enter is its key.

The Slides track's slide maker (`SlideCreator.tsx`) opens from **+ Add a slide**, beside
`+ Import` on the rail. Its two style tabs are **Standard style** (Helm's own canvas
looks) and **Match a presentation** (a page of a deck or picture as the background, or a
slide made earlier, whose whole style it takes). Its save button is `Add to library` for a
new presentation and `Add to presentation` when it adds to one made earlier; Mod+Enter, or
Enter in the title, is its key. Items it makes list as `N slides · Made in Helm`; a deck lists as `N slides · PowerPoint`
(or `PDF`). The count leads, because that line clips at its end on a narrow rail.

## Fixed messages

- No Bible installed: "Install a Bible in Settings → Bibles" (`INSTALL_HINT`,
  `src/shared/scripture/labels.ts`), everywhere it is needed.
- Settings → Message: `Install the tapes` downloads the sermon transcripts; a stopped
  install shows why with `Retry`, the same shape as a Bible install. Under it, `+ Import a transcript` brings in one file.
  With no tapes at all the Message rail says: "No tapes yet. **Install the tapes** in
  Settings → Message, or bring one in with **+ Import**."
- Translation picker (Scripture): the helper line is "Pick two to compare". A translation
  that is not installed says `Install…` (`INSTALL_LABEL`, `VersionPicker.tsx`) where the
  others carry `● PRIMARY` / `◧ COMPARE`; a click opens Settings on Bibles, and the
  ellipsis says so. Retired: `NOT INSTALLED`.
- Settings → Bibles: an installed translation has `Delete`, then `Really delete?` in place,
  the same two clicks as `Delete from library`. Retired: `Remove`, `Remove — sure?`.
- Empty lists name the control that fills them in bold (grammar rule 7).
- Settings: the two lines under each section title are fixed in `SETTINGS_HINT`, and the
  tooltips that carry the rest in `SETTINGS_TIP` (`settingsCopy.ts`; grammar rule 11).

## Allowed per-page differences

Each is visible on the surface, so the operator is never surprised.

- **Songs queues** a different song while one is live (`QUEUED`); **Scripture's verse
  cursor follows** across chapters while live. Both are stated in their rail hints.
- **Pre-service** has the loop: `Start loop` / `Stop loop`, `Show this card`, the dwell
  control, and `IN LOOP` / `SKIPPED` instead of "planned". Where `Start loop` sits in the
  row is decision 4, still open. Its add chip says `+ Add a card` and nothing
  more; the kinds of card are named in its tooltip and in the editor.
- **Libraries confirm** (songs and media).
- **Page tools**: chorus / bridge / tag jumps (Songs), the translation picker (Scripture),
  the tape player and `Follow along ›` (Message), video Play / Pause / Mute (Slides).
