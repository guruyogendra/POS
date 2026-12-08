// Minimal Chrome DevTools Protocol driver for headless Microsoft Edge (signed,
// preinstalled on Windows). Used for local UI smoke tests of the dev preview.
// No third-party dependencies: uses Node's built-in fetch + WebSocket.
import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'

const EDGE = process.env.EDGE_PATH ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

export async function launch({ port = 9333, profileDir, width = 1366, height = 900 } = {}) {
  const proc = spawn(
    EDGE,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-first-run',
      '--no-default-browser-check',
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${profileDir}`,
      `--window-size=${width},${height}`,
      'about:blank',
    ],
    { stdio: 'ignore' },
  )
  let targets
  for (let i = 0; i < 50; i++) {
    try {
      targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
      if (targets.some((t) => t.type === 'page')) break
    } catch {
      /* not up yet */
    }
    await sleep(200)
  }
  const page = targets.find((t) => t.type === 'page')
  const ws = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((res, rej) => {
    ws.onopen = res
    ws.onerror = rej
  })
  let nextId = 1
  const pending = new Map()
  const consoleErrors = []
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data)
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id)
      pending.delete(msg.id)
      if (msg.error) reject(new Error(msg.error.message))
      else resolve(msg.result)
    } else if (msg.method === 'Runtime.exceptionThrown') {
      consoleErrors.push(msg.params.exceptionDetails?.exception?.description ?? msg.params.exceptionDetails?.text)
    } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
      consoleErrors.push(msg.params.args.map((a) => a.value ?? a.description).join(' '))
    }
  }
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = nextId++
      pending.set(id, { resolve, reject })
      ws.send(JSON.stringify({ id, method, params }))
    })
  await send('Page.enable')
  await send('Runtime.enable')
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false })

  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? 'evaluate failed')
    return r.result.value
  }

  const api = {
    send,
    evaluate,
    consoleErrors,
    async goto(url) {
      await send('Page.navigate', { url })
      await sleep(300)
    },
    text: () => evaluate('document.body.innerText'),
    async waitForText(text, timeoutMs = 60000) {
      const start = Date.now()
      while (Date.now() - start < timeoutMs) {
        const body = await evaluate('document.body ? document.body.innerText : ""')
        if (body.includes(text)) return body
        await sleep(250)
      }
      throw new Error(`Timed out waiting for text: ${text}\n--- page text ---\n${(await api.text()).slice(0, 2000)}`)
    },
    /** Clicks the first visible element (button/link/[role]) whose text contains `text`. */
    async click(text, selector = 'button, a, [role="tab"], [role="option"], [role="menuitem"], label') {
      const ok = await evaluate(`(() => {
        const els = [...document.querySelectorAll(${JSON.stringify(selector)})]
          .filter(e => e.offsetParent !== null && e.innerText && e.innerText.includes(${JSON.stringify(text)}))
        els.sort((a, b) => a.innerText.length - b.innerText.length)
        if (!els[0]) return false
        els[0].click()
        return true
      })()`)
      if (!ok) throw new Error(`No clickable element with text: ${text}`)
      await sleep(250)
    },
    /** Sets a React-controlled input/textarea by id, name, placeholder or aria-label. */
    async fill(locator, value) {
      const ok = await evaluate(`(() => {
        const sel = ${JSON.stringify(locator)}
        const el = document.getElementById(sel) || document.querySelector('[name="' + sel + '"]')
          || document.querySelector('[placeholder="' + sel + '"]') || document.querySelector('[aria-label="' + sel + '"]')
        if (!el) return false
        const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
        Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, ${JSON.stringify(String(value))})
        el.dispatchEvent(new Event('input', { bubbles: true }))
        el.dispatchEvent(new Event('change', { bubbles: true }))
        return true
      })()`)
      if (!ok) throw new Error(`No input found for: ${locator}`)
      await sleep(100)
    },
    async screenshot(file) {
      const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })
      mkdirSync(path.dirname(file), { recursive: true })
      writeFileSync(file, Buffer.from(r.data, 'base64'))
      return file
    },
    async close() {
      try {
        ws.close()
      } catch {
        /* ignore */
      }
      proc.kill()
    },
  }
  return api
}
