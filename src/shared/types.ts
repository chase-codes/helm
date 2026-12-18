import type { MessageImportResult } from './message/parseImport';
import type { TapeRow, QuoteRow } from './search/messageScore';
import type { QuotePart } from './message/sentences';
import type { FeedbackContext, FeedbackPayload, FeedbackSendResult } from './feedbackIssue';
import type { MusicKey, MusicKeySource, TitleKeyFlag } from './songs/musicKey';
import type { KeyImportReview } from './songs/keySheet';
import type { ScreenLook } from './screenLook';
import type { NotesFileResult, NotesFiled, NotesPicks, NotesReview } from './notes/review';

export interface SongSection { label: string; lines: string[] }
export interface Song {
  id: string; title: string; author: string;
  sections: SongSection[]; source: string; createdAt: number;
  /** Musical key, e.g. "G", "Bb", "F#m". Absent when not set. Usually a canonical
   * `MusicKey`; a value the startup cleanup could not parse stays as typed, with
   * `keySource: 'legacy'`. */
  key?: string;
  /** Where `key` came from. Absent when unknown (keys set before song keys shipped). */
  keySource?: MusicKeySource;
  /** CCLI song number, digits only. Absent when not known. */
  ccli?: string;
}
/** The Song keys window's three tabs (spec Phase 1c). */
export type MusicKeyTab = 'none' | 'lately' | 'all';
export interface MusicKeyListQuery { tab: MusicKeyTab; q?: string }
/** One light row of the Song keys list: enough to show and rank a song without pulling
 * its sections. `key` is '' when the song has none; a legacy value is the text as typed. */
export interface MusicKeyRow {
  id: string; title: string; author: string;
  /** The first lyric line, so two songs called "Cornerstone" can be told apart. */
  firstLine: string;
  /** CCLI song number, digits only; '' when not known. */
  ccli: string;
  key: string; keySource: MusicKeySource | '';
  liveDays: number; lastLiveAt: number | null; skippedAt: number | null;
}
/** One entry of a setMusicKeys batch. `title`, when given, renames the song too
 * (the title sweep moves "(Eb)" out of the title and into the key). */
export interface MusicKeyChange { id: string; key: MusicKey | null; source: MusicKeySource; title?: string }
/** One entry of a restoreMusicKeys batch (the Undo for a title sweep): the song's previous
 * key, source, skip time and title, written back exactly. `key` may be a legacy value. */
export interface MusicKeyRestore {
  id: string; key: string; source: MusicKeySource | ''; skippedAt: number | null; title?: string;
}
/** Why a title key is held back for a person to look at: the title's own flags
 * (extractKeyFromTitle), or `has-key` when the song already has a different key. */
export type TitleKeyRowFlag = TitleKeyFlag | 'has-key';
/** A stored song whose title ends in a key (the library sweep, spec Phase 1d). `key` is the
 * key the title gives (the start key of a modulation; absent for two keys); `cleanTitle` is
 * the title once it moves out, equal to `title` when the title is kept (a modulation, or a
 * title that is only the key). */
export interface TitleKeyCandidate {
  id: string; title: string; cleanTitle: string;
  key?: MusicKey; endKey?: MusicKey; flag?: TitleKeyRowFlag;
  /** The song's key now ('' for none; a legacy value as typed), and its source. */
  currentKey: string; currentSource: MusicKeySource | '';
  /** Restored by Undo: moving a key clears it. */
  skippedAt: number | null;
}
/** The Song keys window's tab count and its one scoped progress line. "Has a key" means a
 * canonical key: a legacy value still waits for a person, so it counts as none. */
export interface MusicKeyCounts {
  /** Songs in the library. */
  total: number;
  /** Songs on the No key tab (no key, or a legacy value). */
  noKey: number;
  /** Songs on the Sung lately tab, and how many of those have a key. */
  lately: number;
  latelyWithKey: number;
  /** False until any song has ever gone live: the progress line then says so. */
  anyLive: boolean;
}
/** `Export songs without a key…`: how many songs went into which file, or why not. */
export type KeysExportResult = { saved: number; fileName: string } | { canceled: true } | { error: string };
/** `+ Import keys from a spreadsheet`: the review of the chosen file, or one plain sentence
 * saying what is wrong with it (an Excel workbook, no Title column). */
