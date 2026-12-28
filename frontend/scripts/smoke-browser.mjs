import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, realpath, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, extname, join, resolve, sep } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

const chrome = process.env.CHROME_PATH ?? (process.platform === 'win32'
  ? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
  : '/usr/bin/google-chrome')
assert(existsSync(chrome), 'Set CHROME_PATH to a local Chrome or Chromium executable')
const dist = resolve('dist')
const contentTypes = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript' }
const server = createServer(async (req, res) => {
  const request = new URL(req.url, 'http://localhost')
  const file = resolve(dist, '.' + (request.pathname === '/' ? '/index.html' : request.pathname))
  if (!file.startsWith(dist + sep)) { res.writeHead(400).end(); return }
  try {
    const data = await readFile(file)
    res.writeHead(200, { 'Content-Type': contentTypes[extname(file)] ?? 'application/octet-stream' }).end(data)
  } catch { res.writeHead(404).end() }
})

async function until(read, description, ms = 20000) {
  const end = Date.now() + ms
  do {
    const value = await read()
    if (value) return value
    await delay(200)
  } while (Date.now() < end)
  throw new Error(description)
}

const temp = await realpath(tmpdir())
const profile = await mkdtemp(join(temp, 'hl-terminal-browser-'))
let browser
let socket
try {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  browser = spawn(chrome, [
    '--headless=new', '--remote-debugging-port=0', '--no-first-run', '--no-default-browser-check',
    '--disable-sync', '--disable-background-networking', '--user-data-dir=' + profile,
    'http://127.0.0.1:' + server.address().port,
  ], { stdio: 'ignore', windowsHide: true })
  let browserError
  browser.on('error', (error) => { browserError = error })
  const port = await until(async () => {
    if (browserError) throw browserError
    return (await readFile(join(profile, 'DevToolsActivePort'), 'utf8').catch(() => '')).split('\n')[0]
  }, 'Chrome debugging endpoint did not start')
  const tab = await until(async () => {
    const pages = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json()
    return pages.find((page) => page.type === 'page' && page.url.includes('127.0.0.1:'))
  }, 'Terminal page unavailable')
  socket = new WebSocket(tab.webSocketDebuggerUrl)
  await Promise.race([
    new Promise((resolve, reject) => {
      socket.addEventListener('open', resolve, { once: true })
      socket.addEventListener('error', reject, { once: true })
    }),
    delay(5000, undefined, { ref: false }).then(() => { throw new Error('Chrome WebSocket timed out') }),
  ])
  const waiting = new Map()
  const exceptions = []
  let sequence = 0
  socket.addEventListener('message', ({ data }) => {
    const result = JSON.parse(data)
    if (result.method === 'Runtime.exceptionThrown') {
      exceptions.push(result.params.exceptionDetails.exception?.description ?? result.params.exceptionDetails.text)
    }
    const pending = waiting.get(result.id)
    if (pending) {
      waiting.delete(result.id)
      clearTimeout(pending.timer)
      if (result.error) pending.reject(new Error(result.error.message))
      else pending.resolve(result.result)
    }
  })
  function call(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = ++sequence
      const timer = setTimeout(() => { waiting.delete(id); reject(new Error(method + ' timed out')) }, 3000)
      waiting.set(id, { resolve, reject, timer })
      socket.send(JSON.stringify({ id, method, params }))
    })
  }
  async function evaluate(expression) {
    const { result, exceptionDetails } = await call('Runtime.evaluate', { expression, returnByValue: true })
    assert(!exceptionDetails, exceptionDetails?.text)
    return result.value
  }
  await call('Page.enable')
  const viewport = (width) => call('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false })
  await viewport(1440)
  await call('Page.addScriptToEvaluateOnNewDocument', {
    source: `window.smokeSockets = []; window.WebSocket = class extends window.WebSocket {
      constructor(...args) { super(...args); window.smokeSockets.push(this) }
    }`,
  })
  await call('Runtime.enable')
  await call('Page.reload')
  await until(() => evaluate("document.querySelector('.connection.online') && document.querySelectorAll('.market-option').length > 20"), 'Live Testnet markets failed to render')
  await until(() => evaluate("document.querySelectorAll('.tape-row').length > 10 && !document.querySelector('.chart-empty') && !!document.querySelector('.chart-root canvas')"), 'Initial order book or chart failed to render')
  await evaluate("document.querySelector('.locale').click()")
  assert.equal(await evaluate('document.documentElement.lang'), 'en')
  await evaluate("document.querySelectorAll('.chart-tabs button')[1].click()")
  await until(() => evaluate("!!document.querySelector('.depth-plot svg')"), 'Depth chart failed to render')
  await evaluate("document.querySelectorAll('.chart-tabs button')[0].click(); [...document.querySelectorAll('.market-option')].find((item) => item.textContent.trim().startsWith('ETH /')).click()")
  await until(() => evaluate("document.querySelector('.ticker-symbol h1')?.textContent.includes('ETH') && !document.querySelector('.chart-empty')"), 'Asset switch failed')
  await evaluate("const select = document.querySelector('.intervals select'); select.value = '1h'; select.dispatchEvent(new Event('change', { bubbles: true }))")
  await until(() => evaluate("document.querySelector('.intervals select')?.value === '1h' && !document.querySelector('.chart-empty')"), 'Interval switch failed')
  assert.equal(await evaluate('window.smokeSockets.length'), 1)
  await evaluate("window.smokeSockets[0].close(4000, 'test reconnect')")
  await until(() => evaluate("window.smokeSockets.length >= 2 && document.querySelector('.connection.online') && document.querySelectorAll('.tape-row').length > 10"),
    'WebSocket reconnection failed')
  for (const width of [1440, 1024, 390]) {
    await viewport(width)
    await until(() => evaluate("window.innerWidth === " + width + " && document.documentElement.scrollWidth <= window.innerWidth"),
      'Horizontal page overflow at ' + width)
  }
  await evaluate("document.querySelector('.wallet-trigger').click()")
  assert.equal(await evaluate("document.querySelector('.wallet-dialog').open"), true)
  assert.deepEqual(exceptions, [])
  console.log('Chrome: live Testnet chart and book, depth, switches, reconnect, responsive widths, language and wallet dialog')
} finally {
  socket?.close()
  server.close()
  if (browser && browser.exitCode === null) {
    const exited = once(browser, 'exit').catch(() => {})
    browser.kill()
    await Promise.race([exited, delay(3000)])
  }
  const location = await realpath(profile).catch(() => undefined)
  if (location && dirname(location) === temp && location === profile) {
    await rm(location, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  }
}
