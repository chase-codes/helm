import { app, shell, BrowserWindow, Menu, protocol, screen, session, desktopCapturer, dialog } from 'electron'
import { join } from 'path'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import { autoUpdater } from 'electron-updater'
import icon from '../../resources/icon.png?asset'
import { CH } from '../shared/types'
import { broadcastAll } from './broadcast'
import { openDb } from './db'
import { forgetTapeAudio } from './messageMigrations'
import { openDbAtStartup, type OpenFailure, type OpenFailureChoice } from './dbStartup'
import { backupLive, type BackupPaths } from './dbBackup'
import { createSongsRepo } from './songsRepo'
import { createSongUsageRecorder } from './songUsage'
import { createBiblesRepo } from './biblesRepo'
import { createScheduleRepo } from './scheduleRepo'
import { createSettingsRepo } from './settingsRepo'
import { createScreenLookStore, LOOK_PICTURE_EXTENSIONS } from './screenLook'
import { createBibleInstaller } from './bibleInstaller'
import { createMessagesRepo } from './messagesRepo'
import { createMessagesScheduleRepo } from './messagesScheduleRepo'
import { createNotesImport } from './notesImport'
import { createSongScheduleRepo } from './songScheduleRepo'
import { createMessageInstaller } from './messageInstaller'
import { createMessageSource } from './messageSource'
import { createPdfReader } from './messagePdfPool'
import { transcriptFromPdf } from './messagePdf'
import spawnPdfWorker from './messagePdfWorker?nodeWorker'
import spawnSearchWorker from './messageSearchWorker?nodeWorker'
import { createSearchRunner } from './messageSearchPool'
import { createPreCardsRepo } from './preCardsRepo'
import { createPreserviceEngine } from './preserviceEngine'
import { createMediaRepo } from './mediaRepo'
import { createMediaImport, findSoffice } from './mediaImport'
import { createSongImport } from './songImport'
import { createKeySheetFiles } from './keySheetFiles'
import { createSongSources } from './songSources'
import { createEasyWorshipSource } from './importSources/easyworship'
import { seedIfEmpty } from './seed'
import { registerIpc } from './ipc'
import { createUpdater } from './updater'
import {
  initDisplays,
  openTestOutput,
  closeAllOutputs,
  resyncDisplays,
  operatorDisplayId
} from './displays'
import { registerMediaProtocol, libraryRoot } from './library'
import { presentation } from './stateStore'
import { watchForRecovery } from './windowRecovery'
import {
  LIVE_SESSION_KEY,
  approveQuit,
  closeNeedsConfirm,
  createSessionSaver,
  isQuitApproved,
  stateToResume,
  type SavedSession
} from './liveSession'
import { installWindowGuards } from './windowGuards'
import { OPERATOR_MIN, WINDOW_PLACE_KEY, placeToRestore, rememberPlace } from './windowPlace'
import type { SettingsRepo } from './settingsRepo'
import { DEFAULT_FADE_MS, FADE_SETTING } from '../shared/presentation/fade'

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'helm-media',
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true }
  }
])

let operatorWindow: BrowserWindow | null = null
/** Where the operator window's size and place are kept; set once the library is open. */
let placeStore: SettingsRepo | null = null

