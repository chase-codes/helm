import type { Mode } from '../App';
import type { SermonTrack } from '../SchedulePanel';
import type { SettingsSection } from '../SettingsModal';

/**
 * The walkthrough engine's data. A tour is a list of steps; a step names the thing it
 * points at and says one thing about it. `TourOverlay` draws any tour the same way, so the
 * first-run walkthrough and a "what's new" tour after an update are the same experience.
 *
 * ## Pointing a step at something
 *
 * `target` is a CSS selector. The overlay rings the first match that is actually on
 * screen (all three pages and all three Sermon tracks stay mounted, so a selector often
 * matches a hidden twin too). Give the element a `data-tour="name"` attribute and write
 * `tourTarget('name')`; do not target by text or by a style. A step with no target, or
 * whose target is not on screen, shows its card in the middle of the window.
 *
 * `page`, `track` and `settings` say where the operator has to be to see the target. The
 * engine goes there before the step shows: it switches the page, the Sermon track, and
 * opens Settings on that section (or closes it when the step names none).
 *
 * ## Adding a "what's new" tour for a release
 *
 * Append a tour to `WHATS_NEW` with a new `id` (never reuse or rename one: ids are what
 * a profile remembers having seen) and two to five steps. On the first launch after the
 * update, anyone who has not seen it gets it once. A new install never sees it: the
 * first-run walkthrough marks every tour shipped at that moment as seen, so anything a
 * new operator needs to know belongs in `WELCOME` as well.
 *
 * ## Tips and tricks
 *
 * `TIPS` is a third tour on the same engine, for an operator who already knows their way
 * around. It never opens by itself: Settings → Walkthrough and the Help menu start it.
 * A tip about a key names the key in `keys`, never in its words, so the card shows the
 * key the operator really has (Settings → Shortcuts can change most of them). A row
 * whose action has no key is left out, so a tip's words must not count its rows.
 *
 * Words follow docs/ux-vocabulary.md: click (never tap), cue, Go live, Take down, Add,
 * Import, schedule, library.
 */
/**
 * One row of a step's key list: the key, and what it does. `action` is an id from
 * `HOTKEY_ACTIONS` and shows whatever that action is bound to now. `keys` is for a key
 * that is not in the registry because it belongs to one field (Shift+Enter in the
 * Scripture entry), written as a binding string: `Mod` is Ctrl or ⌘.
 */
export type TourKey = { does: string } & ({ action: string } | { keys: string[] });

export interface TourStep {
  /** Stable within its tour; used as the React key and in tests. */
  id: string;
  title: string;
  /** One short paragraph each. Keep a step to about fifty words. */
  body: string[];
  /** A short list under the body: a name in bold and where to find it. */
  list?: Array<{ name: string; where: string }>;
  /** Keys under the body, drawn as key caps: each key and what it does. */
  keys?: TourKey[];
  target?: string;
  page?: Mode;
  track?: SermonTrack;
  settings?: SettingsSection;
  /** Which side of the target the card prefers. It moves if it does not fit there. */
  side?: 'right' | 'left' | 'top' | 'bottom';
}

export interface Tour {
  id: string;
  /** Shown over the step title, before the count: `WALKTHROUGH · 3 OF 21`. */
  label: string;
  steps: TourStep[];
}

export const tourTarget = (name: string): string => `[data-tour="${name}"]`;

export const WELCOME_ID = 'welcome';

