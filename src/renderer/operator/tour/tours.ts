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
  /** Walkthrough and Tips and tricks use one paragraph and at most 20 words including labels. */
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
  /** Shown over the step title, before the count: `WALKTHROUGH · 3 OF 16`. */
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
        'Nothing goes live during this walkthrough. Skip anytime and replay it from Settings → Walkthrough.'
      ]
    },
    {
      id: 'pages',
      title: 'Switch pages anytime',
      body: ['Pre-service, Songs and Sermon each remember what you last selected.'],
      target: tourTarget('pages'),
      page: 'pre',
      side: 'bottom'
    },
    {
      id: 'pre-service',
      title: 'Pre-service',
      body: ['Use + Add a card for announcements or verses. Start loop shows the cards in turn.'],
      target: '[data-pre-rail]',
      page: 'pre',
      side: 'right'
    },
    {
      id: 'songs-rail',
      title: 'Find a song',
      body: ['Search by title or lyrics. Click a song to cue it.'],
      target: tourTarget('songs-rail'),
      page: 'songs',
      side: 'right'
    },
    {
      id: 'preview',
      title: 'Check the preview',
      body: ['Cued means ready to show. This is how the slide will look on screen.'],
      target: '[data-hero-card]',
      page: 'songs',
      side: 'right'
    },
    {
      id: 'sections',
      title: 'Verses and choruses',
      body: [
        'Click to cue a section or double-click to go live. While live, one click switches sections immediately.'
      ],
      target: tourTarget('songs-sections'),
      page: 'songs',
      side: 'left'
    },
    {
      id: 'transport',
      title: 'Go live and Take down',
      body: ['Go live shows the cued slide. Take down turns the audience screen black.'],
      target: '[data-transport-bar]',
      page: 'songs',
      side: 'top'
    },
    {
      id: 'screen-chip',
      title: 'Red means live',
      body: [
        'This shows what the congregation sees. Click it while it’s red to take the screen down.'
      ],
      target: tourTarget('screen-chip'),
      side: 'bottom'
    },
    {
      id: 'scripture',
      title: 'Sermon · Scripture',
      body: ['Type John 3:16 or a few words from a verse. Use + Add to schedule it for later.'],
      target: tourTarget('scripture-rail'),
      page: 'sermon',
      track: 'scripture',
      side: 'right'
    },
    {
      id: 'message',
      title: 'Sermon · Message',
      body: [
        'Install the tapes in Settings → Message. Then search by title or a few words from a quote.'
      ],
      target: tourTarget('message-rail'),
      page: 'sermon',
      track: 'message',
      side: 'right'
    },
    {
      id: 'slides',
      title: 'Sermon · Slides',
      body: ['Create slides here or use + Import for pictures, videos and PowerPoint files.'],
      target: tourTarget('slides-rail'),
      page: 'sermon',
      track: 'slides',
      side: 'right'
    },
    {
      id: 'settings',
      title: 'Settings',
      body: ['The sliders button opens Settings from any page.'],
      target: tourTarget('settings'),
      page: 'songs',
      side: 'bottom'
    },
    {
      id: 'settings-displays',
      title: 'Connect your projector',
      body: ['Choose Audience for the projector and Off for screens Helm should leave alone.'],
      target: tourTarget('settings-pane'),
      page: 'songs',
      settings: 'displays',
      side: 'right'
    },
    {
      id: 'settings-songs',
      title: 'Bring in your songs',
      body: ['Click + Import a song library. You can review the songs before adding them.'],
      target: tourTarget('settings-pane'),
      page: 'songs',
      settings: 'songs',
      side: 'right'
    },
    {
      id: 'settings-message',
      title: 'Install the tapes',
      body: [
        'Helm downloads the sermon transcripts so you can search them. You’ll need an internet connection.'
      ],
      target: tourTarget('settings-pane'),
      page: 'songs',
      settings: 'message',
      side: 'right'
    },
    {
      id: 'done',
      title: 'Before your first service',
      body: [
        'Check Displays, import your songs and install the tapes. Find Tips and tricks in Settings → Walkthrough.'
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
      id: 'page-keys',
      title: 'Switch pages',
      body: ['These tips show your own shortcuts. Nothing goes live while you read them.'],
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
      title: 'Edit the loop',
      body: ['Drag cards to reorder them. On a list card, click + to add a line.'],
      target: '[data-pre-rail]',
      page: 'pre',
      side: 'right'
    },
    {
      id: 'search-keys',
      title: 'Jump to search',
      body: ['Song search and Scripture lookup work from any page.'],
      keys: [
        { action: 'song.search', does: 'Song search' },
        { action: 'scripture.lookup', does: 'Scripture lookup' },
        { action: 'focus.search', does: 'This page’s search' },
        { action: 'field.clear', does: 'Clear field' }
      ],
      target: tourTarget('songs-rail'),
      page: 'songs',
      side: 'right'
    },
    {
      id: 'song-search',
      title: 'Search by lyrics',
      body: ['Type a line from the chorus. Choose Lyric to narrow the results.'],
      keys: [
        { keys: ['ArrowUp', 'ArrowDown'], does: 'Select result' },
        { keys: ['Enter'], does: 'Cue or queue' },
        { keys: ['Shift+Enter'], does: 'Go live' }
      ],
      target: tourTarget('songs-rail'),
      page: 'songs',
      side: 'right'
    },
    {
      id: 'queue',
      title: 'Queue the next song',
      body: [
        'While a song is live, click another to queue it. Click Go live when you’re ready to switch.'
      ],
      target: tourTarget('songs-rail'),
      page: 'songs',
      side: 'right'
    },
    {
      id: 'section-keys',
      title: 'Jump to a section',
      body: ['While a song is live, these shortcuts change the screen immediately.'],
      keys: [
        { action: 'song.chorus', does: 'Chorus' },
        { action: 'song.bridge', does: 'Bridge' },
        { action: 'song.tag', does: 'Tag or ending' },
        { action: 'song.verse', does: 'Verse' }
      ],
      target: tourTarget('songs-sections'),
      page: 'songs',
      side: 'left'
    },
    {
      id: 'scripture-typing',
      title: 'Look up a passage',
      body: ['Type “jo 3 16-18” for John 3:16-18.'],
      keys: [
        { keys: ['Enter'], does: 'Add to schedule' },
        { keys: ['Shift+Enter'], does: 'Go live' }
      ],
      target: tourTarget('scripture-rail'),
      page: 'sermon',
      track: 'scripture',
      side: 'right'
    },
    {
      id: 'schedule-keys',
      title: 'Schedule shortcuts',
      body: [
        'Shift-click to select several readings or quotes. After deleting, you have five seconds to undo.'
      ],
      keys: [
        { action: 'item.jump', does: 'Cue item' },
        { action: 'item.delete', does: 'Delete selected' }
      ],
      target: tourTarget('scripture-rail'),
      page: 'sermon',
      track: 'scripture',
      side: 'right'
    },
    {
      id: 'import-notes',
      title: 'Use the pastor’s notes',
      body: [
        'Use + Import notes to paste text or open a file. Review the verses and quotes before adding them.'
      ],
      target: tourTarget('scripture-rail'),
      page: 'sermon',
      track: 'scripture',
      side: 'right'
    },
    {
      id: 'translations',
      title: 'Compare translations',
      body: [
        'Pick two translations to show a verse side by side. Choose Install… to get another translation.'
      ],
      target: tourTarget('translations'),
      page: 'sermon',
      track: 'scripture',
      side: 'top'
    },
    {
      id: 'quote-search',
      title: 'Find a quote',
      body: ['Search for a few words or a tape number like 65-1204.'],
      keys: [
        { keys: ['ArrowUp', 'ArrowDown'], does: 'Select result' },
        { keys: ['Enter'], does: 'Once to cue, twice to go live' }
      ],
      target: tourTarget('message-rail'),
      page: 'sermon',
      track: 'message',
      side: 'right'
    },
    {
      id: 'quote-part',
      title: 'Choose part of a quote',
      body: [
        'Click the first sentence, then Shift-click the last. Choose Whole paragraph to start over.'
      ],
      target: '[data-hero-card]',
      page: 'sermon',
      track: 'message',
      side: 'right'
    },
    {
      id: 'slides',
      title: 'Jump to a slide',
      body: ['Cue a PowerPoint or PDF, then press a number to jump to that slide.'],
      keys: [{ action: 'item.jump', does: 'Slide number' }],
      target: tourTarget('slides-rail'),
      page: 'sermon',
      track: 'slides',
      side: 'right'
    },
    {
      id: 'resize',
      title: 'Widen the preview',
      body: ['Drag the divider between the list and preview. Helm remembers the width.'],
      target: tourTarget('divider'),
      page: 'sermon',
      track: 'slides',
      side: 'right'
    },
    {
      id: 'release',
      title: 'Use another app',
      body: ['Click Release screens to use another app. Click again to take them back.'],
      keys: [{ action: 'displays.release', does: 'Release or take back screens' }],
      target: tourTarget('outputs'),
      page: 'songs',
      side: 'bottom'
    },
    {
      id: 'done',
      title: 'That’s all the tips',
      body: [
        'To change a shortcut, click it and press the new key. Replay these tips in Settings → Walkthrough.'
      ],
      target: tourTarget('settings-pane'),
      page: 'songs',
      settings: 'shortcuts',
      side: 'right'
    }
  ]
};
