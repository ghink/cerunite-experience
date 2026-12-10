import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { CeruniteAPI } from '@cerunite/sdk/api'
import {
  childLayerOrder,
  declaredDirectlyInLayer,
  classRulesOutsideLayers,
} from './style-layers.mjs'

import { staticAccountRoutes } from './static-routes.mjs'

/** 验证生成的 API 来源是否符合选定的部署模式 */
function validAPIBase(html, mode) {
  const match = html.match(/\bapiBase:\s*("(?:[^"\\]|\\.)*")/)
  if (!match) return false
  try {
    const value = JSON.parse(match[1])
    if (mode === 'template') return value === '__CERUNITE_API_ORIGIN__'
    const address = new URL(value)
    const hostname = address.hostname
    if (value !== address.origin && value !== address.origin + '/') return false

    if (mode === 'local') {
      if (address.protocol !== 'http:') return false
      new CeruniteAPI({ baseURL: value, allowLocalHTTP: true })
      return true
    }
    return (
      address.protocol === 'https:' &&
      hostname !== 'localhost' &&
      !hostname.endsWith('.localhost') &&
      !hostname.startsWith('127.') &&
      hostname !== '[::1]' &&
      hostname !== '0.0.0.0'
    )
  } catch {
    return false
  }
}

/** 验证未知地址是否收到带有 404 状态的应用外壳 */
function verifyUnmatchedShell(app, output) {
  const shell = new URL('public/404.html', output)
  assert(existsSync(shell), `${app}: missing shell for unmatched addresses`)
  const html = readFileSync(shell, 'utf8')
  assert(html.includes('<div id="__nuxt"></div>'), `${app}: unmatched shell must be static`)
  assert(html.includes('src="/theme-init.js"'), `${app}: unmatched shell must apply the theme`)

  // 该应用程序由 shell 运行，因此它需要与任何页面相同的框架和缓存规则
  const server = readFileSync(new URL('../Caddyfile', import.meta.url), 'utf8')
  const fallback = server.match(/handle_errors 404 \{([^}]*)\}/)?.[1] ?? ''
  assert.match(
    fallback,
    /rewrite \* \/404\.html\s+file_server/,
    `${app}: the server must answer unknown addresses with the unmatched shell`,
  )
  assert.match(
    fallback,
    /import document_headers/,
    `${app}: the unmatched shell must not be framed`,
  )
  assert.match(
    fallback,
    /Cache-Control "no-cache"/,
    `${app}: the unmatched shell must not be cached`,
  )
  assert.match(server, /\(document_headers\) \{[^}]*X-Frame-Options DENY/, `${app}: framing rule`)
  assert.doesNotMatch(server, /try_files/, `${app}: unknown addresses must keep their 404 status`)
}

/** 验证生成的组件类在排名上低于 Tailwind 工具集 */
function verifyStyleLayers(app, output) {
  const directory = new URL('public/_nuxt/', output)
  const entry = readdirSync(directory).find((name) => /^entry\..*\.css$/.test(name))
  assert(entry, `${app}: missing entry stylesheet`)
  const css = readFileSync(new URL(entry, directory), 'utf8')

  assert.deepEqual(classRulesOutsideLayers(css), [], `${app}: component classes must be layered`)
  assert.deepEqual(
    childLayerOrder(css, 'utilities'),
    ['daisyui', 'elements', 'components'],
    `${app}: first-party layers must follow daisyUI inside the utilities layer`,
  )
  for (const utility of ['.text-error', '.border-primary', '.font-normal']) {
    assert(
      declaredDirectlyInLayer(css, 'utilities', utility),
      `${app}: ${utility} must rank above component layers`,
    )
  }
}

const mode = process.argv.includes('--template')
  ? 'template'
  : process.argv.includes('--local')
    ? 'local'
    : 'production'
for (const [app, paths] of [['account', staticAccountRoutes()]]) {
  const output = new URL(`../apps/${app}/.output/`, import.meta.url)
  assert(!existsSync(new URL('server/', output)), `${app}: a server bundle must never be deployed`)
  for (const route of paths) {
    const htmlPath = new URL(`public${route === '/' ? '/' : `${route}/`}index.html`, output)
    assert(existsSync(htmlPath), `${app}: missing static route ${route || '/'}`)
    const html = readFileSync(htmlPath, 'utf8')
    assert(validAPIBase(html, mode), `${app}${route}: invalid API origin for ${mode} generation`)
    assert(html.includes('data-ssr="false"'), `${app}/${route}: SSR must stay disabled`)
    assert(html.includes('<div id="__nuxt"></div>'), `${app}/${route}: expected a static SPA shell`)
    assert(html.includes('class="bootstrap-spinner"'), `${app}/${route}: missing startup loader`)
    const themeScript = html.match(/<script\b[^>]*src="\/theme-init\.js"[^>]*>/)?.[0]
    assert(
      themeScript && !/\b(?:defer|async)\b/.test(themeScript),
      `${app}/${route}: theme must apply before first paint`,
    )
    assert(
      html.indexOf(themeScript) < html.indexOf('<link rel="stylesheet"'),
      `${app}/${route}: theme must precede styles`,
    )
    assert(
      existsSync(new URL('public/theme-init.js', output)),
      `${app}: missing appearance initialiser`,
    )
    for (const content of ['欢迎回来', 'Cerunite 壹枢', 'brand_name', 'brand_logo_url']) {
      assert(
        !html.includes(content),
        `${app}/${route}: business content must come from client JSON`,
      )
    }
  }
  verifyStyleLayers(app, output)
  verifyUnmatchedShell(app, output)
  console.log(`${app}: ${paths.length} static routes verified at ${fileURLToPath(output)}`)
}