export const WELCOME: Tour = {
  id: WELCOME_ID,
  label: 'Walkthrough',
  steps: [
    {
      id: 'welcome',
      title: 'Welcome to Helm',
      body: [
        'Helm runs the whole service from one seat: the cards before the service, the songs, and the sermon.',
        'This walkthrough shows where everything is. It takes about four minutes, and nothing goes on the screen while it runs.',
        'Skip ends it at any step, and Settings → Walkthrough runs it again.'
      ]
    },
    {
      id: 'pages',
      title: 'Three pages, in the order of the service',
      body: [
        'Pre-service is the loop of cards that runs before you start. Songs is the song service. Sermon holds Scripture, Message quotes and Slides.',
        'Switch whenever you like: each page keeps what you had cued. This walkthrough takes them from left to right.'
      ],
      target: tourTarget('pages'),
      page: 'pre',
      side: 'bottom'
    },
    {
      id: 'pre-service',
      title: 'Pre-service',
      body: [
        'A loop of cards for before the service: a welcome, a verse, announcements, prayer requests. + Add a card makes one, and the pencil on a card edits it.',
        'Start loop, at the bottom, puts the cards on the screen one after another on a timer.'
      ],
      target: '[data-pre-rail]',
      page: 'pre',
      side: 'right'
    },
    {
      id: 'songs-rail',
      title: 'Find a song',
      body: [
        'Type a title, or any line of the lyrics you remember.',
        'Click a song to cue it. Cued means it is in the preview, ready to go: nothing changes on the screen yet. + Add a song puts a new one in the library.'
      ],
      target: tourTarget('songs-rail'),
      page: 'songs',
      side: 'right'
    },
    {
      id: 'preview',
      title: 'The preview is the slide',
      body: [
        'The middle of every page shows exactly what will go on the screen, drawn the way the projector draws it.',
        'The title over it names what is cued.'
      ],
      target: '[data-hero-card]',
      page: 'songs',
      side: 'right'
    },
    {
      id: 'sections',
      title: 'Verses and choruses',
      body: [
        'Each section of the song is a card. Click one to cue it, or double-click to go live with it.',
        'Once the song is live, a click on a section puts it straight on the screen, so you can follow the singing in any order.'
      ],
      target: tourTarget('songs-sections'),
      page: 'songs',
      side: 'left'
    },
    {
      id: 'transport',
      title: 'Go live and Take down',
      body: [
        'Go live puts what is cued on the screen. Enter does the same. Take down blacks the screen.',
        '‹ Previous and Next › step through the song, and so do the arrow keys. These buttons sit in the same place on every page.'
      ],
      target: '[data-transport-bar]',
      page: 'songs',
      side: 'top'
    },
    {
      id: 'screen-chip',
      title: 'Red means the congregation sees it',
      body: [
        'This chip says what is on the screen, whichever page you are on. It turns red while something is live.',
        'While it is red, a click on it takes the screen down. Escape backs out one step at a time and ends at Take down.'
      ],
      target: tourTarget('screen-chip'),
      side: 'bottom'
    },
    {
      id: 'tracks',
      title: 'The Sermon page has three tracks',
      body: [
        'Scripture is for verses, Message for quotes from the tapes, and Slides for pictures, videos and presentations.',
        'Each track has its own list for this Sunday, so you can line things up before the service.'
      ],
      target: tourTarget('tracks'),
      page: 'sermon',
      track: 'scripture',
      side: 'bottom'
    },
    {
      id: 'scripture',
      title: 'Scripture',
      body: [
        'Type a reference such as John 3:16, or a few words of the verse to search for it. Go live shows it, and + Add files it in the schedule for later.',
        '+ Import notes reads the pastor’s notes and files the verses and quotes it finds, after you review them.'
      ],
      target: tourTarget('scripture-rail'),
      page: 'sermon',
      track: 'scripture',
      side: 'right'
    },
    {
      id: 'message',
      title: 'Message',
      body: [
        'Search the tapes by title, or by any words of a quote. Put a whole paragraph on the screen, or click sentences to show only part of it.',
        'The tapes are installed once, in Settings → Message. This walkthrough shows you where in a moment.'
      ],
      target: tourTarget('message-rail'),
      page: 'sermon',
      track: 'message',
      side: 'right'
    },
    {
      id: 'slides',
      title: 'Slides',
      body: [
        '+ Add a slide makes a simple slide right here in Helm. + Import brings in pictures, videos and PowerPoint presentations.',
        'They stay in this library every Sunday until you delete them.'
      ],
      target: tourTarget('slides-rail'),
      page: 'sermon',
      track: 'slides',
      side: 'right'
    },
    {
      id: 'outputs',
      title: 'Your screens',
      body: [
        'The count is the screens Helm is sending to. Click it to choose what each one shows.',
        'Release screens hands them to other programs, and takes them back when you are ready.'
      ],
      target: tourTarget('outputs'),
      page: 'songs',
      side: 'bottom'
    },
    {
      id: 'settings',
      title: 'Settings',
      body: ['Everything you set up once is behind this button. The next steps open it and show the parts to do first.'],
      target: tourTarget('settings'),
      page: 'songs',
      side: 'bottom'
    },
    {
      id: 'settings-displays',
      title: 'First: check your screens',
      body: [
        'Helm sends the slides to any screen you plug in. Displays is where you change that: each screen has a role, such as Audience, Stage or Livestream, and Off leaves it alone.',
        'Set this up before the first service, with the projector connected.'
      ],
      target: tourTarget('settings-pane'),
      page: 'songs',
      settings: 'displays',
      side: 'right'
    },
    {
      id: 'settings-songs',
      title: 'Bring in your songs',
      body: [
        '+ Import a song library brings your songs over from another program, such as EasyWorship. You review them before anything is added.',
        'Song schedule, under it, lets you line up Sunday’s songs ahead of time.'
      ],
      target: tourTarget('settings-pane'),
      page: 'songs',
      settings: 'songs',
      side: 'right'
    },
    {
      id: 'settings-bibles',
      title: 'Bibles',
      body: [
        'The King James Version comes with Helm. Install other translations here, and show two side by side on the Sermon page.'
      ],
      target: tourTarget('settings-pane'),
      page: 'songs',
      settings: 'bibles',
      side: 'right'
    },
    {
      id: 'settings-message',
      title: 'Install the tapes',
      body: [
        'Install the tapes downloads the sermon transcripts, about 1,200 of them, so the Message track has something to search.',
        'It needs the internet and takes a while. Start it when the computer can be left running.'
      ],
      target: tourTarget('settings-pane'),
      page: 'songs',
      settings: 'message',
      side: 'right'
    },
    {
      id: 'settings-rest',
      title: 'The rest of Settings',
      body: ['Worth a look once the basics are in:'],
      list: [
        { name: 'Screen look', where: 'fonts, colours and backgrounds on the screen' },
        { name: 'Shortcuts', where: 'every key Helm answers, and how to change one' },
        { name: 'Backups', where: 'copies of your library, and how to put one back' },
        { name: 'Appearance', where: 'the colours of this operator window' }
      ],
      target: tourTarget('settings-nav'),
      page: 'songs',
      settings: 'appearance',
      side: 'right'
    },
    {
      id: 'explore',
      title: 'More to explore',
      body: ['You know enough to run a service. When you want more:'],
      list: [
        { name: 'Tips and tricks', where: 'keys and faster ways to work, in Settings → Walkthrough' },
        { name: 'Fix a word in a song', where: 'right-click a section and choose Edit' },
        { name: 'Song keys', where: 'Fill in song keys, on the Songs page' },
        { name: 'Two translations at once', where: 'the translation button on the Scripture track' },
        { name: 'Leader view, for the pulpit', where: 'the outputs count in the header' },
        { name: 'Tell us what is missing', where: 'the speech-bubble button in the header' }
      ],
      page: 'songs'
    },
    {
      id: 'done',
      title: 'That’s the walkthrough',
      body: [
        'To see it again, open Settings → Walkthrough. Tips and tricks starts there too, for once you know your way around.',
        'Good first jobs, all in Settings: set up your screens in Displays, bring in your songs, and install the tapes.'
      ],
      page: 'songs'
    }
  ]
};