function createWindow(): void {
  // Opens where it was left (windowPlace.ts); the first launch, or a place on a screen
  // that is no longer there, gets the default size centred on the main screen.
  const place = placeToRestore(
    placeStore?.get<unknown>(WINDOW_PLACE_KEY, null),
    screen.getAllDisplays().map((d) => d.workArea)
  )
  // Create the browser window.
  const mainWindow = new BrowserWindow({
    title: 'Helm',
    ...(place ? place.bounds : { width: 1280, height: 800 }),
    minWidth: OPERATOR_MIN.width,
    minHeight: OPERATOR_MIN.height,
    show: false,
    autoHideMenuBar: true,
    ...(process.platform === 'linux' ? { icon } : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      autoplayPolicy: 'no-user-gesture-required'
    }
  })
  operatorWindow = mainWindow
  const store = placeStore
  if (store) rememberPlace(mainWindow, (p) => store.set(WINDOW_PLACE_KEY, p))
  // A crashed operator screen reloads; live state lives in main, so nothing on air changes.
  // A longer hang grace than outputs: the operator page does more work of its own.
  watchForRecovery(mainWindow, { label: 'operator', hangGraceMs: 10_000 })

  // Quitting blacks every screen and can't be undone, so ask while the audience sees
  // something (ux-grammar rule 4's one exception). app.quit() comes through here too.
  mainWindow.on('close', (e) => {
    if (isQuitApproved() || !closeNeedsConfirm(presentation.get(), presentation.outputCount())) return
    const choice = dialog.showMessageBoxSync(mainWindow, {
      type: 'warning',
      title: 'Helm',
      message: 'Something is on screen.',
      detail: 'Quitting Helm turns every screen black. Take down first, or quit anyway.',
      buttons: ['Keep Helm open', 'Quit anyway'],
      defaultId: 0,
      cancelId: 0,
      noLink: true
    })
    if (choice === 1) approveQuit()
    else e.preventDefault()
  })

  mainWindow.on('ready-to-show', () => {
    // Here, not at creation: on Windows maximize() also shows the window, before its page
    // has painted.
    if (place?.maximized) mainWindow.maximize()
    mainWindow.show()
  })

  // Dragging the operator window onto (or off of) a display fires no `screen` event —
  // display-added/removed/metrics-changed are display-topology events, not window-move
  // events — so resyncDisplays() would never re-run and a stale output could keep
  // running on the operator's new display (or a vacated display wouldn't get its
  // output back). Resync on move, debounced (trailing-edge) since 'moved' can fire
  // continuously during a drag and resyncDisplays() may destroy/create BrowserWindows.
  let moveResyncTimer: NodeJS.Timeout | null = null
  mainWindow.on('moved', () => {
    if (moveResyncTimer) clearTimeout(moveResyncTimer)
    moveResyncTimer = setTimeout(() => {
      moveResyncTimer = null
      resyncDisplays()
    }, 200)
  })

  // Output windows (real-display and test) are always-on-top and have no window
  // chrome of their own — if the operator window closes without taking them down,
  // they're orphaned with no way for the user to close them. Destroy them here.
  mainWindow.on('closed', () => {
    operatorWindow = null
    if (moveResyncTimer) clearTimeout(moveResyncTimer)
    closeAllOutputs()
  })

  // HMR for renderer base on electron-vite cli.
  // Load the remote URL for development or the local html file for production.
  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(`${process.env['ELECTRON_RENDERER_URL']}/operator/index.html`)
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/operator/index.html'))
  }
}

function buildMenu(): void {
  const template: Electron.MenuItemConstructorOptions[] = [
    ...(process.platform === 'darwin' ? [{ role: 'appMenu' as const }] : []),
    { role: 'editMenu' as const },
    {
      label: 'View',
      submenu: [{ label: 'Open Test Output', click: () => openTestOutput() }]
    },
    {
      label: 'Help',
      submenu: [
        {
          label: 'Show the Walkthrough',
          click: () => broadcastAll(CH.tourOpen)('walkthrough')
        },
        {
          label: 'Show Tips and Tricks',
          click: () => broadcastAll(CH.tourOpen)('tips')
        },
        {
          label: 'Send Feedback…',
          click: () => broadcastAll(CH.feedbackOpen)(null)
        }
      ]
    }
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

// One Helm per profile. A second copy would put its own always-on-top screens over the
// projector and write to the same database, leaving the operator driving screens nobody
// sees. Opening Helm again brings the running one forward instead.
const isPrimaryInstance = app.requestSingleInstanceLock()
if (!isPrimaryInstance) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (!app.isReady()) return
    if (operatorWindow === null || operatorWindow.isDestroyed()) {
      createWindow()
      resyncDisplays()
      return
    }
    if (operatorWindow.isMinimized()) operatorWindow.restore()
    operatorWindow.show()
    operatorWindow.focus()
  })
  // Every window, outputs included: no navigation away from its page (a dropped file
  // would replace it), and only web and mail links open outside Helm.
  installWindowGuards(app, (url) => void shell.openExternal(url))
}