export type KeysImportResult = (KeyImportReview & { fileName: string }) | { canceled: true } | { error: string };
export interface SongSearchResult { song: Song; score: number; snippet: string }
export type SearchField = 'all' | 'title' | 'lyric';
export interface NewSongInput {
  title: string; author?: string; text: string; source?: string; key?: string;
  /** Where `key` came from when it was not typed (an import moving it out of the title).
   * Absent means a person typed it. Only kept when `key` is one canonical key. */
  musicKeySource?: MusicKeySource;
  /** CCLI song number; cleaned with normalizeCcli, dropped when it is not one. */
  ccli?: string;
}
export interface UpdateSongInput { title: string; author?: string; key?: string; sections: SongSection[] }
export interface SongWebCandidate {
  title: string; author: string;
  text: string;              // tidied + chorus-labeled — display-ready
  album?: string; duration?: number;
}
export type SongWebSearchResult = { candidates: SongWebCandidate[] } | { error: 'network' };
export type SongFromUrlResult =
  | { candidate: SongWebCandidate }
  | { error: 'network' | 'bad-url' | 'no-lyrics' };

export type SlideKind =
  | 'lyrics' | 'scripture' | 'quote' | 'title' | 'sermon'
  | 'logo' | 'black' | 'blank' | 'reading' | 'image' | 'video';
export interface SlideColumn { version: string; text: string }
export interface Slide {
  kind: SlideKind; accent?: string; label?: string; lines?: string[];
  ref?: string; columns?: SlideColumn[]; text?: string; source?: string;
  title?: string; subtitle?: string; points?: string[];
  /** A list card's lines with their shape (section, sub-item, gap), when it has any.
   *  `points` still holds the words, so anything that only counts or fits reads that. */
  list?: { kind: 'item' | 'sub' | 'section' | 'gap'; text: string }[];
  bg?: string; src?: string;
  /** Title slides made in Helm (Slides → + Add a slide): a picture behind the text, a scrim
   *  over it so the text reads, the title's face and the block's alignment. */
  bgSrc?: string; bgDim?: boolean; font?: 'sans' | 'serif'; align?: 'center' | 'left';
  paras?: { label: string; text: string }[]; activeOrd?: number;
  /** Lyrics only: bare section label ("Verse 1") and song key ("G") for view-side chrome.
   *  `label` above stays the pre-baked "Title · Section" string stage/livestream render. */
  sectionLabel?: string; songKey?: string;
}

export type PreCardType = 'message' | 'verse' | 'list' | 'logo' | 'image';
export interface PreCard {
  id: string; type: PreCardType; title: string; enabled: boolean;
  headline?: string; subtitle?: string;      // message
  ref?: string; text?: string; version?: string;   // verse
  points?: string[];                         // list
  /** List: saved by the editor that reads sections ("Name:" or "# Name"). A list saved
   *  before then keeps every line an item, so an old "Bring a dish:" is not turned into
   *  a heading on screen without anyone touching the card. */
  shaped?: boolean;
  src?: string;                              // image (helm-media:// url)
}

export type MediaItemType = 'image' | 'deck' | 'video' | 'created';
export interface MediaItem {
  id: string;
  type: MediaItemType;
  title: string;
  filePath: string | null; // relative to library/, for image|video; null for deck|created
  slides: string[]; // relative image paths, for deck (empty otherwise)
  createdAt: number;
  /** Slides made in Helm, for `created` items only (stored in slides_json). */
  created?: CreatedSlide[];
}

/** A background for a slide made in Helm: one of the canvas presets, or a picture from
 *  the library (a deck page or an image), copied under the item's own folder on save so
 *  deleting the presentation it came from never blanks this slide. */
export type CreatedBackground =
  | { kind: 'preset'; id: string }
  | { kind: 'image'; path: string; dim: boolean }; // path relative to library/
export interface CreatedSlideStyle {
  background: CreatedBackground;
  accent: string;
  font: 'sans' | 'serif';
  align: 'center' | 'left';
}
export interface CreatedSlide {
  layout: 'title' | 'list';
  title: string;
  subtitle: string;
  points: string[];
  style: CreatedSlideStyle;
}
export interface CreateSlideRequest {
  /** Add to this created presentation; omitted, a new one is made, named `title`. */
  itemId?: string;
  title: string;
  slide: CreatedSlide;
}
export interface CreateSlideResult {
  items: MediaItem[];
  /** The item the slide went into, and the slide's place in it. */
  itemId: string;
  index: number;
}
export interface MediaImportProgress {
  phase: 'converting' | 'rasterizing';
  page?: number;
  pageCount?: number;
}
export interface MediaImportResult {
  items: MediaItem[];
  canceled?: boolean;
  error?: 'no-libreoffice';
}

