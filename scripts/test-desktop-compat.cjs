// Read-only compatibility probe against the installed Desktop runtime.
// Electron's Node mode can load its own app.asar modules; no user profile is started.
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const { pathToFileURL } = require('node:url')
const { spawnSync } = require('node:child_process')
const rootDir = path.resolve(__dirname, '..')
const executable = process.env.DSH_DESKTOP_EXE || path.join(process.env.LOCALAPPDATA || '', 'Programs/DeepSeek Harness/DeepSeek Harness.exe')
const runtimeRoot = process.env.DSH_INSTALL_ROOT || path.join(path.dirname(executable), 'resources/app.asar/dsh')
if (!process.versions.electron && runtimeRoot.includes('app.asar')) {
  const result = spawnSync(executable, [__filename], { cwd: rootDir, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, stdio: 'inherit', windowsHide: true, timeout: 60000 })
  if (result.error) console.error(result.error)
  process.exit(result.status ?? 1)
}
const pkgDir = name => path.join(runtimeRoot, 'node_modules/@deepseek-ai', name)
const load = name => import(pathToFileURL(path.join(pkgDir(name), 'lib/index.js')).href)
const check = (label, value) => { assert.ok(value, label); fs.writeSync(1, 'PASS | ' + label + '\n') }
;(async () => {
  const [boot, cordis, protocol, timer] = await Promise.all(['dsh-app-boot', 'cordis', 'dsh-typert-protocol', 'cordis-plugin-timer'].map(load))
  const runtimeVersion = boot.getDshRuntimeVersion()
  fs.writeSync(1, 'Desktop ' + runtimeVersion + '\n')
  for (const name of ['dsh-typert-protocol', 'dsh-client-ui-primitives']) {
    check(name + ' matches Desktop', JSON.parse(fs.readFileSync(path.join(pkgDir(name), 'package.json'))).version === runtimeVersion)
  }
  const { buildBundle } = await import('../build/build-bundle.mjs')
  const { makeSourceLoader } = await import('../build/source-loader.mjs')
  const rootManifest = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json')))
  const metadata = boot.readPluginMeta('dsh-flowglass', pathToFileURL(path.join(rootDir, 'package.json')).href)
  check('Desktop reads bilingual plugin descriptions through exported locale resources',
    !metadata.error && metadata.description.en.startsWith('Visualize') && metadata.description.zh.startsWith('可视化'))
  const detail = await load('dsh-plugin-detail')
  for (const language of ['en', 'zh']) {
    const document = await detail.readPackageDocument(detail.localFiles(rootDir, 'fixture'), '', detail.languageChain(language), 1024 * 1024)
    check('Desktop selects localized plugin detail: ' + language, document.path === 'docs/plugin.' + language + '.md' && document.origin === 'locale')
  }
  const built = buildBundle(makeSourceLoader(pathToFileURL(rootDir + path.sep)), { features: ['flow'], version: rootManifest.version })
  check('native bundle builds', built.ok)
  const manifest = JSON.parse(built.files.get('package.json'))
  const toolboxManifest = JSON.parse(fs.readFileSync(path.join(rootDir, 'dynamic-toolbox/package.json')))
  check('Desktop accepts the complete Toolbox manifest without exemptions', !boot.evaluatePluginCompatibility(toolboxManifest, {}, runtimeVersion))
  const modelTools = await load('dsh-tools')
  check('Desktop supplies the Toolbox model tool factory', typeof modelTools.defineTool === 'function')
  check('Desktop accepts generated and repository manifests without exemptions',
    !boot.evaluatePluginCompatibility(manifest, {}, runtimeVersion) && !boot.evaluatePluginCompatibility(rootManifest, {}, runtimeVersion))
  const bundledManifest = JSON.parse(fs.readFileSync(path.join(rootDir, 'flowglass/package.json')))
  for (const pkg of [rootManifest, bundledManifest, manifest, toolboxManifest]) {
    for (const version of [runtimeVersion, '0.0.0-alpha.1', '0.1.4', '0.1.5-rc.1', '0.4.0-rc.1', '1.0.0']) {
      assert.equal(boot.evaluatePluginCompatibility(pkg, {}, version), undefined, pkg.name + ' on ' + version)
    }
  }
  const ctx = new cordis.Context()
  ctx.provide('sessionQuery', { async readSession(id) { return { session: { id, cwd: rootDir }, events: [] } }, async listSessions() { return [] } })
  ctx.provide('fs', {})
  ctx.provide('sessions', { get() { return undefined } })
  await ctx.plugin(timer.TimerService)
  try {
    const hostSource = built.files.get('lib/index.js').replace(/^import .*$/gm, '').replace(/^export /gm, '')
    const host = await new Function('TypertRemoteService', 'Remote', 'return (async () => {\n' + hostSource + '\nreturn { name, inject, apply }\n})()')(protocol.TypertRemoteService, protocol.Remote)
    for (const key of host.inject) check('Desktop supplies Host dependency ' + key, ctx.get(key))
    const fiber = await ctx.plugin(host)
    check('Host activated by Cordis', fiber.committed && host.inject.every(key => key in fiber.committed))
    const profile = JSON.parse(built.files.get('BUILDINFO.json')).profile
    const remote = ctx.get(profile.remoteService)
    check('real Cordis/Typert registers all four Remote methods', protocol.remoteMethods(remote).length === 4)
    for (let i = 0; i < 100 && !remote.tools({}).tools.length; i++) await new Promise(resolve => setTimeout(resolve, 10))
    check('Flow registers through real TimerService', remote.tools({}).tools.some(tool => tool.id === 'flow'))
    const response = await remote.panel({ tool: 'flow', session: 'compat-fixture', action: '', fields: {}, state: null })
    check('real Desktop Host renders synthetic session HTML', response.ok && response.html.includes('data-flow'))
    const contribution = await import('data:text/javascript;base64,' + Buffer.from(built.files.get('lib/remote.js')).toString('base64'))
    check('Remote descriptor codecs accept the actual panel response', contribution.default.descriptors.find(d => d.method === 'panel').result.create().parse(response) === response)
  } finally { await ctx.fiber.dispose() }
  const client = name => fs.readFileSync(path.join(pkgDir(name), 'lib/client.js'), 'utf8')
  const primitives = client('dsh-client-ui-primitives')
  check('Desktop Client exports required Markdown and settings components', ['MarkdownText', 'Button', 'Input', 'Switch'].every(name => primitives.includes('exports.' + name + '=')))
  const sidebar = client('dsh-client-ui-sidebar-right')
  check('Desktop retains sidebar registry, controller and guide/body slots', ['sidebarRightTabs', 'sidebarRight', 'sidebar.right.pane.tab', 'sidebar.right.tab.guide', 'openTab'].every(name => sidebar.includes(name)))
  const sessions = client('dsh-api-session-controller')
  check('Desktop retains reference retention and event-window APIs', ['retain(', 'using(', 'eventSource', 'settleAssistant', 'binding('].every(name => sessions.includes(name)))
  fs.writeSync(1, 'Desktop compatibility probe passed. Host uses real runtime modules; session data is synthetic. Client exports are inspected, not a live UI acceptance test.\n')
})().catch(error => { console.error(error); process.exitCode = 1 })