// helm.db wouldn't open: say so, and offer the newest backup. Runs before any window
// exists, so it is a plain system dialog.
function askAboutBrokenLibrary(f: OpenFailure): OpenFailureChoice {
  const detail = String(f.error instanceof Error ? f.error.message : f.error).slice(0, 300)
  const kept = 'The file that wouldn’t open is kept in the backups folder.'
  if (!f.canStartFresh) {
    dialog.showMessageBoxSync({
      type: 'error',
      title: 'Helm',
      message: 'Helm couldn’t open its library.',
      detail: `Helm may not be allowed to write to its data folder, or the disk may be full.\n\nDetails: ${detail}`,
      buttons: ['Quit']
    })
    return 'quit'
  }
  if (f.backup) {
    const when = new Date(f.backup.at).toLocaleString(undefined, {
      weekday: 'long', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'
    })
    const i = dialog.showMessageBoxSync({
      type: 'error',
      title: 'Helm',
      message: 'Helm couldn’t open its library.',
      detail: `The library file may be damaged. Helm has a backup from ${when}. Restoring it brings back your songs, schedules and settings as they were then.\n\n${kept}\n\nDetails: ${detail}`,
      buttons: ['Restore the backup', 'Start with an empty library', 'Quit'],
      defaultId: 0,
      cancelId: 2,
      noLink: true
    })
    return (['restore', 'fresh', 'quit'] as const)[i] ?? 'quit'
  }
  const i = dialog.showMessageBoxSync({
    type: 'error',
    title: 'Helm',
    message: 'Helm couldn’t open its library.',
    detail: `The library file may be damaged, and there is no backup to restore. Starting with an empty library lets you keep working.\n\n${kept}\n\nDetails: ${detail}`,
    buttons: ['Start with an empty library', 'Quit'],
    defaultId: 0,
    cancelId: 1,
    noLink: true
  })
  return i === 0 ? 'fresh' : 'quit'
}