export interface ScannedSong {
  title: string;
  author: string;
  text: string;
  /** The slide count the source itself reports, present only when it disagrees with what the
   *  adapter's own parse produced. A song to look at, not a song to drop. */
  sourceStanzas?: number;
  /** Our own slide count for this song, on the same EasyWorship-faithful basis as
   *  `sourceStanzas` — present only when the two disagree. */
  parsedStanzas?: number;
  /** The key the title ends in (extractKeyFromTitle; the start key of a modulation). Whether
   *  it moves out of the title is decided at commit, from the review. */
  musicKey?: MusicKey;
  /** The CCLI song number, digits only. */
  ccli?: string;
  /** The title's key flag: modulation, two keys or a single letter. Flagged keys are offered
   *  unchecked. */
  titleKeyNote?: TitleKeyFlag;
}
export interface UnreadableSong { title: string; reason: string }
export interface ScanOutcome {
  songs: ScannedSong[];
  unreadable: UnreadableSong[];
  /** How many songs carry a laid-out slide set in the source. Absent means the source cannot
   *  say — never zero. This is the measurement that decides whether importing those exact
   *  layouts is worth building. */
  withLayouts?: number;
}
export interface ImportSourceInfo { id: string; label: string }
export type Located = { path: string };
export type LocateFailure = {
  error:
    | 'no-source-files'
    | 'canceled'
    | 'all-candidates-empty'
    | 'candidates-unreadable'
    /** The picked folder was too broad to search fully (a drive root, a whole user profile):
     *  the walk hit its directory-visit budget before it could finish, and found nothing along
     *  the way. Distinct from `no-source-files`, which means the walk finished and genuinely
     *  found nothing — this means the walk never finished. */
    | 'search-too-broad';
  expected?: string;
};
export type LocateResult = Located | LocateFailure;

export interface ImportReviewRow {
  title: string;
  author: string;
  stanzas: number;
  status: 'new' | 'duplicate' | 'unreadable';
  reason?: string;
  /** The source's own slide count, present only when it disagrees with ours. Orthogonal to
   *  `status`: a song can be `new` and still be worth a second look. The adapter sets this and
   *  `parsedStanzas` as a pair — always both present or both absent — but each is independently
   *  optional in this type, so a renderer must check both before trusting either is there. */
  sourceStanzas?: number;
  /** Our own slide count for this song, on the same basis as `sourceStanzas` — present only
   *  when the two disagree. This, not `stanzas`, is the number to render beside `sourceStanzas`
   *  in a CHECK badge: `stanzas` excludes empty slides and is not the number that was compared.
   *  The adapter sets this and `sourceStanzas` as a pair — always both present or both absent —
   *  but each is independently optional in this type, so a renderer must check both before
   *  trusting either is there. */
  parsedStanzas?: number;
}
/** A scanned song whose title ends in a key, for the import's "See them" list. `ref` is what
 * commit takes back. `fill` is a song already in the library whose empty key this fills. */
export interface ImportTitleKey {
  ref: number; title: string; cleanTitle: string;
  key?: MusicKey; endKey?: MusicKey; flag?: TitleKeyFlag;
  status: 'new' | 'fill';
}
export interface SongImportCommitOptions {
  /** The `ref`s of the title keys to move (the review's checked rows). Absent: every
   *  unflagged one. */
  titleKeys?: number[];
}
export interface SongImportScan {
  token: string;
  rows: ImportReviewRow[];
  /** Scanned songs whose title ends in a key. Absent when there are none. */
  titleKeys?: ImportTitleKey[];
  /** Songs already in the library with an empty key or CCLI number this scan can fill in.
   *  Absent when none. */
  fillable?: number;
  /** How many songs carry a laid-out slide set in the source, when the source can say. */
  withLayouts?: number;
}
export type SongImportScanResult = SongImportScan | LocateFailure | { error: 'unknown-source' };
export interface SongImportResult {
  imported: number;
  skipped: number;
  unreadable: { title: string; reason: string }[];
  /** Songs already in the library whose empty key, or CCLI number, the scan filled in.
   *  Absent when none. */
  filledKeys?: number;
  filledCcli?: number;
}
export interface SongImportProgress { done: number; total: number }

