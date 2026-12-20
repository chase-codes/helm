/* eslint-disable @typescript-eslint/explicit-function-return-type -- plain JS fixture */
// Live output and the other rails are disconnected. A fresh input is dispatched
// only after the last reply reached React and the browser computed the layout.
// This measures DOM readiness, not physical display or compositor paint.
import { createRoot } from 'react-dom/client'
import { MessageMode } from 'helm-message-mode'
let current = null
const noop = () => {}
window.helm = {
  message: {
    list: async () => [],
    onInstallProgress: () => noop,
    search: async (q) => {
      current.start = performance.now()
      const { payload, workerMs } = await window.bench.search(q)
      current.reply = performance.now()
      current.workerMs = workerMs
      return payload
    }
  },
  presentation: {
    get: async () => ({
      output: 'black',
      liveKey: null,
      liveSnap: null,
      cuedKey: null,
      cuedSnap: null
    }),
    onState: () => noop
  },
  quoteSchedule: { list: async () => [] }
}
const root = createRoot(document.querySelector('#root'))
const panel = { width: 320, dragging: false, startDrag: noop }
root.render(
  <MessageMode
    themeMode="dark"
    active
    messageKeyRef={{ current: null }}
    track="message"
    setTrack={noop}
    leftPanel={panel}
    rightPanel={panel}
    onOpenSettings={noop}
  />
)
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
async function run() {
  const results = [],
    pings = []
  await wait(300)
  const ping = setInterval(async () => {
    const t0 = performance.now()
    await window.bench.ping()
    pings.push(performance.now() - t0)
  }, 10)
  const qBox = document.querySelector('[data-tour="message-rail"] input')
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
  for (let i = 0; i < 10; i++)
    for (const q of process.env.MESSAGE_TRIAL ?? [
      'god',
      'the holy ghost',
      'seven thunders uttered voices',
      'the word of god',
      'the angel of the lord',
      'jesus christ the same yesterday today and forever',
      'when the eveing light',
      'the baptism of the holy gh',
      'as the eagle stirreth her nest',
      'spoken word original seed'
    ]) {
      current = { q }
      const changed = new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          obs.disconnect()
          reject(new Error('No DOM update ' + q))
        }, 4000)
        const obs = new MutationObserver(() => {
          if (!current.reply) return
          current.rows = document.querySelectorAll('[data-msg-result]').length
          void document.body.offsetHeight
          current.commit = performance.now()
          clearTimeout(timer)
          obs.disconnect()
          resolve()
        })
        obs.observe(document.querySelector('[data-tour="message-rail"]'), {
          attributes: true,
          childList: true,
          subtree: true,
          characterData: true
        })
      })
      current.input = performance.now()
      setter.call(qBox, q)
      qBox.dispatchEvent(new Event('input', { bubbles: true }))
      await changed
      results.push(current)
      await wait(15)
    }
  clearInterval(ping)
  window.bench.done({ results, pings })
}
run().catch((error) => {
  window.bench.done({ error: error.message })
})
