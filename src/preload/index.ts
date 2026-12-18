import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import { CH, type HelmApi, type PushPayloads } from '../shared/types';

// Keying by the push channel ties each subscription's payload type to its channel
// constant (see PushPayloads) instead of a hand-written type per site.
const sub = <C extends keyof PushPayloads>(channel: C) => (cb: (v: PushPayloads[C]) => void) => {
  const h = (_e: IpcRendererEvent, v: PushPayloads[C]): void => cb(v);
  ipcRenderer.on(channel, h);
  return () => ipcRenderer.removeListener(channel, h);
};
const api: HelmApi = {
  songs: {
    search: (q, field) => ipcRenderer.invoke(CH.songsSearch, q, field),
    list: () => ipcRenderer.invoke(CH.songsList),
    get: (id) => ipcRenderer.invoke(CH.songsGet, id),
    add: (input) => ipcRenderer.invoke(CH.songsAdd, input),
    update: (id, input) => ipcRenderer.invoke(CH.songsUpdate, id, input),
    remove: (id) => ipcRenderer.invoke(CH.songsRemove, id),
    setMusicKey: (id, key, source) => ipcRenderer.invoke(CH.songsSetMusicKey, id, key, source),
    setMusicKeys: (batch) => ipcRenderer.invoke(CH.songsSetMusicKeys, batch),
    skipMusicKey: (id) => ipcRenderer.invoke(CH.songsSkipMusicKey, id),
    keyList: (query) => ipcRenderer.invoke(CH.songsKeyList, query),
    restoreMusicKey: (id, raw, source, skippedAt) => ipcRenderer.invoke(CH.songsRestoreMusicKey, id, raw, source, skippedAt),
    keyCounts: () => ipcRenderer.invoke(CH.songsKeyCounts),
    titleKeyCandidates: () => ipcRenderer.invoke(CH.songsTitleKeyCandidates),
    restoreMusicKeys: (batch) => ipcRenderer.invoke(CH.songsRestoreMusicKeys, batch),
    exportKeys: () => ipcRenderer.invoke(CH.songsExportKeys),
    importKeys: () => ipcRenderer.invoke(CH.songsImportKeys),
  },
  presentation: {
    get: () => ipcRenderer.invoke(CH.presGet),
    cue: (key, slide) => ipcRenderer.send(CH.presCue, key, slide),
    goLive: (key, slide) => ipcRenderer.send(CH.presGoLive, key, slide),
    show: (key, slide) => ipcRenderer.send(CH.presShow, key, slide),
    take: (key, slide) => ipcRenderer.send(CH.presTake, key, slide),
    setOutput: (mode) => ipcRenderer.send(CH.presSetOutput, mode),
    invalidate: (key) => ipcRenderer.send(CH.presInvalidate, key),
    onState: sub(CH.presState),
  },
  output: { onSlide: sub(CH.outputSlide), get: () => ipcRenderer.invoke(CH.outputGet) },
  displays: {
    get: () => ipcRenderer.invoke(CH.displaysGet),
    onStatus: sub(CH.displaysStatus),
    openTest: () => ipcRenderer.send(CH.displaysOpenTest),
    setRole: (fp, role) => ipcRenderer.send(CH.displaysSetRole, fp, role),
    setView: (fp, view) => ipcRenderer.send(CH.displaysSetView, fp, view),
    setLeaderSplit: (fp, px) => ipcRenderer.send(CH.displaysSetLeaderSplit, fp, px),
    toggleReleased: () => ipcRenderer.send(CH.displaysToggleReleased),
  },
  bibles: {
    manifest: () => ipcRenderer.invoke(CH.biblesManifest),
    install: (id) => ipcRenderer.send(CH.biblesInstall, id),
    uninstall: (id) => ipcRenderer.invoke(CH.biblesUninstall, id),
    getChapter: (book, chapter) => ipcRenderer.invoke(CH.biblesGetChapter, book, chapter),
    bookExtent: (book) => ipcRenderer.invoke(CH.biblesBookExtent, book),
    search: (q, versionId) => ipcRenderer.invoke(CH.biblesSearch, q, versionId),
    onProgress: sub(CH.biblesProgress),
  },
  schedule: {
    list: () => ipcRenderer.invoke(CH.scheduleList),
    add: (r) => ipcRenderer.invoke(CH.scheduleAdd, r),
    remove: (id) => ipcRenderer.invoke(CH.scheduleRemove, id),
    removeMany: (ids) => ipcRenderer.invoke(CH.scheduleRemoveMany, ids),
  },
  settings: {
    get: (key, fallback) => ipcRenderer.invoke(CH.settingsGet, key, fallback),
    set: (key, value) => ipcRenderer.send(CH.settingsSet, key, value),
  },
  screenLook: {
    get: () => ipcRenderer.invoke(CH.screenLookGet),
    set: (look) => ipcRenderer.send(CH.screenLookSet, look),
    importPicture: () => ipcRenderer.invoke(CH.screenLookImportPicture),
    onChange: sub(CH.screenLookChanged),
  },
  message: {
    search: (q, scope) => ipcRenderer.invoke(CH.messageSearch, q, scope),
    list: () => ipcRenderer.invoke(CH.messageList),
    get: (id) => ipcRenderer.invoke(CH.messageGet, id),
    installCorpus: () => ipcRenderer.send(CH.messageInstallCorpus),
    importParse: (kind, data) => ipcRenderer.invoke(CH.messageImportParse, kind, data),
    importSave: (r) => ipcRenderer.invoke(CH.messageImportSave, r),
    downloadAudio: (id) => ipcRenderer.send(CH.messageDownloadAudio, id),
    timing: (id) => ipcRenderer.invoke(CH.messageTiming, id),
    onInstallProgress: sub(CH.messageInstallProgress),
    onAudioProgress: sub(CH.messageAudioProgress),
  },
  songSchedule: {
    list: () => ipcRenderer.invoke(CH.songScheduleList),
    add: (songId) => ipcRenderer.invoke(CH.songScheduleAdd, songId),
    removeMany: (ids) => ipcRenderer.invoke(CH.songScheduleRemoveMany, ids),
    move: (id, index) => ipcRenderer.invoke(CH.songScheduleMove, id, index),
  },
  quoteSchedule: {
    list: () => ipcRenderer.invoke(CH.quoteScheduleList),
    add: (msgId, ord, part) => ipcRenderer.invoke(CH.quoteScheduleAdd, msgId, ord, part ?? null),
    remove: (id) => ipcRenderer.invoke(CH.quoteScheduleRemove, id),
    removeMany: (ids) => ipcRenderer.invoke(CH.quoteScheduleRemoveMany, ids),
  },
  notes: {
    readFile: (name, data) => ipcRenderer.invoke(CH.notesReadFile, name, data),
    review: (text) => ipcRenderer.invoke(CH.notesReview, text),
    file: (picks) => ipcRenderer.invoke(CH.notesFile, picks),
  },
  preservice: {
    getState: () => ipcRenderer.invoke(CH.preserviceGetState),
    onState: sub(CH.preserviceState),
    engage: () => ipcRenderer.send(CH.preserviceEngage),
    disengage: () => ipcRenderer.send(CH.preserviceDisengage),
    showCard: (idx) => ipcRenderer.send(CH.preserviceShow, idx),
    takeCard: (idx) => ipcRenderer.send(CH.preserviceTake, idx),
    step: (dir) => ipcRenderer.send(CH.preserviceStep, dir),
    showNow: () => ipcRenderer.send(CH.preserviceShowNow),
    toggleLoop: () => ipcRenderer.send(CH.preserviceToggleLoop),
    setDwell: (delta) => ipcRenderer.send(CH.preserviceSetDwell, delta),
    toggleEnabled: (id) => ipcRenderer.send(CH.preserviceToggleEnabled, id),
    saveCard: (c) => ipcRenderer.send(CH.preserviceSaveCard, c),
    removeCard: (id) => ipcRenderer.send(CH.preserviceRemoveCard, id),
    restoreCard: (card, index) => ipcRenderer.send(CH.preserviceRestoreCard, card, index),
    moveCard: (id, index) => ipcRenderer.send(CH.preserviceMoveCard, id, index),
  },
  media: {
    list: () => ipcRenderer.invoke(CH.mediaList),
    importImages: () => ipcRenderer.invoke(CH.mediaImportImages),
    importVideo: () => ipcRenderer.invoke(CH.mediaImportVideo),
    importDeck: () => ipcRenderer.invoke(CH.mediaImportDeck),
    remove: (id) => ipcRenderer.invoke(CH.mediaRemove, id),
    createSlide: (req) => ipcRenderer.invoke(CH.mediaCreateSlide, req),
    onImportProgress: sub(CH.mediaImportProgress),
  },
  video: {
    get: () => ipcRenderer.invoke(CH.videoGetState),
    onState: sub(CH.videoState),
    load: (key, src) => ipcRenderer.send(CH.videoLoad, key, src),
    play: () => ipcRenderer.send(CH.videoPlay),
    pause: () => ipcRenderer.send(CH.videoPause),
    seek: (ms) => ipcRenderer.send(CH.videoSeek, ms),
    setVolume: (v) => ipcRenderer.send(CH.videoSetVolume, v),
    setMuted: (m) => ipcRenderer.send(CH.videoSetMuted, m),
    reportDuration: (ms) => ipcRenderer.send(CH.videoReportDuration, ms)
  },
  songImport: {
    sources: () => ipcRenderer.invoke(CH.songImportSources),
    scan: (sourceId) => ipcRenderer.invoke(CH.songImportScan, sourceId),
    commit: (token, opts) => ipcRenderer.invoke(CH.songImportCommit, token, opts),
    onProgress: sub(CH.songImportProgress),
  },
  songSources: {
    search: (query) => ipcRenderer.invoke(CH.songSourcesSearch, query),
    fromUrl: (url) => ipcRenderer.invoke(CH.songSourcesFromUrl, url),
  },
  updates: {
    getStatus: () => ipcRenderer.invoke(CH.updatesGetStatus),
    check: () => ipcRenderer.invoke(CH.updatesCheck),
    install: () => ipcRenderer.invoke(CH.updatesInstall),
    onStatus: sub(CH.updatesStatus),
  },
  app: {
    version: () => ipcRenderer.invoke(CH.appGetVersion),
  },
  backups: {
    list: () => ipcRenderer.invoke(CH.backupsList),
    now: () => ipcRenderer.invoke(CH.backupsNow),
    restore: (file) => ipcRenderer.invoke(CH.backupsRestore, file),
    openFolder: () => ipcRenderer.send(CH.backupsOpenFolder),
  },
  feedback: {
    context: () => ipcRenderer.invoke(CH.feedbackContext),
    send: (p) => ipcRenderer.invoke(CH.feedbackSend, p),
    fallbackUrl: (p) => ipcRenderer.invoke(CH.feedbackFallbackUrl, p),
    onOpen: sub(CH.feedbackOpen),
  },
  tour: {
    onOpen: sub(CH.tourOpen),
  },
};
contextBridge.exposeInMainWorld('helm', api);