export type OutputMode = 'live' | 'logo' | 'black';
export interface PresentationState {
  output: OutputMode; liveKey: string | null; liveSnap: Slide | null;
  cuedKey: string | null; cuedSnap: Slide | null;
}
export interface VideoStateWire {
  key: string | null; src: string | null;
  playing: boolean; positionMs: number; durationMs: number;
  volume: number; muted: boolean;
}
export type OutputVariant = 'audience' | 'main' | 'stage' | 'leader' | 'livestream';
export type OutputRole = 'audience' | 'stage' | 'livestream' | 'off';  // declared here; roles.ts imports it
export type OutputViewMode = 'slides' | 'leader' | 'mirror';
export interface OutputPayload {
  slide: Slide; variant: OutputVariant; view: OutputViewMode; leaderSplit?: number;
  /** Fade between slides, in ms (Settings → Displays). 0 or absent is a hard cut. */
  fadeMs?: number;
  /** The screen look (Settings → Screen look), sent with the slide so a screen that has
   *  just opened draws its first slide in the chosen look, never Helm's own first. */
  screenLook?: ScreenLook;
}
export interface DisplayInfo {
  id: number;
  fingerprint: string;
  label: string;            // human label or '' — 6b shows resolution when empty
  width: number;            // logical size.width
  height: number;           // logical size.height
  scaleFactor: number;      // 6b renders "1920×1080 @2x" from size + scaleFactor
  role: OutputRole | null;  // null for the operator display (not an output)
  isOperator: boolean;
  view: OutputViewMode | null;  // resolved view for outputs; null for the operator display
  leaderSplit: number | null;   // rail px for the leader view; null for the operator display
}
export interface DisplayStatus { outputs: number; displays: DisplayInfo[]; released: boolean }

export type UpdateState =
  | 'idle' | 'available' | 'ready'          // background-visible
  | 'checking' | 'downloading'              // manual-only
  | 'upToDate' | 'error' | 'unsupported'    // manual-only, terminal
/** A copy of helm.db in the backups folder (src/main/dbBackup.ts). */
export type BackupKind = 'daily' | 'update' | 'manual' | 'restore' | 'damaged';
export interface BackupInfo {
  file: string;
  kind: BackupKind;
  /** The part of the name after the kind: a day, a version and day, or a time. */
  label: string;
  /** When the copy was written (ms since epoch). */
  at: number;
  bytes: number;
}

export interface UpdateStatus {
  state: UpdateState
  version: string | null
  percent?: number   // downloading only
  message?: string   // error only
}

