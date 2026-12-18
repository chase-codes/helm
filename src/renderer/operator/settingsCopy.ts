/**
 * The lines under each Settings title. Two lines at most in the Settings dialog, which is
 * what `SETTINGS_HINT_MAX` holds them to (the pane fits about 75 characters a line, and
 * about 65 once it shows a scrollbar): a
 * section says what it is for and the one thing the operator must know before touching
 * it. Anything more belongs to a control, and goes in that control's tooltip
 * (`SETTINGS_TIP`), where it is read when it is needed.
 */
export const SETTINGS_HINT_MAX = 125;

export const SETTINGS_HINT = {
  appearance:
    'The colours of this operator screen. The sun and moon button in the header switches Dark and Light too.',
  backups:
    'The library (not Slides media) is copied daily and before each update. Restore puts a copy back and restarts Helm.',
  bibles:
    'Installed translations appear in the translation picker on the Sermon page. KJV ships with Helm and can’t be deleted.',
  displays:
    'Each screen has a role (the feed it gets) and a view (how it shows it). Off leaves a screen alone.',
  fade: 'Changes on the audience screen fade in, and Take down fades to black. The stage screen, Leader view and livestream cut.',
  message:
    'Install the tapes downloads every sermon transcript from Voice of God Recordings (branham.org), about 1,200 tapes.',
  screenLook:
    'How songs, scripture, quotes and announcements look on the screen. A change shows at once, so set it up before the service.',
  shortcuts:
    'Click a key to rebind it, then press the new key. Single-letter keys never fire while you’re typing in a field.',
  walkthrough:
    'A guided look at each page and at Settings, and tips for working faster. Nothing goes on the screen while they run.',
  songs:
    'Bring your song library over from another program, such as EasyWorship. You review the songs before anything is added.',
  songSchedule:
    'Line up this Sunday’s songs ahead of time and run the song service from that list, on a Schedule tab beside the Library.'
} as const;

export const SETTINGS_TIP = {
  backUpNow:
    'Copy the library now: songs, schedules, settings, Bibles and tapes. Pictures, videos and decks on the Slides track are not in a backup.',
  restore:
    'Put the library back as it was then and restart Helm. The library in use now is kept as a backup first, so a restore can be undone.',
  role: 'The feed this screen gets. Off leaves it alone.',
  // Shown on the page, not in a tooltip, when it applies: it changes what a click does.
  twins: 'Two of these screens look the same to Helm, so they share one role and view: changing one changes both.',
  view: {
    slides: 'The slides, as the room sees them',
    leader: 'A clean song view for the pulpit',
    mirror: 'A copy of this operator screen'
  },
  fade: {
    0: 'No fade: every change cuts',
    200: 'A fifth of a second',
    500: 'Half a second',
    1000: 'A full second'
  } as Record<number, string>,
  installTapes:
    'It takes a while. If it stops, Retry picks up where it stopped. Tapes already in the library are skipped.',
  retryTapes: 'Pick up where it stopped. Tapes already in the library are skipped.',
  importTranscript: 'Bring in one transcript file by hand and review it before it is added.',
  lookPreview: 'Slides made in Helm keep their own look.',
  importSongs: 'A song already in Helm is never added twice.',
  scheduleOn:
    'The Songs page gets two tabs, Schedule and Library, and every library song gets a + to add it.',
  walkthrough: 'About two minutes. Skip ends it at any step.',
  whatsNew: 'The short tour of what changed in recent updates.',
  tips: 'Keys and shortcuts for once you know your way around. About three minutes.',
  scheduleOff: 'The Songs page shows the library alone. The schedule is kept.'
} as const;
