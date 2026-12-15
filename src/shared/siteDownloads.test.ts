import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { join } from 'path'

// CI also runs this on Windows, where git may check files out with CRLF.
const read = (path: string): string =>
  readFileSync(join(__dirname, '../..', path), 'utf8').replace(/\r\n/g, '\n')

const LATEST = 'https://github.com/chase-codes/helm/releases/latest/download/'
const builder = read('electron-builder.yml')
const site = read('site/index.html')

// The artifactName under a top-level electron-builder.yml section, e.g. `dmg:`.
function artifactName(section: string, ext: string): string {
  const block = new RegExp(`^${section}:\\n((?:[ \\t]+.*\\n)+)`, 'm').exec(builder)?.[1] ?? ''
  const name = /^\s+artifactName: (.+)$/m.exec(block)?.[1] ?? ''
  return name.replace('${ext}', ext)
}

// The page is not redeployed when Helm ships, so its markup has to stay right on its own.
describe('landing page downloads', () => {
  it.each([
    ['nsis', 'exe'],
    ['dmg', 'dmg']
  ])('both %s links point at the name the build publishes', (section, ext) => {
    const name = artifactName(section, ext)
    // A leftover macro (${version}) would change the name with every release.
    expect(name).toMatch(new RegExp(`^[\\w-]+\\.${ext}$`))
    const links = [...site.matchAll(/href="([^"]+)"/g)]
      .map((m) => m[1])
      .filter((href) => href.endsWith(`.${ext}`))
    expect(links).toEqual([LATEST + name, LATEST + name])
  })

  it('names no release version or file size', () => {
    // Icon path data is full of runs like 1.2.3, so it is left out.
    const page = site.replace(/<svg[\s\S]*?<\/svg>/g, '')
    expect(page).not.toMatch(/\bv?\d+\.\d+\.\d+\b|\b\d+ MB\b/)
  })
})