export const CH = {
  songsSearch: 'songs:search', songsList: 'songs:list',
  songsGet: 'songs:get', songsAdd: 'songs:add', songsUpdate: 'songs:update',
  songsRemove: 'songs:remove',
  songsSetMusicKey: 'songs:setMusicKey', songsSetMusicKeys: 'songs:setMusicKeys',
  songsSkipMusicKey: 'songs:skipMusicKey', songsKeyList: 'songs:keyList',
  songsRestoreMusicKey: 'songs:restoreMusicKey', songsKeyCounts: 'songs:keyCounts',
  songsTitleKeyCandidates: 'songs:titleKeyCandidates', songsRestoreMusicKeys: 'songs:restoreMusicKeys',
  songsExportKeys: 'songs:exportKeys', songsImportKeys: 'songs:importKeys',
  presGet: 'presentation:get', presCue: 'presentation:cue',
  presGoLive: 'presentation:goLive', presShow: 'presentation:show',
  presTake: 'presentation:take',
  presSetOutput: 'presentation:setOutput',
  presInvalidate: 'presentation:invalidate',
  presState: 'presentation:state',           // main → all windows
  outputSlide: 'output:slide',               // main → output windows
  outputGet: 'output:get',                   // output window pulls its payload on mount
  displaysGet: 'displays:get', displaysStatus: 'displays:status',
  displaysOpenTest: 'displays:openTest', displaysSetRole: 'displays:setRole',
  displaysSetView: 'displays:setView',
  displaysSetLeaderSplit: 'displays:setLeaderSplit',
  displaysToggleReleased: 'displays:toggleReleased',
  biblesManifest: 'bibles:manifest', biblesInstall: 'bibles:install',
  biblesUninstall: 'bibles:uninstall',
  biblesProgress: 'bibles:progress',  // main → all windows
  biblesGetChapter: 'bibles:getChapter',
  biblesBookExtent: 'bibles:bookExtent',
  biblesSearch: 'bibles:search',
  scheduleList: 'schedule:list', scheduleAdd: 'schedule:add', scheduleRemove: 'schedule:remove',
  scheduleRemoveMany: 'schedule:removeMany',
  settingsGet: 'settings:get', settingsSet: 'settings:set',
  screenLookGet: 'screenLook:get', screenLookSet: 'screenLook:set',
  screenLookImportPicture: 'screenLook:importPicture',
  screenLookChanged: 'screenLook:changed',   // main → all windows
  messageSearch: 'message:search', messageList: 'message:list', messageGet: 'message:get',
  messageInstallCorpus: 'message:installCorpus', messageImportParse: 'message:importParse',
  messageImportSave: 'message:importSave', messageDownloadAudio: 'message:downloadAudio',
  messageTiming: 'message:timing',
  messageInstallProgress: 'message:installProgress',   // main → all
  messageAudioProgress: 'message:audioProgress',        // main → all
  quoteScheduleList: 'quoteSchedule:list', quoteScheduleAdd: 'quoteSchedule:add',
  quoteScheduleRemove: 'quoteSchedule:remove', quoteScheduleRemoveMany: 'quoteSchedule:removeMany',
  notesReadFile: 'notes:readFile', notesReview: 'notes:review', notesFile: 'notes:file',
  songScheduleList: 'songSchedule:list', songScheduleAdd: 'songSchedule:add',
  songScheduleRemoveMany: 'songSchedule:removeMany', songScheduleMove: 'songSchedule:move',
  preserviceGetState: 'preservice:getState', preserviceState: 'preservice:state',   // main → all windows
  preserviceEngage: 'preservice:engage', preserviceDisengage: 'preservice:disengage',
  preserviceShow: 'preservice:show', preserviceStep: 'preservice:step',
  preserviceShowNow: 'preservice:showNow',
  preserviceTake: 'preservice:takeCard',
  preserviceToggleLoop: 'preservice:toggleLoop', preserviceSetDwell: 'preservice:setDwell',
  preserviceToggleEnabled: 'preservice:toggleEnabled', preserviceSaveCard: 'preservice:saveCard',
  preserviceRemoveCard: 'preservice:removeCard',
  preserviceRestoreCard: 'preservice:restoreCard',
  preserviceMoveCard: 'preservice:moveCard',
  mediaList: 'media:list', mediaImportImages: 'media:importImages',
  mediaImportVideo: 'media:importVideo', mediaImportDeck: 'media:importDeck',
  mediaRemove: 'media:remove', mediaImportProgress: 'media:importProgress',
  mediaCreateSlide: 'media:createSlide',
  videoGetState: 'video:getState', videoState: 'video:state',   // main → all windows
  videoLoad: 'video:load', videoPlay: 'video:play', videoPause: 'video:pause',
  videoSeek: 'video:seek', videoSetVolume: 'video:setVolume',
  videoSetMuted: 'video:setMuted', videoReportDuration: 'video:reportDuration',
  songImportSources: 'songImport:sources', songImportScan: 'songImport:scan',
  songImportCommit: 'songImport:commit', songImportProgress: 'songImport:progress',
  songSourcesSearch: 'songSources:search', songSourcesFromUrl: 'songSources:fromUrl',
  updatesGetStatus: 'updates:getStatus', updatesInstall: 'updates:install',
  updatesCheck: 'updates:check',
  updatesStatus: 'updates:status',           // main → all windows
  appGetVersion: 'app:getVersion',
  backupsList: 'backups:list', backupsNow: 'backups:now',
  backupsRestore: 'backups:restore', backupsOpenFolder: 'backups:openFolder',
  feedbackContext: 'feedback:context', feedbackSend: 'feedback:send',
  feedbackFallbackUrl: 'feedback:fallbackUrl',
  feedbackOpen: 'feedback:open',             // main → operator (Help menu)
  tourOpen: 'tour:open',                     // main → operator (Help menu)
} as const;

/** Payload carried by each main → renderer push channel. Pairing the channel constant
 * with its payload type gives main's broadcast helper and preload's `sub` one
 * compile-checked contract instead of a hand-written type at every site. */
