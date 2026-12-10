import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const apiOrigin = 'http://localhost:8080'
const regressions = ['scripts/browser-interactions.mjs', 'scripts/configuration-browser.mjs']
const browsers = [
  process.env.CERUNITE_BROWSER_BINARY,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
]

/** 请求系统当前有一个空闲的回环端口 */
function freePort() {
  return new Promise((resolve, reject) => {
    const probe = createServer()
    probe.once('error', reject)
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address()
      probe.close(() => resolve(port))
    })
  })
}

/** 以自身组的领导者身份启动一个进程，使得它所启动的进程也能以它作为结束者 */
function start(command, args, environment = {}) {
  const child = spawn(command, args, {
    cwd: root,
    env: { ...process.env, ...environment },
    detached: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  const output = []
  child.stdout.on('data', (chunk) => output.push(chunk))
  child.stderr.on('data', (chunk) => output.push(chunk))
  return { child, output }
}

/** 结束一个进程以及它启动的其它进程 */
function stop(running) {
  if (!running || running.child.exitCode !== null) return

  try {
    process.kill(-running.child.pid, 'SIGTERM')
  } catch {
    // 该小组在检查点和信号之间结束了
  }
}

/** 等待一个地址做出回应，并报告它是否做出了回应，如果没做出回应，则打印出该过程在失败时的输出内容 */
async function ready(address, running) {
  for (let attempt = 0; attempt < 120; attempt++) {
    const answered = await fetch(address).then(
      () => true,
      () => false,
    )
    if (answered) return true
    if (running.child.exitCode !== null) break
    await new Promise((resolve) => setTimeout(resolve, 1000))
  }

  process.stderr.write(Buffer.concat(running.output).toString().slice(-4000))
  return false
}

/** 在空闲端口上启动账号应用的开发服务器 */
async function startApplication() {
  const port = await freePort()
  const args = ['--filter', '@cerunite/account', 'exec', 'nuxt', 'dev', '--host', '127.0.0.1']
  const running = start('pnpm', [...args, '--port', String(port)], {
    NUXT_PUBLIC_API_BASE: apiOrigin,
  })
  const address = `http://127.0.0.1:${port}`
  const problem = (await ready(address, running)) ? '' : 'the application did not start'
  return { running, address, problem }
}

/** 启动一个无头浏览器，配置一个空的配置文件和一个调试端口 */
async function startBrowser() {
  const binary = browsers.find((candidate) => candidate && existsSync(candidate))
  if (!binary) return { problem: 'no Chrome or Chromium was found; set CERUNITE_BROWSER_BINARY' }
  const port = await freePort()
  const profile = await mkdtemp(join(tmpdir(), 'cerunite-browser-'))
  const flags = ['--headless=new', '--no-first-run', '--no-default-browser-check', '--disable-gpu']
  const extra = (process.env.CERUNITE_BROWSER_FLAGS ?? '').split(' ').filter(Boolean)
  const session = [`--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, 'about:blank']
  const running = start(binary, [...flags, ...extra, ...session])
  const address = `http://127.0.0.1:${port}`
  const problem = (await ready(`${address}/json`, running)) ? '' : 'the browser did not start'
  return { running, address, profile, problem }
}

/** 关闭浏览器并删除其配置文件 */
async function closeBrowser(browser) {
  stop(browser.running)
  if (!browser.profile) return
  await rm(browser.profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
}

/** 在新的浏览器中针对应用进行回归测试，并报告是否通过 */
async function run(script, application) {
  const browser = await startBrowser()

  try {
    if (browser.problem) {
      process.stdout.write(`failed  ${script}: ${browser.problem}\n`)
      return false
    }

    const environment = {
      CERUNITE_BROWSER_APP: application,
      CERUNITE_BROWSER_DEBUGGER: browser.address,
      CERUNITE_BROWSER_API: apiOrigin,
    }
    const { child, output } = start(process.execPath, [script], environment)
    const code = await new Promise((resolve) => child.once('exit', resolve))
    const text = Buffer.concat(output).toString()
    process.stdout.write(code === 0 ? `passed  ${script}\n` : `failed  ${script}\n${text}\n`)
    return code === 0
  } finally {
    await closeBrowser(browser)
  }
}

/** 在每个真实浏览器上运行一次回归测试，针对一个开发服务器，并结束其开始的工作 */
async function main() {
  let application

  try {
    application = await startApplication()
    let passed = !application.problem
    if (application.problem) process.stdout.write(`failed: ${application.problem}\n`)
    else
      for (const script of regressions) passed = (await run(script, application.address)) && passed
    process.exitCode = passed ? 0 : 1
  } finally {
    stop(application?.running)
  }
}

await main()
