import { beforeEach, expect, test, vi } from 'vitest'
import { join } from 'path'
import { openTestDb } from './testDb'
import { createSettingsRepo, type SettingsRepo } from './settingsRepo'
import { createScreenLookStore, SCREEN_LOOK_KEY } from './screenLook'
import { DEFAULT_SCREEN_LOOK, LOOK_PICTURE, type ScreenLook } from '../shared/screenLook'

const ROOT = join('/', 'lib')
let settings: SettingsRepo
let onChange: ReturnType<typeof vi.fn<(look: ScreenLook) => void>>
let copy: ReturnType<typeof vi.fn<(from: string, to: string) => Promise<void>>>
let remove: ReturnType<typeof vi.fn<(abs: string) => Promise<void>>>
let picked: string | null

const store = (): ReturnType<typeof createScreenLookStore> =>
  createScreenLookStore(settings, ROOT, { pickPicture: async () => picked, onChange, copy, remove })

beforeEach(() => {
  settings = createSettingsRepo(openTestDb())
  onChange = vi.fn<(look: ScreenLook) => void>()
  copy = vi.fn<(from: string, to: string) => Promise<void>>(async () => {})
  remove = vi.fn<(abs: string) => Promise<void>>(async () => {})
  picked = null
})

test("starts as Helm's look, and survives a garbled row", () => {
  expect(store().get()).toEqual(DEFAULT_SCREEN_LOOK)
  settings.set(SCREEN_LOOK_KEY, { background: 42, songFont: 'lora' })
  expect(store().get()).toEqual({ ...DEFAULT_SCREEN_LOOK, songFont: 'lora' })
})

test('set saves the sanitized look and tells every window', () => {
  const s = store()
  const saved = s.set({ ...DEFAULT_SCREEN_LOOK, background: 'wine', text: 'bogus' })
  expect(saved).toEqual({ ...DEFAULT_SCREEN_LOOK, background: 'wine' })
  expect(onChange).toHaveBeenCalledWith(saved)
  expect(store().get()).toEqual(saved)
})

test('set cannot point the look at a file of the renderer\'s choosing', () => {
  const saved = store().set({ ...DEFAULT_SCREEN_LOOK, background: LOOK_PICTURE, picture: 'look/planted.png' })
  expect(saved.picture).toBeNull()
  expect(saved.background).toBe('helm')
})

test('importPicture copies the file into the library and makes it the background', async () => {
  picked = join('/', 'home', 'me', 'Sunrise.JPG')
  const look = await store().importPicture()
  expect(look.background).toBe(LOOK_PICTURE)
  expect(look.picture).toMatch(/^look\/[0-9a-f-]+\.jpg$/)
  expect(copy).toHaveBeenCalledWith(picked, join(ROOT, look.picture!))
  expect(onChange).toHaveBeenCalledWith(look)
  expect(remove).not.toHaveBeenCalled()
})

test('a second import replaces the first picture and deletes its file', async () => {
  const s = store()
  picked = join('/', 'a.png')
  const first = await s.importPicture()
  picked = join('/', 'b.webp')
  const second = await s.importPicture()
  expect(second.picture).not.toBe(first.picture)
  expect(remove).toHaveBeenCalledWith(join(ROOT, first.picture!))
})

test('a cancelled dialog, or a file that is not a picture, changes nothing', async () => {
  const s = store()
  s.set({ ...DEFAULT_SCREEN_LOOK, background: 'ocean' })
  onChange.mockClear()
  expect((await s.importPicture()).background).toBe('ocean')
  picked = join('/', 'notes.txt')
  expect((await s.importPicture()).background).toBe('ocean')
  expect(copy).not.toHaveBeenCalled()
  expect(onChange).not.toHaveBeenCalled()
})

test('choosing a colour keeps the picture for later', async () => {
  const s = store()
  picked = join('/', 'a.png')
  const withPicture = await s.importPicture()
  const colour = s.set({ ...withPicture, background: 'black' })
  expect(colour.picture).toBe(withPicture.picture)
  expect(s.set({ ...colour, background: LOOK_PICTURE }).background).toBe(LOOK_PICTURE)
})