export interface PushPayloads {
  [CH.presState]: PresentationState;
  [CH.outputSlide]: OutputPayload;
  [CH.displaysStatus]: DisplayStatus;
  [CH.biblesProgress]: BibleInstallProgress;
  [CH.messageInstallProgress]: MessageInstallProgress;
  [CH.messageAudioProgress]: AudioDownloadProgress;
  [CH.preserviceState]: PreState;
  [CH.mediaImportProgress]: MediaImportProgress;
  [CH.videoState]: VideoStateWire;
  [CH.songImportProgress]: SongImportProgress;
  [CH.updatesStatus]: UpdateStatus;
  [CH.screenLookChanged]: ScreenLook;
  [CH.feedbackOpen]: null;
  [CH.tourOpen]: null;
}

export interface InstalledVersion { id: string; abbr: string; name: string; language: string }
export interface ChapterData {
  book: string; chapter: number; verseCount: number;
  verses: Record<number, Record<string, string>>;
}
export interface BookExtent { chapters: number; verseCounts: number[] } // verseCounts[chapterIndex0] = verses in chapter (index+1)
export type { VerseHit } from './search/verseScore';
export type { FeedbackContext, FeedbackPayload, FeedbackSendResult, FeedbackType } from './feedbackIssue';
export interface VerseSearchResult { hits: import('./search/verseScore').VerseHit[]; total: number; versionId: string }
export interface ScriptureReading { id: string; book: string; ch: number; from: number; to: number }
export interface NormalizedBible {
  id: string; abbr: string; name: string; language: string;
  books: { name: string; chapters: { n: number; verses: { n: number; text: string }[] }[] }[];
}

export interface BibleManifestEntry { id: string; abbr: string; name: string; bundled?: boolean; installed: boolean }
export interface BibleInstallProgress {
  id: string; phase: 'downloading' | 'installing' | 'done' | 'error'; error?: string;
}

export interface MessageParagraph { ord: number; label: string; text: string }
export interface Message {
  id: string; tapeNo: string; title: string; date: string;
  durationS: number; audioPath: string | null; source: string;
  paragraphs: MessageParagraph[];
}
export interface TimingSpan { ord: number; tStart: number; tEnd: number }
export type TimingMap = TimingSpan[];
export interface MessageMeta { id: string; tapeNo: string; title: string; date: string; durationS: number; hasAudio: boolean }

export interface MessageInstallProgress {
  phase: 'downloading' | 'installing' | 'done' | 'error'; count?: number; total?: number; error?: string;
}
export interface AudioDownloadProgress {
  msgId: string; phase: 'downloading' | 'done' | 'error'; received?: number; total?: number; error?: string;
}

/** One row of this Sunday's song schedule: a pointer at a library song. */
export interface SongScheduleItem { id: string; songId: string }
export interface QuoteScheduleItem {
  id: string; msgId: string; ord: number; label: string; tapeNo: string; title: string;
  /** Only some of the paragraph's sentences are filed; absent means the whole paragraph. */
  part?: QuotePart;
  /** The words this row puts on screen: the part's sentences, or the whole paragraph. */
  text?: string;
}

export interface PreState {
  engaged: boolean; loopOn: boolean; idx: number; dwellS: number; cards: PreCard[];
}

// Re-exports so consumers can pull these API-surface types from '../shared/types' alongside
// everything else, without a separate import path. The source modules do not import from
// this file, so this re-export is one-way and does not create an import cycle.
export type { MessageImportResult } from './message/parseImport';
export type { TapeRow, QuoteRow } from './search/messageScore';
export type { QuotePart } from './message/sentences';