/**
 * One short tour per release that has something to point at, oldest first. See the note
 * at the top of this file before adding one.
 */
export const WHATS_NEW: Tour[] = [];

export const WHATS_NEW_LABEL = 'What’s new';

export const TIPS_ID = 'tips';

/**
 * Tips and tricks: what makes an operator faster once the basics are known. One tip a
 * step, in the order of the service, each pointing at the real thing. Every fact here is
 * something the app does today; when a gesture or a key changes, change its tip with it.
 */
export const TIPS: Tour = {
  id: TIPS_ID,
  label: 'Tips and tricks',
  steps: [
    {
      id: 'intro',
      title: 'Tips and tricks',
      body: [
        'Short tips for working faster, for once you know your way around. Each one points at the real thing, and nothing goes on the screen while they run.',
        'The keys shown are your own: change one in Settings → Shortcuts and its tip changes with it.'
      ]
    },
    {
      id: 'page-keys',
      title: 'Change pages from the keyboard',
      body: ['Each page keeps what you had cued, so going to another page and back in the middle of a service loses nothing.'],
      keys: [
        { action: 'page.pre', does: 'Pre-service' },
        { action: 'page.songs', does: 'Songs' },
        { action: 'page.sermon', does: 'Sermon' }
      ],
      target: tourTarget('pages'),
      page: 'pre',
      side: 'bottom'
    },
    {
      id: 'pre-service',
      title: 'Shape the loop',
      body: [
        'Drag a card to move it, or right-click it for Move up, Move down and Edit. On a list card, the + adds one more line without opening the editor.',
        'In the editor, a short line ending in a colon becomes a section, and Tab tucks a line under the one above it.'
      ],
      target: '[data-pre-rail]',
      page: 'pre',
      side: 'right'
    },
    {
      id: 'search-keys',
      title: 'Get to a search without the mouse',
      body: ['Song search and Scripture lookup work from any page: they take you to the right page and put you in the field, ready to type.'],
      keys: [
        { action: 'song.search', does: 'Song search' },
        { action: 'scripture.lookup', does: 'Scripture lookup' },
        { action: 'focus.search', does: 'This page’s search' },
        { action: 'field.clear', does: 'Empty the field' }
      ],
      target: tourTarget('songs-rail'),
      page: 'songs',
      side: 'right'
    },
    {
      id: 'song-search',
      title: 'Find a song by any line of it',
      body: [
        'The search reads the lyrics as well as the titles, so a line from the middle of the chorus finds the song. All, Title and Lyric under the field narrow it down.',
        'Not in the library? The add button turns what you typed into the title of a new song.'
      ],
      keys: [
        { keys: ['↑', '↓'], does: 'Pick a result' },
        { keys: ['Enter'], does: 'Cue or queue the highlighted song' },
        { keys: ['Shift', 'Enter'], does: 'Go live with it' }
      ],
      target: tourTarget('songs-rail'),
      page: 'songs',
      side: 'right'
    },
    {
      id: 'queue',
      title: 'Line up the next song while one is live',
      body: [
        'While a song is live, a click on another song queues it: the screen stays on the song being sung, and Go live takes the queued one when you are ready.',
        'Click it again to drop it. A double-click takes a song straight away.'
      ],
      target: tourTarget('songs-rail'),
      page: 'songs',
      side: 'right'
    },
    {
      id: 'section-keys',
      title: 'Follow the song leader',
      body: [
        'When the chorus comes round again or a verse is skipped, one key gets you there. While the song is live the screen goes with you.',
        'Right-click a section and choose Edit to fix a word on the spot.'
      ],
      keys: [
        { action: 'song.chorus', does: 'Chorus' },
        { action: 'song.bridge', does: 'Bridge' },
        { action: 'song.tag', does: 'Tag or ending' },
        { action: 'song.verse', does: 'Verse 1 to 9' }
      ],
      target: tourTarget('songs-sections'),
      page: 'songs',
      side: 'left'
    },
    {
      id: 'scripture-typing',
      title: 'Type a reference in a few keys',
      body: [
        'Type the first letters of a book and press Space: jo becomes John. Then the chapter, Space, and the verse. A hyphen makes a range, so jo 3 16-18 is John 3:16 to 18.',
        'A number alone is a verse of the chapter you are in.',
        'Words that are not a reference search the Bible instead.'
      ],
      keys: [
        { keys: ['Enter'], does: 'Add it to the schedule' },
        { keys: ['Shift+Enter'], does: 'Go live with it' }
      ],
      target: tourTarget('scripture-rail'),
      page: 'sermon',
      track: 'scripture',
      side: 'right'
    },
    {
      id: 'schedule-keys',
      title: 'Run the schedule from the number keys',
      body: [
        'The readings you add are numbered in order. Shift-click picks out a range of them. A deleted reading shows Undo for five seconds, so a slip is one click to put back.',
        'Message quotes answer both keys too. Pre-service cards answer the number keys.'
      ],
      keys: [
        { action: 'item.jump', does: 'Cue that reading' },
        { action: 'item.delete', does: 'Delete what is selected' }
      ],
      target: tourTarget('scripture-rail'),
      page: 'sermon',
      track: 'scripture',
      side: 'right'
    },
    {
      id: 'import-notes',
      title: 'Let Helm read the pastor’s notes',
      body: [
        '+ Import notes takes a paste, or a Word, PDF or text file, and lists every verse and quote it finds, in the order of the notes.',
        'Untick what you do not want, and one button files the rest in the Scripture and Message schedules.'
      ],
      target: tourTarget('scripture-rail'),
      page: 'sermon',
      track: 'scripture',
      side: 'right'
    },
    {
      id: 'translations',
      title: 'Two translations side by side',
      body: [
        'Click this button and pick two translations: the screen shows the verse in both.',
        'One that is not installed says Install…, and a click on it opens Settings → Bibles.'
      ],
      target: tourTarget('translations'),
      page: 'sermon',
      track: 'scripture',
      side: 'top'
    },
    {
      id: 'quote-search',
      title: 'Find a quote from what you remember',
      body: [
        'You do not need the exact words. A few words close to how it was said find the paragraph, even with one of them wrong.',
        'A tape number such as 65-1204 finds the tape. Click a tape to search inside it alone.'
      ],
      keys: [
        { keys: ['ArrowUp', 'ArrowDown'], does: 'Move through the results' },
        { keys: ['Enter'], does: 'Cue the quote; again to go live' }
      ],
      target: tourTarget('message-rail'),
      page: 'sermon',
      track: 'message',
      side: 'right'
    },
    {
      id: 'quote-part',
      title: 'Show only part of a quote',
      body: [
        'With a quote cued, click a sentence in the preview to show that sentence alone. Shift-click another to take everything between the two. Whole paragraph puts it all back.',
        'A long paragraph goes up a screen at a time, and Next › walks through the screens.'
      ],
      target: '[data-hero-card]',
      page: 'sermon',
      track: 'message',
      side: 'right'
    },
    {
      id: 'slides',
      title: 'Go to a slide by its number',
      body: [
        'With a presentation cued, a number key goes to that slide of it.',
        '+ Import takes PowerPoint and PDF files as well as pictures and videos, and they stay in this library for every Sunday.'
      ],
      keys: [{ action: 'item.jump', does: 'That slide of the cued presentation' }],
      target: tourTarget('slides-rail'),
      page: 'sermon',
      track: 'slides',
      side: 'right'
    },
    {
      id: 'resize',
      title: 'Make room for what you are reading',
      body: ['Drag the line between a list and the preview to make either one wider. Helm keeps the width you leave it at.'],
      target: tourTarget('divider'),
      page: 'sermon',
      track: 'scripture',
      side: 'right'
    },
    {
      id: 'release',
      title: 'Hand the screens to another program',
      body: [
        'To play something from another program, release the screens: Helm lets go of them until you take them back, from the same button or the same key.'
      ],
      keys: [{ action: 'displays.release', does: 'Release the screens, or take them back' }],
      target: tourTarget('outputs'),
      page: 'songs',
      side: 'bottom'
    },
    {
      id: 'shortcuts',
      title: 'Make the keys your own',
      body: [
        'Every key Helm answers is listed here. Click a key, then press the one you would rather use.',
        'Single-letter keys never fire while you are typing in a field, so a search for a song cannot jump to the chorus.'
      ],
      target: tourTarget('settings-pane'),
      page: 'songs',
      settings: 'shortcuts',
      side: 'right'
    },
    {
      id: 'done',
      title: 'That’s all the tips',
      body: [
        'To see them again, open Settings → Walkthrough.',
        'Is something missing, or slower than it should be? The speech-bubble button in the header sends it straight to us.'
      ],
      page: 'songs'
    }
  ]
};
