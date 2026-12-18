// Exercise the bundled runtime and real async Host, not a duplicate translator.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const acorn = require('acorn')
const root = path.resolve(__dirname, '..')
const read = file => fs.readFileSync(path.join(root, file), 'utf8')
const check = (name, test) => { assert.ok(test, name); console.log('PASS | ' + name) }
const api = new Function(read('shared/i18n.js') + '; return TOOLBOX_I18N')()
const zh = JSON.parse(read('locales/zh.json'))
const en = JSON.parse(read('locales/en.json'))
const params = text => [...text.matchAll(/\{\{(\w+)\}\}/g)].map(match => match[1]).sort()

;(async () => {
  assert.deepEqual(Object.keys(en).sort(), Object.keys(zh).sort())
  for (const key of Object.keys(zh)) {
    assert.equal(typeof zh[key], 'string', key)
    assert.equal(typeof en[key], 'string', key)
    assert.deepEqual(params(en[key]), params(zh[key]), 'matching interpolation parameters: ' + key)
    const values = Object.fromEntries(params(zh[key]).map(name => [name, 'fixture-value']))
    for (const [lang, dictionary] of [['zh', zh], ['en', en]]) {
      assert.equal(api.translator(lang)(key, values), dictionary[key].replace(/\{\{\w+\}\}/g, 'fixture-value'), 'generated dictionary drift: ' + lang + '/' + key)
    }
  }
  check('locale files have matching keys/parameters and match the bundled runtime', true)
  let calls = 0
  for (const file of ['plugins/toolbox/client.js', 'plugins/toolbox/flow-stable.js', 'plugins/flow/tool.js']) {
    const tree = acorn.parse(read(file), { ecmaVersion: 'latest', allowReturnOutsideFunction: true })
    const walk = node => {
      if (!node || typeof node !== 'object') return
      if (node.type === 'CallExpression' && node.callee.name === 'i18nText' && node.arguments[0].type === 'Literal') {
        assert.ok(Object.hasOwn(zh, node.arguments[0].value), file + ': ' + node.arguments[0].value)
        calls++
      }
      for (const value of Object.values(node)) {
        if (Array.isArray(value)) value.forEach(walk)
        else if (value && typeof value === 'object') walk(value)
      }
    }
    walk(tree)
    assert.doesNotMatch(read(file), /\b(?:TB_T|FLOW_T|FLOW_UI_LANG)\b/)
  }
  check('all literal translation keys exist; no inline bilingual helpers remain', calls > 900)
  for (const lang of ['en', 'en-US', 'en-GB', 'EN-au']) assert.equal(api.browserLanguage({ language: lang }), 'en')
  for (const lang of ['zh', 'zh-CN', 'zh-TW', 'fr-FR', '', undefined, 'english']) assert.equal(api.browserLanguage({ language: lang }), 'zh')
  assert.equal(api.browserLanguage({ get language() { throw new Error('unavailable') } }), 'zh')
  check('browser English variants select English; other/missing languages fall back to Chinese', true)
  let active = 'en', injection
  const listeners = new Set(), cleanups = []
  const locale = { getSnapshot: () => ({ active }), subscribe: fn => { listeners.add(fn); return () => listeners.delete(fn) } }
  const ctxLanguage = { get: () => locale, inject: (_names, fn) => { injection = fn }, effect: fn => cleanups.push(fn()) }
  const clientLanguage = api.createClientLanguage(ctxLanguage, { language: 'zh-CN' }, null)
  assert.equal(clientLanguage.getSnapshot(), 'en')
  injection(ctxLanguage)
  assert.equal(listeners.size, 1)
  active = 'zh'; listeners.forEach(fn => fn())
  assert.equal(clientLanguage.getSnapshot(), 'zh')
  clientLanguage.dispose(); cleanups.forEach(fn => fn()); injection(ctxLanguage)
  assert.equal(listeners.size, 0)
  const fallback = api.createClientLanguage({ get() {} }, { language: 'zh' }, { documentElement: { lang: 'en' } })
  assert.equal(fallback.getSnapshot(), 'en'); fallback.dispose()
  check('host locale overrides browser, reacts to changes and releases subscriptions', true)
  assert.equal(api.translator('fr-FR')('ui.copyCode'), zh['ui.copyCode'])
  assert.equal(api.translator('en')('ui.copyCode'), en['ui.copyCode'])
  assert.equal(api.translator('zh')('ui.copyCode'), zh['ui.copyCode'])
  const payload = '<tag>{{total}} $t(ui.copyCode)</tag>'
  assert.equal(api.translator('en')('status.runningCount', { total: payload }), payload + ' running')
  check('fixed translators preserve language and do not recursively translate interpolated content', true)

  const events = [{ seq: 1, time: 1000, type: 'assistant/message', data: { turn: 1, step: 1, message: { content: [] }, stream: [] } }]
  const log = { events, count: 1, changed: false }
  const registry = new Function(read('shared/runtime.js') + '\n' + read('shared/registry.js') + '; return makeToolboxRegistry()')()
  registry.attach(root)
  const ctx = {
    __i18nProjection: {},
    get(name) {
      if (name === 'toolboxRegistry') return registry
      if (name === 'sessionQuery') return {
        async readSession(id) {
          await new Promise(resolve => setImmediate(resolve))
          return { session: { id, title: 'Untranslated user title' }, events }
        },
      }
      return undefined
    },
    on() {}, effect() {}, interval(fn) { try { fn() } catch {} return () => {} }, timeout() { return () => {} },
  }
  const flow = read('plugins/flow/tool.js').replace('    const nodeKeyOf =',
    '    ctx.__i18nProjection[lang] = projectFlowItems\n    const nodeKeyOf =')
  const source = ['shared/i18n.js', 'shared/runtime.js', 'shared/host.js'].map(read).join('\n') + '\n' + flow
  const plugin = await new Function('ctx', 'harness', 'return (async () => {\n' + source + '\n})()')(ctx, undefined)
  await plugin.apply(ctx)
  const request = lang => registry.panel(root, { tool: 'flow', action: '', fields: {}, state: null, session: 'same-session', lang })
  for (const order of [['en', 'zh'], ['zh', 'en']]) {
    const responses = await Promise.all(order.map(request))
    responses.forEach((response, i) => {
      assert.equal(response.ok, true, response.error)
      assert.ok(response.html.includes('aria-current="page">' + (order[i] === 'en' ? 'Current session' : '当前会话')))
      assert.ok(response.html.includes('Untranslated user title'))
    })
  }
  check('real registry forwards language; overlapping Host requests keep their own locale', true)
  const cachedZh = ctx.__i18nProjection.zh('cached', log, null, null)
  const cachedEn = ctx.__i18nProjection.en('cached', log, null, null)
  assert.equal(cachedZh[0].preview, '（工具调用）')
  assert.equal(cachedEn[0].preview, '(tool call)')
  assert.equal(ctx.__i18nProjection.zh('cached', log, null, null)[0].preview, '（工具调用）')
  check('durable projection cache is isolated between languages, including cache hits', true)
  const missing = await request(undefined)
  assert.ok(missing.html.includes('aria-current="page">当前会话'))
  check('older clients that omit lang retain Chinese output', true)
})().catch(error => { console.error(error); process.exitCode = 1 })
