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
 * Words follow docs/ux-vocabulary.md: click (never tap), cue, Go live, Take down, Add,
 * Import, schedule, library.
 */
export interface TourStep {
  /** Stable within its tour; used as the React key and in tests. */
  id: string;
  title: string;
  /** One short paragraph each. Keep a step to about fifty words. */
  body: string[];
  /** A short list under the body: a name in bold and where to find it. */
  list?: Array<{ name: string; where: string }>;
  target?: string;
  page?: Mode;
  track?: SermonTrack;
  settings?: SettingsSection;
  /** Which side of the target the card prefers. It moves if it does not fit there. */
  side?: 'right' | 'left' | 'top' | 'bottom';
}

export interface Tour {
  id: string;
  /** Shown over the step title, before the count: `WALKTHROUGH · 3 OF 20`. */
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
        'This walkthrough shows where everything is. It takes about two minutes, and nothing goes on the screen while it runs.'
      ]
    },
    {
      id: 'pages',
      title: 'Three pages, in the order of the service',
      body: [
        'Pre-service is the loop of cards that runs before you start. Songs is the song service. Sermon holds Scripture, Message quotes and Slides.',
        'Switch whenever you like: each page keeps what you had cued.'
      ],
      target: tourTarget('pages'),
      page: 'songs',
      side: 'bottom'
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
        'Click it then to take the screen down. Pressing Escape backs out one step at a time and ends at Take down.'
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
      side: 'right'
    },
    {
      id: 'scripture',
      title: 'Scripture',
      body: [
        'Type a reference such as John 3:16, or a few words of the verse to search for it. + Add files it in the schedule for later.',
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
      id: 'outputs',
      title: 'Your screens',
      body: [
        'This counts the screens Helm is sending to. Click it to choose what each one shows.',
        'Release screens hands them back to other programs, and takes them back when you are ready.'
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
      side: 'left'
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
      side: 'left'
    },
    {
      id: 'settings-bibles',
      title: 'Bibles and the tapes',
      body: [
        'The King James Version comes with Helm. Install other translations here, and show two side by side on the Sermon page.',
        'Message, in the list on the left, is where Install the tapes lives.'
      ],
      target: tourTarget('settings-pane'),
      page: 'songs',
      settings: 'bibles',
      side: 'left'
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
        { name: 'Song keys', where: 'Fill in song keys, on the Songs page' },
        { name: 'Song schedule', where: 'Settings → Songs' },
        { name: 'Two translations at once', where: 'the translation button on the Scripture track' },
        { name: 'Listen to a tape', where: 'the player on the Message track' },
        { name: 'A clean song view for the pulpit', where: 'the outputs button in the header' },
        { name: 'Tell us what is missing', where: 'the speech-bubble button in the header' }
      ],
      page: 'songs'
    },
    {
      id: 'done',
      title: 'That’s the walkthrough',
      body: [
        'To see it again, open Settings → Walkthrough, or the Help menu.',
        'A good first job: open Settings → Displays and set up your screens.'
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