// This method will be called when Electron has finished
// initialization and is ready to create browser windows.
// Some APIs can only be used after this event occurs.
app.whenReady().then(() => {
  if (!isPrimaryInstance) return
  // Set app user model id for windows
  electronApp.setAppUserModelId('com.helm.app')

  // Default open or close DevTools by F12 in development
  // and ignore CommandOrControl + R in production.
  // see https://github.com/alex8088/electron-toolkit/tree/master/packages/utils
  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window)
  })

  // The GPU process restarts itself; log its exits so a crash report has the trail.
  app.on('child-process-gone', (_e, details) => {
    if (details.reason !== 'clean-exit') console.warn('[recovery] child process gone:', details.type, details.reason)
  })

  const backupPaths: BackupPaths = {
    dbPath: join(app.getPath('userData'), 'helm.db'),
    dir: join(app.getPath('userData'), 'backups')
  }
  const opened = openDbAtStartup({
    paths: backupPaths,
    version: app.getVersion(),
    open: openDb,
    ask: askAboutBrokenLibrary
  })
  if (!opened) {
    app.quit()
    return
  }
  const db = opened
  // One copy a day, in the background: SQLite's online backup copies a slice at a time,
  // so live control never waits on it. Checked again hourly for a Helm left open overnight.
  const dailyBackup = (): void => {
    backupLive(backupPaths, 'daily', (dest) => db.backup(dest)).then(
      (made) => made && console.log(`[backup] saved ${made}`),
      (err) => console.error('[backup] daily copy failed', err)
    )
  }
  setTimeout(dailyBackup, 20_000)
  setInterval(dailyBackup, 60 * 60 * 1000)
  const libRoot = libraryRoot()
  // Best effort: left-over tape audio must never stop Helm from opening.
  try {
    const cleared = forgetTapeAudio(db, libRoot)
    if (cleared) console.log(`[message] removed the downloaded audio of ${cleared} tape(s)`)
  } catch (err) {
    console.error('[message] tape audio clean-up failed', err)
  }
  registerMediaProtocol(libRoot)
  const repo = createSongsRepo(db)
  seedIfEmpty(repo)
  // Song usage (song keys, Phase 1c): every go-live of a new song is recorded for the Song
  // keys window's ranking. The recorder swallows its own errors; it never blocks the screen.
  presentation.watch(createSongUsageRecorder({ recordLive: (id, now) => repo.recordLive(id, now) }))
  const biblesRepo = createBiblesRepo(db)
  const scheduleRepo = createScheduleRepo(db)
  const settingsRepo = createSettingsRepo(db)
  // Back on screen after a crash or power cut mid-service; a clean quit starts on black.
  const resumed = stateToResume(settingsRepo.get<SavedSession | null>(LIVE_SESSION_KEY, null), Date.now())
  if (resumed) {
    presentation.restore(resumed)
    console.log('[session] resumed after an unclean exit:', resumed.output, resumed.liveKey)
  }
  const sessionSaver = createSessionSaver({ write: (s) => settingsRepo.set(LIVE_SESSION_KEY, s) })
  presentation.watch(sessionSaver.update)
  sessionSaver.update(presentation.get())
  app.on('will-quit', () => sessionSaver.flush(true))
  presentation.setFade(settingsRepo.get<unknown>(FADE_SETTING, DEFAULT_FADE_MS))
  const installer = createBibleInstaller(biblesRepo, broadcastAll(CH.biblesProgress))

  const messagesRepo = createMessagesRepo(db)
  const searchMessages = createSearchRunner(() => spawnSearchWorker({ workerData: { dbPath: backupPaths.dbPath } }), messagesRepo.search)
  // The first quote search starts the worker and reads the library's word list (about a
  // third of a second on the full tape library). Do that shortly after launch, in the
  // background, so the operator's first search mid-service is as quick as the rest.
  setTimeout(() => void searchMessages('warm up the words', null).catch(() => {}), 4000)
  // The same for verse search: its word list is built from the translation on first use
  // (about a third of a second for a whole Bible), so build it for the translation the
  // operator reads from before they type a word.
  setTimeout(() => {
    try {
      biblesRepo.warmSearch(settingsRepo.get<string[]>('scriptureVersions', ['kjv'])[0] ?? 'kjv')
    } catch {
      // A search builds it on demand; a failed warm-up costs only that first wait.
    }
  }, 2500)
  const messagesScheduleRepo = createMessagesScheduleRepo(db)
  const songScheduleRepo = createSongScheduleRepo(db)
  const broadcastMessageInstallProgress = broadcastAll(CH.messageInstallProgress)
  const messageInstaller = createMessageInstaller(
    messagesRepo,
    broadcastMessageInstallProgress,
    { source: createMessageSource({ readTranscript: createPdfReader(() => spawnPdfWorker({}), transcriptFromPdf) }) }
  )

  const preCardsRepo = createPreCardsRepo(db)
  const preserviceEngine = createPreserviceEngine(preCardsRepo, {
    cue: (k, s) => presentation.cue(k, s),
    goLive: (k, s) => presentation.goLive(k, s),
    show: (k, s) => presentation.show(k, s),
    isLive: (k) => { const s = presentation.get(); return s.output === 'live' && s.liveKey === k },
    invalidate: (k) => presentation.invalidate(k)
  }, {
    // Seconds per card is the operator's choice, so it is kept: set to 30s once, the loop
    // opens at 30s every time until it is changed again.
    dwellS: settingsRepo.get<number>('preDwellS', 12),
    onDwellChange: (s) => settingsRepo.set('preDwellS', s)
  })
  preserviceEngine.onChange(broadcastAll(CH.preserviceState))

  const mediaRepo = createMediaRepo(db)
  const mediaImport = createMediaImport(mediaRepo, libRoot, {
    findSoffice: () => findSoffice(undefined, process.resourcesPath),
    onProgress: broadcastAll(CH.mediaImportProgress),
    getParentWindow: () => operatorWindow
  })

  const songImport = createSongImport(
    repo,
    [createEasyWorshipSource({ getParentWindow: () => operatorWindow })],
    {
      onProgress: broadcastAll(CH.songImportProgress)
    }
  )
  const songSources = createSongSources()
  const broadcastScreenLook = broadcastAll(CH.screenLookChanged)
  const screenLook = createScreenLookStore(settingsRepo, libRoot, {
    onChange: (look) => {
      broadcastScreenLook(look)
      presentation.setScreenLook(look)
    },
    pickPicture: async () => {
      const opts: Electron.OpenDialogOptions = {
        properties: ['openFile'],
        filters: [{ name: 'Pictures', extensions: LOOK_PICTURE_EXTENSIONS }]
      }
      const r = operatorWindow ? await dialog.showOpenDialog(operatorWindow, opts) : await dialog.showOpenDialog(opts)
      return r.canceled || !r.filePaths[0] ? null : r.filePaths[0]
    }
  })
  presentation.setScreenLook(screenLook.get())
  const keySheetFiles = createKeySheetFiles(repo, { getParentWindow: () => operatorWindow })

  // electron-updater throws on unpacked builds — dev gets the no-op null driver.
  const updater = createUpdater(app.isPackaged ? autoUpdater : null, {
    outputCount: () => presentation.outputCount(),
    broadcast: broadcastAll(CH.updatesStatus),
    // Unsigned mac builds can't apply updates (no latest-mac.yml is even
    // published) — manual checks report 'unsupported' instead of a 404.
    supported: process.platform !== 'darwin'
  })

  registerIpc({
    repo,
    biblesRepo,
    scheduleRepo,
    settingsRepo,
    screenLook,
    installer,
    messagesRepo,
    searchMessages,
    messagesScheduleRepo,
    notesImport: createNotesImport({
      bibles: biblesRepo,
      messages: messagesRepo,
      searchMessages,
      schedule: scheduleRepo,
      quoteSchedule: messagesScheduleRepo
    }),
    songScheduleRepo,
    messageInstaller,
    preserviceEngine,
    mediaRepo,
    mediaImport,
    songImport,
    keySheetFiles,
    songSources,
    updater,
    backups: {
      paths: backupPaths,
      copyLive: (dest) => db.backup(dest)
    }
  })

  buildMenu()
  placeStore = settingsRepo
  createWindow()
  updater.start()
  initDisplays(() => operatorWindow, settingsRepo)

  // Mirror view: answer any renderer getDisplayMedia call with the operator's screen —
  // no picker, no user gesture. Screen (not window) capture so the mirror includes the
  // cursor and any modals, matching what OS-level mirroring showed. macOS: fails until
  // the user grants Screen Recording permission; MirrorView renders the instruction.
  session.defaultSession.setDisplayMediaRequestHandler(
    (_request, callback) => {
      let called = false
      const done = (result: Parameters<typeof callback>[0]): void => {
        if (called) return
        called = true
        clearTimeout(timer)
        callback(result)
      }
      // desktopCapturer.getSources() can hang without ever resolving or rejecting —
      // without a bound, the renderer's getDisplayMedia() call would never settle and
      // MirrorView would sit on a bare <video> with no stream and no error: a literal
      // silent black screen. Time it out and fail closed (MirrorView renders its own
      // in-place error once getDisplayMedia's promise rejects).
      const timer = setTimeout(() => done({}), 5000)
      desktopCapturer
        .getSources({ types: ['screen'] })
        .then((sources) => {
          const opId = String(operatorDisplayId())
          const match = sources.find((s) => s.display_id === opId) ?? sources[0]
          done(match ? { video: match } : {})
        })
        .catch(() => done({}))
    },
    { useSystemPicker: false }
  )

  // Fire-and-forget: awaiting this before createWindow() would block boot by ~2s
  // on first run. The UI catches up via bibles:progress broadcasts / manifest() polling.
  void installer.installBundledKjvIfMissing()

  app.on('activate', function () {
    // On macOS it's common to re-create a window in the app when the
    // dock icon is clicked and there are no other windows open. Output windows
    // stay alive independently of the operator window, so checking for "no
    // operator window" (rather than BrowserWindow.getAllWindows().length === 0,
    // which output windows would keep non-zero) is what actually matters here.
    // Closing the operator window also tore down all output windows, so re-attach
    // them to external displays — otherwise they'd only return on a display replug.
    if (operatorWindow === null) {
      createWindow()
      resyncDisplays()
    }
  })
})

// Quit when all windows are closed, except on macOS. There, it's common
// for applications and their menu bar to stay active until the user quits
// explicitly with Cmd + Q.
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

// In this file you can include the rest of your app's specific main process
// code. You can also put them in separate files and require them here.
