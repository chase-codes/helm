/* eslint-disable @typescript-eslint/explicit-function-return-type -- plain JS script */
/* eslint-disable @typescript-eslint/no-require-imports -- CommonJS Electron entry point */
// node scripts/bench-message-ui.cjs <snapshot.db> <worker-bundle-dir> [src] [--context]
// The optional source tree must match the worker build. See docs/message-search.md.
// Launch only a hidden test page with its own profile. Never start the app, create
// an output, or load the production preload and its presentation controls.
const { mkdtempSync, rmSync, writeFileSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join, resolve } = require('node:path')
const { spawnSync } = require('node:child_process')
const { Worker } = require('node:worker_threads')
const electron = require('electron')

function launch() {
  const [snapshot, bundle, source = 'src'] = process.argv
    .slice(2)
    .filter((arg) => arg !== '--context')
  if (!snapshot || !bundle || process.env.ELECTRON_RUN_AS_NODE)
    throw Error(
      'Use Node (without ELECTRON_RUN_AS_NODE) with a snapshot, worker bundle directory and optional src directory'
    )
  const dir = mkdtempSync(join(tmpdir(), 'helm-message-ui-'))
  try {
    require('esbuild').buildSync({
      entryPoints: [join(__dirname, 'fixtures/message-search-ui.jsx')],
      alias: { 'helm-message-mode': resolve(source, 'renderer/operator/MessageMode.tsx') },
      bundle: true,
      jsx: 'automatic',
      define: {
        'process.env.NODE_ENV': '"production"',
        'process.env.MESSAGE_TRIAL': process.argv.includes('--context')
          ? JSON.stringify(
              require('./message-context.json')
                .filter((r) => r[3] !== 'negative' && Number(r[0].slice(1)) % 24 === 0)
                .flatMap((r) => r.slice(10))
                .slice(0, 10)
            )
          : 'null'
      },
      loader: { '.woff': 'file', '.woff2': 'file' },
      outfile: join(dir, 'test.js')
    })
    writeFileSync(
      join(dir, 'test.html'),
      `<!doctype html>
      <meta http-equiv="Content-Security-Policy" content="default-src 'self'; style-src 'self' 'unsafe-inline'">
      <link rel="stylesheet" href="test.css"><div id="root" style="height:100vh;display:flex"></div>
      <script src="test.js"></script>`
    )
    writeFileSync(
      join(dir, 'preload.cjs'),
      `
      const {contextBridge, ipcRenderer} = require('electron')
      contextBridge.exposeInMainWorld('bench', {
        search: q => ipcRenderer.invoke('bench-query', q),
        ping: () => ipcRenderer.invoke('bench-ping'),
        done: data => ipcRenderer.send('bench-done', data)
      })`
    )
    const child = spawnSync(electron, ['--user-data-dir=' + join(dir, 'profile'), __filename], {
      stdio: 'inherit',
      timeout: 120000,
      env: {
        ...process.env,
        BENCH_DIR: dir,
        BENCH_DB: resolve(snapshot),
        BENCH_BUNDLE: resolve(bundle)
      }
    })
    if (child.error) throw child.error
    process.exitCode = child.status ?? 1
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

function stats(values) {
  values.sort((a, b) => a - b)
  const at = (p) => +values[Math.ceil(p * values.length) - 1].toFixed(3)
  return { n: values.length, p50: at(0.5), p95: at(0.95), p99: at(0.99), max: at(1) }
}

async function run() {
  const { app, BrowserWindow, ipcMain } = electron
  const { BENCH_DIR: dir, BENCH_DB: dbPath, BENCH_BUNDLE: bundle } = process.env
  await app.whenReady()
  const { createSearchRunner } = require(join(bundle, 'messageSearchPool.js'))
  const spawn = () => new Worker(join(bundle, 'messageSearchWorker.js'), { workerData: { dbPath } })
  const runner = createSearchRunner(spawn, () => {
    throw Error('Worker lost')
  })
  const search = runner.search ?? runner
  await search('warm up the words', null)
  ipcMain.handle('bench-query', async (_, q) => {
    const start = performance.now()
    const payload = await search(q, null)
    return { payload, workerMs: performance.now() - start }
  })
  ipcMain.handle('bench-ping', () => true)
  const window = new BrowserWindow({
    show: false,
    width: 1350,
    height: 850,
    webPreferences: {
      backgroundThrottling: false,
      sandbox: true,
      contextIsolation: true,
      preload: join(dir, 'preload.cjs')
    }
  })
  ipcMain.once('bench-done', (_, { results, pings, error }) => {
    if (error) {
      console.error(error)
      app.exit(1)
      return
    }
    console.log(
      JSON.stringify(
        {
          inputToDispatchMs: stats(results.map((r) => r.start - r.input)),
          workerMs: stats(results.map((r) => r.workerMs)),
          ipcMs: stats(results.map((r) => r.reply - r.start - r.workerMs)),
          responseToLayoutMs: stats(results.map((r) => r.commit - r.reply)),
          inputToLayoutMs: stats(results.map((r) => r.commit - r.input)),
          controlPingMs: stats(pings),
          resultRows: stats(results.map((r) => r.rows))
        },
        null,
        2
      )
    )
    window.destroy()
    app.exit(0)
  })
  await window.loadFile(join(dir, 'test.html'))
}

if (process.versions.electron && !process.env.ELECTRON_RUN_AS_NODE) {
  run().catch((error) => {
    console.error(error)
    electron.app.exit(1)
  })
} else launch()