export interface HelmApi {
  songs: {
    search(q: string, field: SearchField): Promise<SongSearchResult[]>;
    list(): Promise<Song[]>;
    get(id: string): Promise<Song | null>;
    add(input: NewSongInput): Promise<Song>;
    update(id: string, input: UpdateSongInput): Promise<Song>;
    /** Permanent — the library is not a schedule, so this is the one in-service list
     * action that confirms instead of offering an undo (#90). */
    remove(id: string): Promise<Song[]>;
    /** Sets or clears (null) one song's key. Touches only the key columns; rejects an
     * unknown id or a key that is not one of the 24 canonical spellings. */
    setMusicKey(id: string, key: MusicKey | null, source: MusicKeySource): Promise<Song>;
    /** Many keys (and optionally titles) in one transaction: all land or none do. Returns
     * the updated songs in batch order. */
    setMusicKeys(batch: MusicKeyChange[]): Promise<Song[]>;
    /** Marks a song as skipped in the Song keys window, so No key lists it last. */
    skipMusicKey(id: string): Promise<void>;
    keyList(query: MusicKeyListQuery): Promise<MusicKeyRow[]>;
    /** Undo for a key save: writes a song's previous key and source back verbatim, a legacy
     * value included (which setMusicKey refuses). `skippedAt`, when given, is restored too. */
    restoreMusicKey(id: string, raw: string, source: MusicKeySource | '', skippedAt?: number | null): Promise<Song>;
    keyCounts(): Promise<MusicKeyCounts>;
    /** Every song whose title ends in a key the sweep could move (spec Phase 1d). */
    titleKeyCandidates(): Promise<TitleKeyCandidate[]>;
    /** Undo for a title sweep: one transaction putting back every title (song_fts too),
     * key, source and skip time exactly. Returns the songs in batch order. */
    restoreMusicKeys(batch: MusicKeyRestore[]): Promise<Song[]>;
    /** Save dialog, then the No key tab's songs as a CSV with a blank Key column. */
    exportKeys(): Promise<KeysExportResult>;
    /** Open dialog, then the chosen spreadsheet read and matched for review. Writes nothing:
     * the review applies through setMusicKeys. */
    importKeys(): Promise<KeysImportResult>;
  };
  presentation: {
    get(): Promise<PresentationState>;
    cue(key: string, slide: Slide): void;
    goLive(key: string, slide: Slide): void;
    show(key: string, slide: Slide): void;
    /** Idempotent take-the-screen (double-click). Never blacks the output — see takeLive. */
    take(key: string, slide: Slide): void;
    setOutput(mode: OutputMode): void;
    /** Content behind `key` (a slide key or an item prefix like `song:<id>`) was deleted:
     * forget it as the live slide, blacking the screen if it was up (#40). Main's delete
     * handlers already call this; the renderer only needs it for a delete main can't see. */
    invalidate(key: string): void;
    onState(cb: (s: PresentationState) => void): () => void;
  };
  output: {
    onSlide(cb: (p: OutputPayload) => void): () => void;
    /** This window's current payload, or null if main doesn't know the window. */
    get(): Promise<OutputPayload | null>;
  };
  displays: {
    get(): Promise<DisplayStatus>;
    onStatus(cb: (d: DisplayStatus) => void): () => void;
    openTest(): void;
    setRole(fingerprint: string, role: OutputRole): void;
    setView(fingerprint: string, view: OutputViewMode): void;
    setLeaderSplit(fingerprint: string | null, px: number): void;
    toggleReleased(): void;
  };
  bibles: {
    manifest(): Promise<BibleManifestEntry[]>;
    install(id: string): void;                       // async; progress via onProgress
    uninstall(id: string): Promise<BibleManifestEntry[]>;
    getChapter(book: string, chapter: number): Promise<ChapterData>;
    bookExtent(book: string): Promise<BookExtent>;
    search(q: string, versionId: string): Promise<VerseSearchResult>;
    onProgress(cb: (p: BibleInstallProgress) => void): () => void;
  };
  schedule: {
    list(): Promise<ScriptureReading[]>;
    add(r: Omit<ScriptureReading, 'id'>): Promise<ScriptureReading[]>;
    remove(id: string): Promise<ScriptureReading[]>;
    removeMany(ids: string[]): Promise<ScriptureReading[]>;
  };
  settings: {
    get<T>(key: string, fallback: T): Promise<T>;
    set(key: string, value: unknown): void;
  };
  /** Settings → Screen look: what songs, scripture, quotes and announcements project with. */
  screenLook: {
    get(): Promise<ScreenLook>;
    set(look: ScreenLook): void;
    /** Opens the file dialog; resolves the look as it stands afterwards (unchanged on cancel). */
    importPicture(): Promise<ScreenLook>;
    onChange(cb: (look: ScreenLook) => void): () => void;
  };
  message: {
    search(q: string, scope: string | null): Promise<{ tapes: TapeRow[]; quotes: QuoteRow[] }>;
    list(): Promise<MessageMeta[]>;
    get(id: string): Promise<Message | null>;
    installCorpus(): void;
    importParse(kind: 'txt' | 'pdf', data: string): Promise<MessageImportResult>;
    importSave(r: MessageImportResult): Promise<MessageMeta[]>;
    downloadAudio(id: string): void;
    timing(id: string): Promise<TimingMap>;
    onInstallProgress(cb: (p: MessageInstallProgress) => void): () => void;
    onAudioProgress(cb: (p: AudioDownloadProgress) => void): () => void;
  };
  songSchedule: {
    list(): Promise<SongScheduleItem[]>;
    add(songId: string): Promise<SongScheduleItem[]>;
    removeMany(ids: string[]): Promise<SongScheduleItem[]>;
    move(id: string, index: number): Promise<SongScheduleItem[]>;
  };
  quoteSchedule: {
    list(): Promise<QuoteScheduleItem[]>;
    add(msgId: string, ord: number, part?: QuotePart | null): Promise<QuoteScheduleItem[]>;
    remove(id: string): Promise<QuoteScheduleItem[]>;
    removeMany(ids: string[]): Promise<QuoteScheduleItem[]>;
  };
  /** The pastor's notes: read a file to text, read the text against the Bible and the
   * tapes, and file the rows the operator kept to the two Sermon schedules. */
  notes: {
    readFile(name: string, data: ArrayBuffer): Promise<NotesFileResult>;
    review(text: string): Promise<NotesReview>;
    file(picks: NotesPicks): Promise<NotesFiled>;
  };
  preservice: {
    getState(): Promise<PreState>;
    onState(cb: (s: PreState) => void): () => void;
    engage(): void; disengage(): void;
    showCard(idx: number): void; step(dir: 1 | -1): void;
    showNow(): void;
    takeCard(idx: number): void;
    toggleLoop(): void; setDwell(delta: number): void;
    toggleEnabled(id: string): void;
    saveCard(c: Omit<PreCard, 'id'> & { id?: string }): void;
    removeCard(id: string): void;
    /** Undo for removeCard: re-inserts the card at `index` with its original id, so the
     * rotation comes back in the order the operator built (#86). */
    restoreCard(card: PreCard, index: number): void;
    /** Move a card to `index` in the rotation (clamped to the loop). Changes the order
     * only: whatever is cued or on screen stays where it is. */
    moveCard(id: string, index: number): void;
  };
  media: {
    list(): Promise<MediaItem[]>;
    importImages(): Promise<MediaImportResult>;
    importVideo(): Promise<MediaImportResult>;
    importDeck(): Promise<MediaImportResult>;
    remove(id: string): Promise<MediaItem[]>;
    createSlide(req: CreateSlideRequest): Promise<CreateSlideResult>;
    onImportProgress(cb: (p: MediaImportProgress) => void): () => void;
  };
  video: {
    get(): Promise<VideoStateWire>;
    onState(cb: (s: VideoStateWire) => void): () => void;
    load(key: string, src: string): void;
    play(): void; pause(): void;
    seek(ms: number): void;
    setVolume(v: number): void; setMuted(m: boolean): void;
    reportDuration(ms: number): void;
  };
  songImport: {
    sources(): Promise<ImportSourceInfo[]>;
    scan(sourceId: string): Promise<SongImportScanResult>;
    commit(token: string, opts?: SongImportCommitOptions): Promise<SongImportResult>;
    onProgress(cb: (p: SongImportProgress) => void): () => void;
  };
  songSources: {
    search(query: string): Promise<SongWebSearchResult>;
    fromUrl(url: string): Promise<SongFromUrlResult>;
  };
  updates: {
    getStatus(): Promise<UpdateStatus>;
    check(): Promise<void>;
    install(): Promise<boolean>;
    onStatus(cb: (s: UpdateStatus) => void): () => void;
  };
  app: {
    version(): Promise<string>;
  };
  backups: {
    /** Newest first. Damaged files are kept on disk but not listed. */
    list(): Promise<BackupInfo[]>;
    /** Make a copy now; resolves with the new list. */
    now(): Promise<BackupInfo[]>;
    /** Restart Helm with this backup in place of the library. The library in use is
     *  kept as a backup first, so a restore can be undone the same way. */
    restore(file: string): Promise<void>;
    openFolder(): void;
  };
  feedback: {
    context(): Promise<FeedbackContext>;
    send(p: FeedbackPayload): Promise<FeedbackSendResult>;
    fallbackUrl(p: FeedbackPayload): Promise<string>;
    onOpen(cb: (_: null) => void): () => void;
  };
  /** The walkthrough (Help → Show the Walkthrough). */
  tour: {
    onOpen(cb: (_: null) => void): () => void;
  };
}
