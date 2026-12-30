// ===== 流镜 · DSH 原生静态 Host（构建生成，勿手改） =====
import { TypertRemoteService, Remote } from '@deepseek-ai/dsh-typert-protocol'


export const name = "dsh-flowglass"
export const inject = ["fs","sessionQuery","std:timer"]

const TOOLBOX_RUNTIME_OVERRIDES = {
  "mode": "static-bundle",
  "bundleId": "flow",
  "displayName": "流镜",
  "registryService": "toolboxRegistryFlow",
  "artifactService": "toolboxArtifactsFlow",
  "remoteService": "toolboxNativeFlow",
  "remoteNamespace": "toolboxNativeFlow",
  "rpcPrefix": "toolbox.flow",
  "storagePrefix": "dsh.toolbox.flow",
  "eventPrefix": "tb-flow",
  "slotPrefix": "toolbox-flow",
  "domId": "flow",
  "hostIdPrefix": "toolbox-host-flow",
  "dataDir": ".dsh-dynamic-toolbox",
  "capabilities": {
    "diskReload": false,
    "rebuildFromDisk": false,
    "pluginDefaults": false,
    "pluginRestart": false,
    "aiUsage": false,
    "managePlugins": false
  }
}
// ===== shared/runtime.js：两种模式共同的运行配置与命名辅助 =====
// 纯 JS：不访问 Node API、不依赖 Host/Client 专属全局，可拼接到 Host 与 Client payload。
// 动态模式：只拼接本文件（无 TOOLBOX_RUNTIME_OVERRIDES）→ 全部动态默认值，与历史行为一致。
  // 原生静态模式：构建器在本文件之前拼接 `const TOOLBOX_RUNTIME_OVERRIDES = {...}` JSON 字面量。
// 配置不走 globalThis/window/process.env（多 bundle 同进程会互相覆盖、批准包必须可审计、
// 全局变量会让 payload 内容哈希不能代表真实行为）——业务实现只读本文件定义的 TOOLBOX_RUNTIME。
const TOOLBOX_RUNTIME = (() => {
  const o = (typeof TOOLBOX_RUNTIME_OVERRIDES !== 'undefined' && TOOLBOX_RUNTIME_OVERRIDES) || {}
  const mode = o.mode || 'dynamic-dev'
  const bundleId = o.bundleId || 'dynamic'
  const rpcPrefix = o.rpcPrefix || 'toolbox'
  const storagePrefix = o.storagePrefix || 'dsh.toolbox'
  const eventPrefix = o.eventPrefix || 'tb'
  const slotPrefix = o.slotPrefix || 'toolbox'
  return Object.freeze({
    mode, // 'dynamic-dev' | 'static-bundle'
    bundleId, // 动态模式恒为 'dynamic'；静态安装包为 bundleId（如 'flow-plus'）
    displayName: o.displayName || '工具箱',
    registryService: o.registryService || 'toolboxRegistry',
    artifactService: o.artifactService || null,
    remoteService: o.remoteService || null,
    remoteNamespace: o.remoteNamespace || null,
    rpcPrefix, // 动态 'toolbox'；编译 'toolbox.<bundleId>' → rpc('tools') = '<prefix>/tools'
    storagePrefix, // 动态 'dsh.toolbox'；编译 'dsh.toolbox.<bundleId>'
    eventPrefix, // 动态 'tb'；编译 'tb-<bundleId>' → event('session-changed')
    slotPrefix, // 动态 'toolbox'；编译 'toolbox-<bundleId>' → slot('entry') / slot('drawer')
    domId: o.domId || 'dynamic', // DOM marker 命名值；动态恒 'dynamic'
    hostIdPrefix: o.hostIdPrefix || 'toolbox-host',
    dataDir: o.dataDir || '.dsh-dynamic-toolbox',
    capabilities: Object.freeze(Object.assign({
      diskReload: mode === 'dynamic-dev',
      rebuildFromDisk: mode === 'dynamic-dev',
      pluginDefaults: true,
      pluginRestart: true,
      aiUsage: true,
      managePlugins: true,
    }, o.capabilities || {})),
    // ---- 命名辅助（前缀已由构建器归一化，拼接即得最终名）----
    rpc: (suffix) => rpcPrefix + '/' + suffix,
    // Flowglass uses the same defaults and validation on both sides of the panel RPC.
    flowAuditRules(raw) {
      const levels = {
        credentials: 'high', policy: 'high', network: 'watch', pipe: 'danger', encoded: 'high', upload: 'danger',
        archive: 'watch', encrypted: 'high', transform: 'watch', blob: 'high', secret: 'danger', chain: 'danger',
      }
      if (raw == null) return Object.keys(levels).map(kind => ({ kind, level: levels[kind], enabled: true }))
      const rows = typeof raw === 'string' ? JSON.parse(raw) : raw
      if (!Array.isArray(rows) || rows.length > 30) throw new Error('audit.invalid')
      return rows.map(row => {
        if (!row || !['watch', 'high', 'danger'].includes(row.level)) throw new Error('audit.invalid')
        const { kind, level } = row
        const rule = { kind, level, enabled: row.enabled !== false }
        if (typeof kind === 'string' && Object.hasOwn(levels, kind)) return rule
        if (kind !== 'custom' || typeof row.name !== 'string' || typeof row.keyword !== 'string' ||
            !row.name.trim() || !row.keyword.trim() || row.name.length > 60 || row.keyword.length > 128) throw new Error('audit.invalid')
        return { ...rule, name: row.name.trim(), keyword: row.keyword.trim() }
      })
    },
    storageKey: (suffix) => storagePrefix + '.' + suffix,
    event: (suffix) => eventPrefix + '-' + suffix,
    slot: (name) => slotPrefix + '-' + name,
    // DOM 标记值：动态默认保持历史值（mounted="1"、entry=""），编译模式用 bundleId 区分多 bundle
    domValue: () => (bundleId === 'dynamic' ? '' : bundleId),
    domMountedValue: () => (bundleId === 'dynamic' ? '1' : bundleId),
    logTag: () => (bundleId === 'dynamic' ? '[toolbox]' : '[toolbox:' + bundleId + ']'),
  })
})()


// 静态注册表：feature 只挂载一次，handler 每次调用接收当前 root/session，适用于任意工作区。
const makeStaticRegistry = () => {
  const entries = new Map()
  return {
    register(desc, handler) {
      if (!desc || typeof desc.id !== 'string' || !desc.id || typeof handler !== 'function') return () => {}
      const entry = { id: desc.id, label: desc.label || desc.id, order: typeof desc.order === 'number' ? desc.order : 0, icon: desc.icon || null, handler }
      entries.set(desc.id, entry)
      return () => { if (entries.get(desc.id) === entry) entries.delete(desc.id) }
    },
    tools() {
      return [...entries.values()].sort((a, b) => a.order - b.order).map((x) => ({ id: x.id, label: x.label, order: x.order, icon: x.icon || null }))
    },
    async panel(root, call) {
      const toolId = call && typeof call.tool === 'string' ? call.tool : ''
      const entry = entries.get(toolId)
      if (!entry) return { ok: false, error: '工具未注册: ' + (toolId || '(空)') }
      try {
        const res = await entry.handler({
          action: call && typeof call.action === 'string' ? call.action : '',
          fields: call && call.fields && typeof call.fields === 'object' ? call.fields : {},
          state: call && call.state || null,
          root: typeof root === 'string' && root ? root : undefined,
          session: call && typeof call.session === 'string' && call.session ? call.session : undefined,
          // 浏览器语言（Flowglass UI 双语）：Client 每次面板请求携带 lang，Host 渲染对应语言
          lang: call && call.lang === 'en' ? 'en' : 'zh',
        })
        if (res && res.ok === false) return { ok: false, error: String(res.error || '工具操作失败') }
        if (!res || typeof res.html !== 'string') return { ok: false, error: '工具返回了无效面板内容' }
        const out = { ok: true, html: res.html, state: res.state == null ? null : res.state }
        if (typeof res.copy === 'string' && res.copy) out.copy = res.copy
        if (res.navigateSession && typeof res.navigateSession === 'object' && typeof res.navigateSession.sessionId === 'string') {
          out.navigateSession = {
            sessionId: res.navigateSession.sessionId,
            ...(typeof res.navigateSession.parentSessionId === 'string' ? { parentSessionId: res.navigateSession.parentSessionId } : {}),
            ...(res.navigateSession.kind === 'subagent' || res.navigateSession.kind === 'session' ? { kind: res.navigateSession.kind } : {}),
          }
        }
        if (res.flowContext && typeof res.flowContext === 'object' && typeof res.flowContext.text === 'string') {
          out.flowContext = {
            text: res.flowContext.text,
            ...(typeof res.flowContext.sourceSessionId === 'string' ? { sourceSessionId: res.flowContext.sourceSessionId } : {}),
            ...(Array.isArray(res.flowContext.seqs) ? { seqs: res.flowContext.seqs.filter((v) => typeof v === 'number') } : {}),
          }
        }
        if (res.zoomRelay && typeof res.zoomRelay.text === 'string' && typeof res.zoomRelay.sourceSessionId === 'string') {
          out.zoomRelay = { text: res.zoomRelay.text, sourceSessionId: res.zoomRelay.sourceSessionId }
        }
        return out
      } catch (error) { return { ok: false, error: String(error && error.message || error) } }
    },
  }
}

// ===== shared-host.js：注入到每个 Host-only 工具包开头的公共辅助（make-payloads.mjs 自动拼接）=====
// HTML 转义（面板内容来自 Host 拼接，转义用户数据防止破坏结构）
const esc = (s) => String(s == null ? '' : s)
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;')

const fmtSize = (n) => {
  if (n == null) return ''
  const b = Number(n)
  if (b < 1024) return b + ' B'
  if (b < 1024 * 1024) return (b / 1024).toFixed(1) + ' KB'
  return (b / (1024 * 1024)).toFixed(1) + ' MB'
}

// 幂等注册到工具箱框架：框架未启动时每 500ms 快重试；注册成功后降为 2000ms 慢心跳
// （注册表实例更换——工具箱插件重启/更新——时自动重注册）；插件停止时自动从注册表移除（Tab 级联消失）
const tryRegisterTool = (ctx, desc, handler) => {
  let off = null
  let regSeen = null
  const once = () => {
    // ctx.get 在服务重 provide 的窗口期可能 throw（isolate key 变化）——必须捕获，
    // 否则一次异常就让 interval 心跳中断，注册再也无法自愈
    let reg
    try { reg = ctx.get(TOOLBOX_RUNTIME.registryService) } catch (e) { return }
    if (!reg || typeof reg.register !== 'function') return
    if (reg === regSeen && off) return
    if (off) { try { off() } catch (e) {} off = null }
    try {
      const d = reg.register({ id: desc.id, label: desc.label, order: desc.order, icon: desc.icon || null }, handler)
      off = () => { try { d() } catch (e) {} }
      regSeen = reg
    } catch (e) {}
  }
  let ivSlow = null
  const ivFast = ctx.interval(() => {
    const had = off
    once()
    if (!had && off && !ivSlow) {
      // 刚注册成功：停快重试，改慢心跳（框架重启导致注册表实例更换时仍能自动挂上）
      try { ivFast() } catch (e) {}
      ivSlow = ctx.interval(once, 2000)
      ctx.effect(() => { if (ivSlow) ivSlow() })
    }
  }, 500)
  ctx.effect(() => ivFast)
  ctx.effect(() => () => { if (off) off() })
}
// ===== end shared-host.js =====

// ===== UTF-8 安全 Base64（纯 JS）=====
// 注意：动态 Host 求值器遮蔽 Node 特有全局（Buffer/process 不可用），base64 必须自带实现。
const B64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
const b64encode = (str) => {
  const s = String(str == null ? '' : str)
  const bytes = []
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    if (c < 0x80) bytes.push(c)
    else if (c < 0x800) bytes.push(0xc0 | (c >> 6), 0x80 | (c & 63))
    else if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) {
      const cp = 0x10000 + ((c - 0xd800) << 10) + (s.charCodeAt(++i) - 0xdc00)
      bytes.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 63), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63))
    } else bytes.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63))
  }
  let out = ''
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i], b = bytes[i + 1], c = bytes[i + 2]
    out += B64_CHARS[a >> 2] + B64_CHARS[((a & 3) << 4) | (b === undefined ? 0 : b >> 4)]
    out += b === undefined ? '=' : B64_CHARS[((b & 15) << 2) | (c === undefined ? 0 : c >> 6)]
    out += c === undefined ? '=' : B64_CHARS[c & 63]
  }
  return out
}
const b64decode = (input) => {
  const s = String(input == null ? '' : input).replace(/[^A-Za-z0-9+/=]/g, '')
  const bytes = []
  for (let i = 0; i < s.length; i += 4) {
    const n0 = B64_CHARS.indexOf(s[i]), n1 = B64_CHARS.indexOf(s[i + 1])
    const n2 = s[i + 2] === '=' || s[i + 2] === undefined ? 0 : B64_CHARS.indexOf(s[i + 2])
    const n3 = s[i + 3] === '=' || s[i + 3] === undefined ? 0 : B64_CHARS.indexOf(s[i + 3])
    const v = (n0 << 18) | (n1 << 12) | (n2 << 6) | n3
    bytes.push((v >> 16) & 255)
    if (s[i + 2] !== '=' && s[i + 2] !== undefined) bytes.push((v >> 8) & 255)
    if (s[i + 3] !== '=' && s[i + 3] !== undefined) bytes.push(v & 255)
  }
  let out = ''
  for (let i = 0; i < bytes.length;) {
    const b = bytes[i]
    if (b < 0x80) { out += String.fromCharCode(b); i += 1 }
    else if (b < 0xe0) { out += String.fromCharCode(((b & 31) << 6) | (bytes[i + 1] & 63)); i += 2 }
    else if (b < 0xf0) { out += String.fromCharCode(((b & 15) << 12) | ((bytes[i + 1] & 63) << 6) | (bytes[i + 2] & 63)); i += 3 }
    else {
      const cp = ((b & 7) << 18) | ((bytes[i + 1] & 63) << 12) | ((bytes[i + 2] & 63) << 6) | (bytes[i + 3] & 63)
      const u = cp - 0x10000
      out += String.fromCharCode(0xd800 + (u >> 10), 0xdc00 + (u & 1023)); i += 4
    }
  }
  return out
}

// ===== 会话日志读取（带缓存；日志只追加 ⇒ count 不变即命中）=====
// 活会话读内存快照（零 IO）；兼容 alpha.2 的 events 与 alpha.4 的
// seq/snapshotEvents；持久化会话增量 readFrom，失败回退全量 readSession。
// 返回 { events, header, count, changed }；changed=false 时上层可复用已构建的模型。
// 用法：const readLog = makeSessionLogReader(ctx, ctx.get('sessionQuery'))
const makeSessionLogReader = (ctx, sq) => {
  let cache = null // { sid, count, events, header }
  return async (sid) => {
    const sessionsSvc = ctx.get('sessions')
    if (sessionsSvc) {
      try {
        const live = sessionsSvc.get(sid)
        // DSH alpha.4 made Session.events private. seq is the log length, so
        // unchanged live sessions avoid materializing another snapshot.
        if (live && typeof live.snapshotEvents === 'function') {
          const seq = typeof live.seq === 'number' && Number.isSafeInteger(live.seq) ? live.seq : null
          if (seq != null && cache && cache.sid === sid && cache.count === seq) {
            return { events: cache.events, header: cache.header, count: cache.count, changed: false }
          }
          const events = live.snapshotEvents()
          if (Array.isArray(events)) {
            const count = events.length
            const hit = cache && cache.sid === sid && cache.count === count
            if (!hit) cache = { sid, count, events, header: live.header }
            return { events: cache.events, header: cache.header, count: cache.count, changed: !hit }
          }
        }
        // DSH alpha.2 compatibility: Session.events was public then.
        if (live && live.events && typeof live.events.length === 'number') {
          const hit = cache && cache.sid === sid && cache.count === live.events.length
          if (!hit) cache = { sid, count: live.events.length, events: live.events, header: live.header }
          return { events: cache.events, header: cache.header, count: cache.count, changed: !hit }
        }
      } catch (e) {}
    }
    const sp2 = ctx.get('sessionPersistence')
    if (sp2 && cache && cache.sid === sid && cache.events) {
      try {
        const inc = await sp2.readFrom(sid, cache.count)
        const add = (inc && inc.events) || []
        if (add.length === 0) return { events: cache.events, header: cache.header, count: cache.count, changed: false }
        cache = { sid, count: cache.count + add.length, events: cache.events.concat(add), header: (inc && inc.meta) || cache.header }
        return { events: cache.events, header: cache.header, count: cache.count, changed: true }
      } catch (e) {}
    }
    let snap
    try { snap = await sq.readSession(sid) }
    catch (error) {
      // Some Harness builds pass the complete fork log to a constructor that
      // expects only the inherited seed. Its public raw-event APIs still read
      // the same logical corpus correctly, without making the session live.
      if (!String(error && error.message || error).includes('seeded session constructor seed must equal its inherited prefix') || typeof sq.listEvents !== 'function' || typeof sq.readEvent !== 'function') throw error
      const records = await sq.listEvents(sid)
      if (!Array.isArray(records) || !records.length) throw error
      const events = []
      let header = null
      for (let offset = 0; offset < records.length; offset += 51) {
        const window = await sq.readEvent({ sessionId: sid, seq: records[offset].seq, before: 0, after: Math.min(50, records.length - offset - 1) })
        if (!window || !Array.isArray(window.events) || window.events.length !== Math.min(51, records.length - offset)) throw error
        for (let i = 0; i < window.events.length; i++) if (window.events[i].seq !== records[offset + i].seq) throw error
        header = window.session
        events.push(...window.events)
      }
      snap = { session: header, events }
    }
    const events = (snap && snap.events) || []
    const header = (snap && snap.session) || null
    const hit = cache && cache.sid === sid && cache.count === events.length
    if (!hit) cache = { sid, count: events.length, events, header }
    return { events: cache.events, header: cache.header, count: cache.count, changed: !hit }
  }
}

// ===== 仓库根发现（clone 部署关键）：工具箱数据/产物一律归属「本仓库根」，而非会话 cwd =====
// 场景：本仓库被 clone 到别的项目根目录下当子目录（如 D:\\other\\dsh-dynamic-toolbox\\），
// DSH 在宿主项目根运行——会话 cwd / workspaceRoot 都是宿主项目，若按会话 cwd 落盘会污染宿主。
// 这里先直下找 plugins.json，找不到再扫一级子目录（plugins.json 在子目录里即为本仓库）。
// 数据目录名由仓库根的 toolbox.config.json 配置（dataDir，默认 .dsh-dynamic-toolbox）。
let _repoCache = null // 进程内缓存（仓库位置运行期不变）
const findRepoRoot = async (ctx) => {
  // 原生安装包适用于任意工作区，不把源码仓库 plugins.json 当部署标记。
  if (typeof TOOLBOX_RUNTIME !== 'undefined' && TOOLBOX_RUNTIME.mode === 'static-bundle') return null
  if (_repoCache) return _repoCache
  const fsService = ctx.get('fs')
  if (!fsService) return null
  const roots = []
  const sp = ctx.get('sandboxPolicy')
  if (sp && typeof sp.workspaceRoot === 'string' && sp.workspaceRoot) roots.push(sp.workspaceRoot)
  const ss = ctx.get('sessions')
  if (ss) { try { for (const s of ss.list()) { const c = s && s.header && s.header.cwd; if (typeof c === 'string' && c && roots.indexOf(c) < 0) roots.push(c) } } catch (e) {} }
  // 命中校验（MiMo M1）：光「存在 plugins.json」不够（无关项目/无关 clone 子目录也可能有），
  // 必须解析出清单且含 id:'toolbox' 条目——这是本仓库的强标记，杜绝误判锁定错误仓库根。
  const hasManifest = async (dir) => {
    try {
      const t = await fsService.resolve('plugins.json', { cwd: dir })
      if (!await fsService.stat(t)) return null
      const parsed = JSON.parse(await fsService.readText(t))
      if (!parsed || !Array.isArray(parsed.plugins)) return null
      if (!parsed.plugins.some((e) => e && e.id === 'toolbox')) return null
      return dir.replace(/[\\/]+$/, '')
    } catch (e) { return null }
  }
  for (const root of roots) {
    const hit = await hasManifest(root)
    if (hit) { _repoCache = hit; return hit }
  }
  for (const root of roots) {
    try {
      const dt = await fsService.resolve('.', { cwd: root })
      const entries = await fsService.listDir(dt)
      for (const ent of entries || []) {
        if (!ent || ent.type !== 'directory' || !ent.name) continue
        if (ent.name.charAt(0) === '.' || ent.name === 'node_modules') continue
        const sub = root.replace(/[\\/]+$/, '') + '/' + ent.name
        const hit = await hasManifest(sub)
        if (hit) { _repoCache = hit; return hit }
      }
    } catch (e) {}
  }
  return null
}
// 数据目录名：读仓库根 toolbox.config.json 的 dataDir（默认 .dsh-dynamic-toolbox）
let _dataDirCache = null
const repoDataDir = async (ctx) => {
  if (_dataDirCache) return _dataDirCache
  let dir = '.dsh-dynamic-toolbox'
  const fsService = ctx.get('fs')
  const repoRoot = await findRepoRoot(ctx)
  if (fsService && repoRoot) {
    try {
      const cf = await fsService.resolve('toolbox.config.json', { cwd: repoRoot })
      if (await fsService.stat(cf)) {
        const cfg = JSON.parse(await fsService.readText(cf))
        if (cfg && typeof cfg.dataDir === 'string' && /^[A-Za-z0-9._-]+$/.test(cfg.dataDir)) dir = cfg.dataDir
      }
    } catch (e) {}
  }
  _dataDirCache = dir
  return dir
}

// ===== 工作区记录持久化（<仓库根>/<dataDir>/<file>，纯 JSON）=====
// 约定：凡持有「记录/历史」的工具一律落盘仓库根（clone 部署时也不污染宿主项目），面板 state 只做镜像。
// 写策略：有会话按会话 resolve（cwd 即可写边界）；无会话显式 workspace-write@仓库根 ——
// 绝不回落部署默认策略（其可写根是宿主进程 cwd，写工作区会被 FS_SANDBOX_DENIED 拒绝）。
const storePolicy = (ctx, wsRoot, session) => {
  const sp = ctx.get('sandboxPolicy')
  if (sp && session) return sp.resolve({ session })
  return { mode: 'workspace-write', workspaceRoot: wsRoot }
}
const ensureStoreDir = async (ctx, wsRoot) => {
  const subprocess = ctx.get('subprocess')
  if (!subprocess || !wsRoot) return
  try {
    const handle = subprocess.spawn({
      argv: ['node', '-e', "require('fs').mkdirSync(process.argv[1], { recursive: true })", await repoDataDir(ctx)],
      cwd: wsRoot,
      stdio: { stdin: 'ignore', stdout: { maxBytes: 1024 }, stderr: { maxBytes: 1024 } },
      graceMs: 15000,
    })
    await handle.done
  } catch (e) {}
}
// 数据落盘根：优先仓库根（findRepoRoot），其次调用方给的 wsRoot（向后兼容/兜底）
const storeBase = async (ctx, wsRoot) => {
  const repo = await findRepoRoot(ctx)
  return repo || wsRoot
}
// 数据目录名映射：rel 里的 .dsh-dynamic-toolbox 前缀换成配置的 dataDir（支持自定义目录名）
const mapDataRel = async (ctx, rel) => {
  const dir = await repoDataDir(ctx)
  if (dir === '.dsh-dynamic-toolbox') return rel
  return String(rel).replace(/^\.dsh-dynamic-toolbox/, dir)
}
const readJsonStore = async (ctx, rel, wsRoot, fallback) => {
  const fsService = ctx.get('fs')
  const base = await storeBase(ctx, wsRoot)
  if (!fsService || !base) return fallback
  let target = null
  try {
    target = await fsService.resolve(await mapDataRel(ctx, rel), { cwd: base })
    if (!await fsService.stat(target)) return fallback
  } catch (e) { return fallback } // resolve/stat IO 失败：不动原文件，按缺省处理
  let raw = null
  try { raw = await fsService.readText(target) } catch (e) { return fallback }
  let parsed
  try {
    parsed = JSON.parse(raw)
  } catch (e) {
    // 解析失败（半截写/手工改坏）：先把原文隔离为 .corrupt-<时间戳> 备份再返回 fallback，
    // 阻断「损坏 → 显示空 → 下次成功写入覆盖销毁现场」的静默丢历史链条（best-effort）
    try {
      await fsService.writeText(target + '.corrupt-' + Date.now(), String(raw == null ? '' : raw), undefined, undefined, { mode: 'workspace-write', workspaceRoot: base })
      console.warn('readJsonStore: JSON 解析失败，原文已隔离备份 (' + rel + ')')
    } catch (e2) {
      console.warn('readJsonStore: JSON 解析失败且隔离备份未成功 (' + rel + ')')
    }
    return fallback
  }
  return parsed == null ? fallback : parsed
}
const writeJsonStore = async (ctx, rel, data, wsRoot, session) => {
  const fsService = ctx.get('fs')
  const base = await storeBase(ctx, wsRoot)
  if (!fsService || !base) return false
  try {
    await ensureStoreDir(ctx, base)
    const target = await fsService.resolve(await mapDataRel(ctx, rel), { cwd: base })
    await fsService.writeText(target, JSON.stringify(data, null, 2), undefined, undefined, storePolicy(ctx, base, session))
    return true
  } catch (e) {
    console.error('store 持久化失败 (' + rel + '):', String((e && e.message) || e))
    return false
  }
}

// ===== 工作区解析（AI 类工具共享；等价于各工具曾各自实现的 resolveWs）=====
// 优先按会话 cwd，其次动作透传的 root，最后沙箱工作区根；返回 { root, session }
const resolveWorkspace = (ctx, rootArg, sessionId) => {
  const sessionsSvc = ctx.get('sessions')
  if (sessionId && sessionsSvc) {
    try {
      const s = sessionsSvc.get(sessionId)
      const cwd = s && s.header && s.header.cwd
      if (s && typeof cwd === 'string' && cwd) return { root: cwd.replace(/[\\/]+$/, ''), session: s }
    } catch (e) {}
  }
  if (rootArg && /^([A-Za-z]:[\\/]|\/)/.test(rootArg)) return { root: rootArg.replace(/[\\/]+$/, ''), session: null }
  const sp = ctx.get('sandboxPolicy')
  const root = sp && typeof sp.workspaceRoot === 'string' ? sp.workspaceRoot.replace(/[\\/]+$/, '') : ''
  return { root, session: null }
}

// ===== LLM 路由与调用（AI 类工具共享；llm/agentDefaultModel 缺失时优雅降级）=====
// const ai = makeLlmHelper(ctx)
//   await ai.resolveRoute(st)          // 规范化 st.provider/st.model，返回 { providers, models }（模型按 provider 缓存）
//   await ai.chat(st, system, user, timeoutMs?, track?)  // { a, ms, out, route } | { err, ms, route }；120s 超时守卫
//     track = { root, session, tool }：调用结果异步追加进用量台账 .dsh-dynamic-toolbox/toolbox-ai-usage.json（cap 100，不阻塞响应）
//   await ai.rollup(root, tool)        // 台账中该工具的累计 { calls, out }（仅统计成功调用）
//   ai.routeRow(st, route, note)       // provider/model 双下拉 HTML（provider 切换走 data-action-onchange="route"）
// 注意：system 并入首条 user 消息文本（GenerateOptions 的 system 角色 source 契约未公开，此形态与 ask 一致、最稳）。
const AI_USAGE_REL = '.dsh-dynamic-toolbox/toolbox-ai-usage.json'
// ===== 用量台账写锁：per-root promise 链串行化所有对 toolbox-ai-usage.json 的读-改-写 =====
// 背景：chat 的 track 是响应后异步追加，compare 多模型并发时多个 RMW 同帧起跑会互相整文件覆盖丢记录；
// 「清空台账」也必须经同一把锁，避免清空写入 [] 后被在途追加的旧快照复活。fn 内部自行容错。
const _aiUsageWriteChains = new Map()
const enqueueAiUsageWrite = (root, fn) => {
  const key = String(root || '?')
  const prev = _aiUsageWriteChains.get(key) || Promise.resolve()
  const run = prev.then(fn, fn) // 前序失败不阻塞后续
  // 链上只存「已消化异常」的 promise，保证队列永不带毒；调用方拿 run 自行处理结果
  _aiUsageWriteChains.set(key, run.then(() => undefined, () => undefined))
  return run
}
const makeLlmHelper = (ctx) => {
  const llm = ctx.get('llm')
  const adm = ctx.get('agentDefaultModel')
  const modelsCache = {} // provider -> LlmModelInfo[]
  // provider 拓扑变化（适配器注册/注销）时清空缓存，避免模型清单陈旧（ctx.on 随插件停止自动清理）
  try { ctx.on('llm/adapters-updated', () => { for (const k of Object.keys(modelsCache)) delete modelsCache[k] }) } catch (e) {}

  const listProviders = async () => {
    if (!llm) return []
    try { return (await llm.listProviders()) || [] } catch (e) { return [] }
  }
  const listModels = async (provider) => {
    if (!llm || !provider) return []
    if (modelsCache[provider]) return modelsCache[provider]
    let list = []
    try { list = (await llm.listModels(provider)) || [] } catch (e) {}
    modelsCache[provider] = list
    return list
  }
  // 路由解析：state 选择 → 当前会话默认 → 第一个 provider 的第一个模型；
  // provider 与 model 不匹配时（切换了 provider）回退该 provider 的首个模型
  const resolveRoute = async (st) => {
    const providers = await listProviders()
    if (!providers.length) return { providers: [], models: [] }
    let def = null
    if (adm) {
      try {
        const s = adm.currentSelection && adm.currentSelection()
        if (s && s.provider && s.model) def = s
      } catch (e) {}
    }
    if (!st.provider || !providers.some((p) => p.id === st.provider)) {
      st.provider = def && providers.some((p) => p.id === def.provider) ? def.provider : providers[0].id
      st.model = ''
    }
    const models = await listModels(st.provider)
    if (!st.model || !models.some((m) => m.id === st.model)) {
      st.model = def && def.provider === st.provider && models.some((m) => m.id === def.model)
        ? def.model
        : (models.length ? models[0].id : '')
    }
    return { providers, models }
  }
  const chat = async (st, system, user, timeoutMs, track) => {
    if (!llm) return { err: 'llm 服务不可用' }
    if (!st.provider || !st.model) return { err: '未选择模型路由' }
    const Ctrl = typeof AbortController !== 'undefined' ? AbortController : null
    const ctrl = Ctrl ? new Ctrl() : null
    const cancel = ctrl ? ctx.timeout(() => ctrl.abort(), timeoutMs || 120000) : null
    const t0 = Date.now()
    let text = ''
    let usage = null
    let result
    try {
      const stream = llm.stream({
        provider: st.provider,
        model: st.model,
        messages: [{
          id: 'ai-' + t0,
          role: 'user',
          source: { kind: 'user' },
          content: [{ type: 'text', text: (system ? String(system) + '\n\n' : '') + String(user == null ? '' : user) }],
        }],
        signal: ctrl ? ctrl.signal : undefined,
      })
      for await (const ch of stream) {
        if (!ch) continue
        if (ch.type === 'text-delta') text += ch.text
        else if (ch.type === 'usage') usage = ch.usage
      }
      result = { a: text, ms: Date.now() - t0, out: usage ? usage.outputTokens : null, route: st.provider + '/' + st.model }
    } catch (e) {
      result = { err: String((e && e.message) || e), ms: Date.now() - t0, route: st.provider + '/' + st.model }
    } finally {
      if (cancel) { try { cancel() } catch (e) {} }
    }
    // 用量台账：异步落盘（ensureStoreDir 会起子进程，绝不能阻塞响应）；
    // 经 per-root 写锁 enqueueAiUsageWrite 串行化，与并发调用/「清空台账」互斥，消除读-改-写丢更新
    if (track && track.root) {
      const rec = { t: t0, tool: String(track.tool || '?'), out: result.out != null ? result.out : null, ms: result.ms || 0, ok: !result.err }
      ;(async () => {
        try {
          await enqueueAiUsageWrite(track.root, async () => {
            const cur = await readJsonStore(ctx, AI_USAGE_REL, track.root, [])
            await writeJsonStore(ctx, AI_USAGE_REL, (Array.isArray(cur) ? cur : []).concat([rec]).slice(-100), track.root, track.session)
          })
        } catch (e) {}
      })()
    }
    return result
  }
  const rollup = async (root, tool) => {
    if (!root) return null
    const cur = await readJsonStore(ctx, AI_USAGE_REL, root, [])
    if (!Array.isArray(cur)) return null
    let calls = 0
    let out = 0
    for (const r of cur) {
      if (r && r.tool === tool && r.ok) { calls++; if (typeof r.out === 'number') out += r.out }
    }
    return { calls, out }
  }
  const routeRow = (st, route, note) =>
    '<div class="tb-row">' +
      '<select class="tb-select" data-field="provider" data-action-onchange="route" title="Provider（切换后自动刷新模型列表）">' +
        route.providers.map((p) => '<option value="' + esc(p.id) + '"' + (p.id === st.provider ? ' selected' : '') + '>' + esc(p.name || p.id) + '</option>').join('') +
      '</select>' +
      '<select class="tb-select tb-mono" data-field="model" title="模型" style="max-width:220px">' +
        route.models.map((m) => '<option value="' + esc(m.id) + '"' + (m.id === st.model ? ' selected' : '') + '>' + esc(m.name || m.id) + '</option>').join('') +
      '</select>' +
      (note ? '<span class="tb-note">' + esc(note) + '</span>' : '') +
    '</div>'
  return { available: Boolean(llm), listProviders, listModels, resolveRoute, chat, rollup, routeRow }
}

// ===== 内容产物目录约定：<仓库根>/<dataDir>/data/<插件key>/ =====
// 与 <dataDir>（工具内部 JSON 状态）分家：这里放人会直接打开的内容产物（Jira 附件、导出件等）。
// 点号目录与仓库 .git 同族、不污染根目录观感；所有插件产物收一处，.gitignore 只需一行 <dataDir>/data/。
// 注：目录名随 toolbox.config.json 的 dataDir；调用方用 resolveDataPath(ctx, rel, wsRoot) 解析绝对路径。
const TOOLBOX_DATA_DIR = '.dsh-dynamic-toolbox/data'
const pluginDataDir = (key) => TOOLBOX_DATA_DIR + '/' + key
// 数据/产物相对路径 → 绝对路径：走仓库根 + 配置的 dataDir（clone 部署归属本仓库，不污染宿主）
const resolveDataPath = async (ctx, rel, wsRoot) => {
  const fsService = ctx.get('fs')
  const base = await storeBase(ctx, wsRoot)
  if (!fsService || !base) return null
  return fsService.resolve(await mapDataRel(ctx, rel), { cwd: base })
}
// 同上的纯字符串绝对路径版（供子进程 argv/env 使用，它们拿不到 FsTarget）
const dataPathAbs = async (ctx, rel, wsRoot) => {
  const base = await storeBase(ctx, wsRoot)
  if (!base) return ''
  return base.replace(/[\\/]+$/, '') + '/' + (await mapDataRel(ctx, rel))
}

// ===== 清单查找（plugins.json，仓库根）：根探测与桩一致（直下 + 一级子目录扫描）=====
// 返回 { manifest, root } 或 null。供需要读清单元数据的工具用（如轨迹工具按条目 modelTools
// 把插件注册的模型工具归「插件」——沙箱内 ctx.tools.get 被刻意降级为 schema 视图，清单是事实源）。
const findManifest = async (ctx) => {
  const fs = ctx.get('fs')
  if (!fs) return null
  const root = await findRepoRoot(ctx)
  if (!root) return null
  try {
    const t = await fs.resolve('plugins.json', { cwd: root })
    if (await fs.stat(t)) return { manifest: JSON.parse(await fs.readText(t)), root }
  } catch (e) {}
  return null
}

// ===== 子进程 wall-clock 看门狗 =====
// spawn 的 graceMs 只是「退出后 SIGTERM→SIGKILL 升级窗口 + 管道排空延迟」，不是运行时长上限；
// 裸 await handle.done 遇到 git 凭证 GUI 弹窗/网络盘锁文件会永久挂起。withDeadline 在 ms 到点时
// 主动 terminate()，done settle（含被杀后的非零退出）后清计时器。用法：
//   const h = withDeadline(ctx, sub.spawn({...}), 60000)
//   const outcome = await h.done
// 超时路径 outcome 为被终止的非零结果；调用方照常读 collected，必要时按 exitCode 区分提示。
const withDeadline = (ctx, handle, ms) => {
  let cancel = null
  try {
    cancel = ctx.timeout(() => {
      try { handle.terminate() } catch (e) {}
    }, ms)
  } catch (e) { /* timer 服务不可用：退化为无看门狗（与旧行为一致） */ }
  if (cancel && handle && handle.done && typeof handle.done.then === 'function') {
    handle.done.then(() => { try { cancel() } catch (e) {} }, () => { try { cancel() } catch (e) {} })
  }
  return handle
}


// Compatibility seam for features shared with dynamic mode. In a static
// bundle harness.handle is backed by native Remote methods, while model tools
// are registered directly against DSH's tools service.
const nativeBridgeHandlers = new Map()
const callNativeBridge = async (name, request) => {
  const handler = nativeBridgeHandlers.get(name)
  if (!handler) return { ok: false, error: '原生 RPC 未注册: ' + name }
  return await handler(request)
}
const harness = {
  handle(name, handler) {
    if (typeof name !== 'string' || !name || typeof handler !== 'function') return () => {}
    nativeBridgeHandlers.set(name, handler)
    return () => { if (nativeBridgeHandlers.get(name) === handler) nativeBridgeHandlers.delete(name) }
  },
  defineTool(tool) { return tool },
  registerTool() { throw new Error('当前静态合集未启用模型工具服务') },
}

const create_flow = () => {
// Generated by scripts/build-i18n.mjs from i18next and locales/*.json. Do not edit.
/*
The MIT License (MIT)

Copyright (c) 2011-present i18next

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
*/
var TOOLBOX_I18N=(()=>{var oe=Object.defineProperty;var _e=Object.getOwnPropertyDescriptor;var Ge=Object.getOwnPropertyNames;var Ye=Object.prototype.hasOwnProperty;var qe=(o,e)=>{for(var t in e)oe(o,t,{get:e[t],enumerable:!0})},Ze=(o,e,t,i)=>{if(e&&typeof e=="object"||typeof e=="function")for(let s of Ge(e))!Ye.call(o,s)&&s!==t&&oe(o,s,{get:()=>e[s],enumerable:!(i=_e(e,s))||i.enumerable});return o};var Qe=o=>Ze(oe({},"__esModule",{value:!0}),o);var Rt={};qe(Rt,{browserLanguage:()=>We,createClientLanguage:()=>kt,resolveLanguage:()=>Y,translator:()=>vt});var f=o=>typeof o=="string",J=()=>{let o,e,t=new Promise((i,s)=>{o=i,e=s});return t.resolve=o,t.reject=e,t},_=o=>o==null?"":String(o),Xe=o=>f(o)&&/^[A-Za-z0-9_@.-]{1,128}$/.test(o)&&!o.includes("..")&&!["__proto__","constructor","prototype"].includes(o),ae=o=>o?.callbackApi??o?.constructor?.callbackApi,et=(o,e,t)=>{o.forEach(i=>{e[i]&&(t[i]=e[i])})},tt=/###/g,we=o=>o&&o.includes("###")?o.replace(tt,"."):o,Ce=o=>!o||typeof o!="object"&&typeof o!="function",G=(o,e,t)=>{let i=f(e)?e.split("."):e,s=0;for(;s<i.length-1;){if(Ce(o))return{};let n=we(i[s]);!o[n]&&t&&(o[n]=new t),Object.prototype.hasOwnProperty.call(o,n)?o=o[n]:o={},++s}return Ce(o)?{}:{obj:o,k:we(i[s])}},ve=(o,e,t)=>{let{obj:i,k:s}=G(o,e,Object);if(i!==void 0&&!(Array.isArray(i)&&s==="length")||e.length===1){i[s]=t;return}let n=e[e.length-1],r=e.slice(0,e.length-1),a=G(o,r,Object);for(;a.obj===void 0&&r.length;)n=`${r[r.length-1]}.${n}`,r=r.slice(0,r.length-1),a=G(o,r,Object),a?.obj&&typeof a.obj[`${a.k}.${n}`]<"u"&&(a.obj=void 0);a.obj[`${a.k}.${n}`]=t},it=(o,e,t,i)=>{let{obj:s,k:n}=G(o,e,Object);(!Object.prototype.hasOwnProperty.call(s,n)||!s[n])&&(s[n]=[]),s[n].push(t)},X=(o,e)=>{let{obj:t,k:i}=G(o,e);if(t&&Object.prototype.hasOwnProperty.call(t,i))return t[i]},st=(o,e,t)=>{let i=X(o,t);return i!==void 0?i:X(e,t)},ke=o=>o===null||typeof o!="object"||o instanceof String,$e=(o,e,t)=>{for(let i in e)i!=="__proto__"&&i!=="constructor"&&(Object.prototype.hasOwnProperty.call(o,i)?ke(o[i])||ke(e[i])?t&&(o[i]=e[i]):$e(o[i],e[i],t):o[i]=e[i]);return o},E=o=>o.replace(/[\-\[\]\/\{\}\(\)\*\+\?\.\\\^\$\|]/g,"\\$&"),nt={"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"},ot=o=>f(o)?o.replace(/[&<>"']/g,e=>nt[e]):o,ue=class{constructor(e){this.capacity=e,this.regExpMap=new Map,this.regExpQueue=[]}getRegExp(e){let t=this.regExpMap.get(e);if(t!==void 0)return t;let i=new RegExp(e);return this.regExpQueue.length===this.capacity&&this.regExpMap.delete(this.regExpQueue.shift()),this.regExpMap.set(e,i),this.regExpQueue.push(e),i}},rt=[" ",",","?","!",";"],at=new ue(20),ut=(o,e,t)=>{e=e||"",t=t||"";let i=rt.filter(r=>!e.includes(r)&&!t.includes(r));if(i.length===0)return!0;let s=at.getRegExp(`(${i.map(r=>r==="?"?"\\?":r).join("|")})`),n=!s.test(o);if(!n){let r=o.indexOf(t);r>0&&!s.test(o.substring(0,r))&&(n=!0)}return n},lt=100,le=(o,e,t=".")=>{if(!o)return;if(o[e]||!t)return Object.prototype.hasOwnProperty.call(o,e)?o[e]:void 0;let i=e.split(t);if(i.length>lt)return Object.prototype.hasOwnProperty.call(o,e)?o[e]:void 0;let s=o;for(let n=0;n<i.length;){if(!s||typeof s!="object")return;let r,a="";for(let d=n;d<i.length;++d)if(d!==n&&(a+=t),a+=i[d],r=s[a],(typeof r=="function"||a==="__proto__")&&!Object.prototype.hasOwnProperty.call(s,a)&&(r=void 0),r!==void 0){if(["string","number","boolean"].includes(typeof r)&&d<i.length-1)continue;n+=d-n+1;break}s=r}return s},U=o=>o?.replace(/_/g,"-"),Re=o=>o===" "||o==="	"||o===`
`||o==="\r",ct=o=>{let e=0,t=!1,i="";for(let s=0;s<o.length;s+=1){let n=o[s];if(t){if(n==="'"){let r=s+1;for(;r<o.length&&Re(o[r]);)r+=1;(o[r]===")"||o[r]===";")&&(t=!1,i=n)}}else n==="'"&&(i==="("||i===":"||i===";")?t=!0:(n==="("?e+=1:n===")"&&e>0&&(e-=1),Re(n)||(i=n))}return e>0},Ve=(o,e)=>{let t=o.split(e),i=[];for(let s=0;s<t.length;s+=1){let n=t[s];for(;ct(n)&&s+1<t.length;)s+=1,n=`${n}${e}${t[s]}`;i.push(n)}return i},dt={type:"logger",log(o){this.output("log",o)},warn(o){this.output("warn",o)},error(o){this.output("error",o)},output(o,e){console?.[o]?.apply?.(console,e)}},ee=class o{constructor(e,t={}){this.init(e,t)}init(e,t={}){this.prefix=t.prefix||"i18next:",this.logger=e||dt,this.options=t,this.debug=t.debug,this.seen=new Set}log(...e){return this.forward(e,"log","",!0)}warn(...e){return this.forward(e,"warn","",!0)}error(...e){return this.forward(e,"error","")}deprecate(...e){return this.forward(e,"warn","WARNING DEPRECATED: ",!0)}once(e,t,...i){return!this.debug||this.seen.has(e)||this.seen.size>=1e3?null:(this.seen.add(e),this[t](...i))}forward(e,t,i,s){return s&&!this.debug?null:(e=e.map(n=>f(n)?n.replace(/[\r\n\x00-\x1F\x7F]/g," "):n),f(e[0])&&(e[0]=`${i}${this.prefix} ${e[0]}`),this.logger[t](e))}create(e){return new o(this.logger,{prefix:`${this.prefix}:${e}:`,...this.options})}clone(e){return e=e||this.options,e.prefix=e.prefix||this.prefix,new o(this.logger,e)}},H=new ee,Ae=new WeakSet,z=class{constructor(){this.observers={}}on(e,t){return e.split(" ").forEach(i=>{this.observers[i]||(this.observers[i]=new Map);let s=this.observers[i].get(t)||0;this.observers[i].set(t,s+1)}),this}off(e,t){(typeof e=="string"?e.split(" "):[e]).forEach(i=>{if(this.observers[i]){if(!t){delete this.observers[i];return}this.observers[i].delete(t),Ae.has(t)&&this.observers[i].forEach((s,n)=>{n.listener===t&&this.observers[i].delete(n)})}})}once(e,t){let i=(...s)=>{this.off(e,i),t(...s)};return i.listener=t,Ae.add(t),this.on(e,i),this}emit(e,...t){this.observers[e]&&Array.from(this.observers[e].entries()).forEach(([s,n])=>{for(let r=0;r<n;r++)s(...t)}),this.observers["*"]&&Array.from(this.observers["*"].entries()).forEach(([s,n])=>{for(let r=0;r<n;r++)s(e,...t)})}},xe=new WeakSet,re=(o,...e)=>{if(e.some(t=>!f(t)))throw new TypeError(`${o}: pass language, namespace${o==="addResource"?" and key":""} as separate strings; the dotted form ('en.translation.key') was removed in i18next v27`)},te=class extends z{constructor(e,t={ns:["translation"],defaultNS:"translation"},i=H){super(),this.data=e||{},this.options=t,this.logger=i.create("resourceStore"),this.options.keySeparator===void 0&&(this.options.keySeparator="."),this.options.ignoreJSONStructure===void 0&&(this.options.ignoreJSONStructure=!0)}addNamespaces(e){this.options.ns.includes(e)||this.options.ns.push(e)}removeNamespaces(e){let t=this.options.ns.indexOf(e);t>-1&&this.options.ns.splice(t,1)}getResource(e,t,i,s={}){let n=s.keySeparator!==void 0?s.keySeparator:this.options.keySeparator,r=s.ignoreJSONStructure!==void 0?s.ignoreJSONStructure:this.options.ignoreJSONStructure,a=[e,t];i&&(Array.isArray(i)?a=[e,t,...i]:f(i)&&n?a=[e,t,...i.split(n)]:a.push(i));let d=X(this.data,a);return d!=null||!r||!f(i)?d:le(this.data?.[e]?.[t],i,n)}addResource(e,t,i,s,n={silent:!1}){re("addResource",e,t,i);let r=n.keySeparator!==void 0?n.keySeparator:this.options.keySeparator,a=[e,t];i&&(a=a.concat(r?i.split(r):i)),this.addNamespaces(t),ve(this.data,a,s),n.silent||this.emit("added",e,t,i,s)}addResources(e,t,i,s={silent:!1}){re("addResources",e,t),Object.keys(i||{}).forEach(n=>{n==="__proto__"||n==="constructor"||this.addResource(e,t,n,i[n],{silent:!0})}),s.silent||this.emit("added",e,t,i)}addResourceBundle(e,t,i,s,n,r={silent:!1,skipCopy:!1}){re("addResourceBundle",e,t);let a=[e,t];this.addNamespaces(t);let d=X(this.data,a)||{};r.skipCopy||(i=JSON.parse(JSON.stringify(i))),s?$e(d,i,n):d={...d,...i},ve(this.data,a,d),r.silent||this.emit("added",e,t,i)}removeResourceBundle(e,t){this.hasResourceBundle(e,t)&&delete this.data[e][t],this.removeNamespaces(t),this.emit("removed",e,t)}hasResourceBundle(e,t){return this.getResource(e,t)!==void 0}getResourceBundle(e,t){return t||(t=this.options.defaultNS),this.getResource(e,t)}getDataByLanguage(e){return this.data[e]}hasLanguageSomeTranslations(e){let t=this.getDataByLanguage(e);return!!(t&&Object.keys(t)||[]).find(s=>{let n=t[s];return xe.has(n)?!0:!n||Object.keys(n).length===0?!1:(typeof n=="object"&&xe.add(n),!0)})}toJSON(){return this.data}},je=Symbol("i18next/PATH_KEY");function ht(){let o=[],e=Object.create(null),t;return e.get=(i,s)=>(t?.revoke?.(),s===je?o:(o.push(s),t=Proxy.revocable(i,e),t.proxy)),Proxy.revocable(Object.create(null),e).proxy}function j(o,e){let{[je]:t}=o(ht()),i=e?.keySeparator||".",s=e?.nsSeparator??":",n=e?.enableSelector==="strict";if(t.length>1&&s){let r=e?.ns,a=n?Array.isArray(r)?r:r?[r]:null:Array.isArray(r)?r:null;if(a&&(n?a:a.length>1?a.slice(1):[]).includes(t[0]))return`${t[0]}${s}${t.slice(1).join(i)}`}return t.join(i)}var Oe=o=>o===0||typeof o=="bigint"&&!o,Z=o=>!f(o)&&typeof o!="boolean"&&typeof o!="number",ie=class o extends z{constructor(e,t={}){super(),et(["resourceStore","languageUtils","pluralResolver","interpolator","backendConnector","i18nFormat","utils","postProcessors"],e,this),this.options=t,this.options.keySeparator===void 0&&(this.options.keySeparator="."),this.logger=(e.logger||H).create("translator"),this.checkedLoadedFor={}}changeLanguage(e){e&&(this.language=e)}exists(e,t={interpolation:{}}){let i={...t};if(e==null)return!1;let s=this.resolve(e,i);if(s?.res===void 0)return!1;let n=Z(s.res);return!(i.returnObjects===!1&&n)}extractFromKey(e,t){let i=t.nsSeparator!==void 0?t.nsSeparator:this.options.nsSeparator;i===void 0&&(i=":");let s=t.keySeparator!==void 0?t.keySeparator:this.options.keySeparator,n=t.ns||this.options.defaultNS||[],r=i&&e.includes(i),a=r&&!this.options.userDefinedKeySeparator&&!t.keySeparator&&!this.options.userDefinedNsSeparator&&!t.nsSeparator&&!ut(e,i,s);if(r&&!a){let d=e.match(this.interpolator.nestingRegexp);if(d&&d.length>0)return{key:e,namespaces:f(n)?[n]:n};let u=e.split(i);(i!==s||i===s&&this.options.ns.includes(u[0]))&&(n=u.shift()),e=u.join(s===!1?i:s)}return{key:e,namespaces:f(n)?[n]:n}}translate(e,t,i){let s=typeof t=="object"?{...t}:t;if(typeof s!="object"&&this.options.overloadTranslationOptionHandler&&(s=this.options.overloadTranslationOptionHandler(arguments)),typeof s=="object"&&(s={...s}),s||(s={}),e==null)return"";typeof e=="function"&&(e=j(e,{...this.options,...s})),Array.isArray(e)||(e=[String(e)]),e=e.map(A=>typeof A=="function"?j(A,{...this.options,...s}):String(A));let n=s.returnDetails!==void 0?s.returnDetails:this.options.returnDetails,r=s.keySeparator!==void 0?s.keySeparator:this.options.keySeparator,{key:a,namespaces:d}=this.extractFromKey(e[e.length-1],s),u=d[d.length-1],l=s.nsSeparator!==void 0?s.nsSeparator:this.options.nsSeparator;l===void 0&&(l=":");let h=s.lng||this.language,c=s.appendNamespaceToCIMode||this.options.appendNamespaceToCIMode;if(h?.toLowerCase()==="cimode")return c?n?{res:`${u}${l}${a}`,usedKey:a,exactUsedKey:a,usedLng:h,usedNS:u,usedParams:this.getUsedParamsDetails(s)}:`${u}${l}${a}`:n?{res:a,usedKey:a,exactUsedKey:a,usedLng:h,usedNS:u,usedParams:this.getUsedParamsDetails(s)}:a;let p=this.resolve(e,s),g=p?.res,v=p?.usedKey||a,w=p?.exactUsedKey||a,y=["[object Number]","[object Function]","[object RegExp]"],S=s.joinArrays!==void 0?s.joinArrays:this.options.joinArrays,b=!this.i18nFormat||this.i18nFormat.handleAsObject,m=s.count!==void 0&&!f(s.count),T=o.hasDefaultValue(s),k=m?this.pluralResolver.getSuffix(h,s.count,s):"",C=s.ordinal&&m?this.pluralResolver.getSuffix(h,s.count,{ordinal:!1}):"",L=m&&!s.ordinal&&Oe(s.count),O=this.options.pluralSeparator,me=s.defaultValue??(m?s[`defaultValue${s.ordinal?`${O}ordinal${O}`:O}other`]:void 0),ye=s[`defaultValue${k}`]??s[`defaultValue${C}`]??me,D=(L?s[`defaultValue${O}zero`]:void 0)??ye,N=g;b&&!g&&T&&(N=D);let Ke=Z(N),Je=Object.prototype.toString.apply(N),Se=b&&N&&Ke&&!y.includes(Je)&&!(f(S)&&Array.isArray(N)),M=Se&&!s.returnObjects&&!this.options.returnObjects;if(M&&this.options.returnedObjectHandler){let A=this.options.returnedObjectHandler(v,N,{...s,ns:d});return n?(p.res=A,p.usedParams=this.getUsedParamsDetails(s),p):A}if(M&&this.logger.warn("accessing an object - but returnObjects options is not enabled!"),Se&&!M){if(r){let A=Array.isArray(N),F=A?[]:{},Te=A?w:v;for(let P in N)if(Object.prototype.hasOwnProperty.call(N,P)){let I=`${Te}${r}${P}`;T&&!g?F[P]=this.translate(I,{...s,defaultValue:Z(D)?D[P]:void 0,joinArrays:!1,ns:d}):F[P]=this.translate(I,{...s,joinArrays:!1,ns:d}),F[P]===I&&(F[P]=N[P])}g=F}}else if(b&&f(S)&&Array.isArray(g))g=g.join(S),g&&(g=this.extendTranslation(g,e,s,p,i));else{let A=!1,F=!1;M&&(g=void 0),!this.isValidLookup(g)&&T&&!(M&&Z(D))&&(A=!0,g=D),!this.isValidLookup(g)&&!(A&&g==="")&&(F=!0,g=a);let P=(s.missingKeyNoValueFallbackToKey||this.options.missingKeyNoValueFallbackToKey)&&F?void 0:g,I=T&&D!==g&&this.options.updateMissing;if(!M&&(F||A||I)){if(this.logger.log(I?"updateKey":"missingKey",h,u,m&&!I?`${a}${this.pluralResolver.getSuffix(h,s.count,s)}`:a,I?D:g),r&&this.logger.debug){let x=this.resolve(a,{...s,keySeparator:!1});x&&x.res&&this.logger.warn("Seems the loaded translations were in flat JSON format instead of nested. Either set keySeparator: false on init or make sure your translations are published in nested format.")}let W=[],q=this.languageUtils.getFallbackCodes(this.options.fallbackLng,s.lng||this.language);if(this.options.saveMissingTo==="fallback"&&q&&q[0])for(let x=0;x<q.length;x++)W.push(q[x]);else this.options.saveMissingTo==="all"?W=this.languageUtils.toResolveHierarchy(s.lng||this.language):W.push(s.lng||this.language);let be=(x,B,K)=>{let $=T&&K!==g?K:P;this.options.missingKeyHandler?this.options.missingKeyHandler(x,u,B,$,I,s):this.backendConnector?.saveMissing&&this.backendConnector.saveMissing(x,u,B,$,I,s,void 0,this.utils?.hasLoadedNamespace),this.emit("missingKey",x,u,B,g)};this.options.saveMissing&&(this.options.saveMissingPlurals&&m?W.forEach(x=>{let B=this.pluralResolver.getSuffixes(x,s),K=s[`defaultValue${O}zero`];L&&K!==void 0&&K!==null&&!B.includes(`${O}zero`)&&B.push(`${O}zero`),B.forEach($=>{be([x],a+$,s[`defaultValue${$}`]??($===k?ye:me)??D)})}):be(W,a,D))}g=this.extendTranslation(g,e,s,p,i),F&&g===a&&this.options.appendNamespaceToMissingKey&&(g=`${u}${l}${a}`),(F||A)&&this.options.parseMissingKeyHandler&&(g=this.options.parseMissingKeyHandler(this.options.appendNamespaceToMissingKey?`${u}${l}${a}`:a,A?g:void 0,s))}return n?(p.res=g,p.usedParams=this.getUsedParamsDetails(s),p):g}extendTranslation(e,t,i,s,n){if(this.i18nFormat?.parse)e=this.i18nFormat.parse(e,{...this.options.interpolation.defaultVariables,...i},i.lng||this.language||s.usedLng,s.usedNS,s.usedKey,{resolved:s});else if(!i.skipInterpolation){let d=i.interpolation?{...this.interpolator}:void 0;try{d&&this.interpolator.init({...i,interpolation:{...this.options.interpolation,...i.interpolation}});let u=f(e)&&(i?.interpolation?.skipOnVariables!==void 0?i.interpolation.skipOnVariables:this.options.interpolation.skipOnVariables),l;if(u){let c=e.includes(this.interpolator.nestingPrefixText)?e.match(this.interpolator.nestingRegexp):null;l=c&&c.length}let h=i.replace&&!f(i.replace)?i.replace:i;if(this.options.interpolation.defaultVariables&&(h={...this.options.interpolation.defaultVariables,...h}),e=this.interpolator.interpolate(e,h,i.lng||this.language||s.usedLng,i),u){let c=e.includes(this.interpolator.nestingPrefixText)?e.match(this.interpolator.nestingRegexp):null,p=c&&c.length;l<p&&(i.nest=!1)}!i.lng&&s&&s.res&&(i.lng=this.language||s.usedLng),i.nest!==!1&&(e=this.interpolator.nest(e,(...c)=>n?.[0]===c[0]&&!i.context?(this.logger.warn(`It seems you are nesting recursively key: ${c[0]} in key: ${t[0]}`),null):this.translate(...c,t),i))}finally{d&&Object.assign(this.interpolator,d)}}let r=i.postProcess||this.options.postProcess,a=f(r)?[r]:r;if(e!=null&&a?.length&&i.applyPostProcessor!==!1){let d=this.options?.postProcessPassResolved?{i18nResolved:{...s,usedParams:this.getUsedParamsDetails(i)},...i}:i;a.forEach(u=>{let l=this.postProcessors?.[u];if(!l){this.logger.once(`postProcess:${u}`,"warn",`postProcess: '${u}' is not registered on this i18next instance; call use() with it on this instance`);return}e=l.process(e,t,d,this)??e})}return e}resolve(e,t={}){let i,s,n,r,a;return f(e)&&(e=[e]),Array.isArray(e)&&(e=e.map(d=>typeof d=="function"?j(d,{...this.options,...t}):d)),e.forEach(d=>{if(this.isValidLookup(i))return;let u=this.extractFromKey(d,t),l=u.key;s=l;let h=u.namespaces;this.options.fallbackNS&&(h=h.concat(this.options.fallbackNS));let c=t.count!==void 0&&!f(t.count),p=c&&!t.ordinal&&Oe(t.count),g=t.context!==void 0&&(f(t.context)||typeof t.context=="number")&&t.context!=="",v=t.lngs?t.lngs:this.languageUtils.toResolveHierarchy(t.lng||this.language,t.fallbackLng);h.forEach(w=>{this.isValidLookup(i)||(a=w,!this.checkedLoadedFor[`${v[0]}-${w}`]&&this.utils?.hasLoadedNamespace&&!this.utils?.hasLoadedNamespace(a)&&(this.checkedLoadedFor[`${v[0]}-${w}`]=!0,this.logger.warn(`key "${s}" for languages "${v.join(", ")}" won't get resolved as namespace "${a}" was not yet loaded`,"This means something IS WRONG in your setup. You access the t function before i18next.init / i18next.loadNamespace / i18next.changeLanguage was done. Wait for the callback or Promise to resolve before accessing it!!!")),v.forEach(y=>{if(this.isValidLookup(i))return;r=y;let S=[l];if(this.i18nFormat?.addLookupKeys)this.i18nFormat.addLookupKeys(S,l,y,w,t);else{let m;c&&(m=this.pluralResolver.getSuffix(y,t.count,t));let T=`${this.options.pluralSeparator}zero`,k=`${this.options.pluralSeparator}ordinal${this.options.pluralSeparator}`;if(c&&(t.ordinal&&m.startsWith(k)&&S.push(l+m.replace(k,this.options.pluralSeparator)),S.push(l+m),p&&S.push(l+T)),g){let C=`${l}${this.options.contextSeparator||"_"}${t.context}`;S.push(C),c&&(t.ordinal&&m.startsWith(k)&&S.push(C+m.replace(k,this.options.pluralSeparator)),S.push(C+m),p&&S.push(C+T))}if(c){let C=`${t.ordinal?k:this.options.pluralSeparator}other`;m!==C&&(g&&S.unshift(`${l}${this.options.contextSeparator||"_"}${t.context}${C}`),S.unshift(l+C))}}let b;for(;b=S.pop();)this.isValidLookup(i)||(n=b,i=this.getResource(y,w,b,t))}))})}),{res:i,usedKey:s,exactUsedKey:n,usedLng:r,usedNS:a}}isValidLookup(e){return e!==void 0&&!(!this.options.returnNull&&e===null)&&!(!this.options.returnEmptyString&&e==="")}getResource(e,t,i,s={}){return this.i18nFormat?.getResource?this.i18nFormat.getResource(e,t,i,s):this.resourceStore.getResource(e,t,i,s)}getUsedParamsDetails(e={}){let t=["defaultValue","ordinal","context","replace","lng","lngs","fallbackLng","ns","keySeparator","nsSeparator","returnObjects","returnDetails","joinArrays","postProcess","interpolation"],i=e.replace&&!f(e.replace),s=i?e.replace:e;if(i&&typeof e.count<"u"&&(s={...s,count:e.count}),this.options.interpolation.defaultVariables&&(s={...this.options.interpolation.defaultVariables,...s}),!i){s={...s};for(let n of t)delete s[n]}return s}static hasDefaultValue(e){let t="defaultValue";for(let i in e)if(Object.prototype.hasOwnProperty.call(e,i)&&i.startsWith(t)&&e[i]!==void 0)return!0;return!1}},se=class{constructor(e,t=H){this.options=e,this.supportedLngs=this.options.supportedLngs||!1,this.logger=t.create("languageUtils"),this.resolveHierarchyCache={},this.formattedCodes=new Map}clearCache(){this.resolveHierarchyCache={},this.formattedCodes.clear()}getScriptPartFromCode(e){if(e=U(e),!e||!e.includes("-"))return null;let t=e.split("-");return t.length===2||(t.pop(),t[t.length-1].toLowerCase()==="x")?null:this.formatLanguageCode(t.join("-"))}getLanguagePartFromCode(e){if(e=U(e),!e)return e;if(!e.includes("-"))return this.formatLanguageCode(e);let t=e.split("-");return this.formatLanguageCode(t[0])}formatLanguageCode(e){if(!f(e))return e;let t=this.formattedCodes.get(e);return t!==void 0||(t=this.formatUncached(e),this.formattedCodes.size>=1e3&&this.formattedCodes.clear(),this.formattedCodes.set(e,t)),t}formatUncached(e){let t=e.includes("-");if(t||this.options.cleanCode!==!1){let i;try{i=Intl.getCanonicalLocales(e)[0]}catch{}if(i&&(t||i.toLowerCase()===e.toLowerCase()))return this.options.lowerCaseLng?i.toLowerCase():i;if(i)return e.toLowerCase()}return this.options.lowerCaseLng||this.options.cleanCode&&!t?e.toLowerCase():e}isSupportedCode(e){if((this.options.load==="languageOnly"||this.options.nonExplicitSupportedLngs)&&(e=this.getLanguagePartFromCode(e)),!this.supportedLngs||!this.supportedLngs.length)return!0;if(!Array.isArray(this.supportedLngs))return this.supportedLngs.includes(e);let t=this.formatLanguageCode(e);return this.supportedLngs.some(i=>this.formatLanguageCode(i)===t)}getBestMatchFromCodes(e){if(!e)return null;let t;return e.forEach(i=>{if(t)return;let s=this.formatLanguageCode(i);(!this.options.supportedLngs||this.isSupportedCode(s))&&(t=s)}),!t&&this.options.supportedLngs&&e.forEach(i=>{if(t)return;let s=this.getScriptPartFromCode(i);if(this.isSupportedCode(s))return t=s;let n=this.getLanguagePartFromCode(i);if(this.isSupportedCode(n))return t=n;t=this.options.supportedLngs.map(r=>this.formatLanguageCode(r)).find(r=>r===n?!0:!r.includes("-")&&!n.includes("-")?!1:!!(r.includes("-")&&!n.includes("-")&&r.slice(0,r.indexOf("-"))===n))}),t||(t=this.getFallbackCodes(this.options.fallbackLng)[0]),t}getFallbackCodes(e,t){if(!e)return[];if(typeof e=="function"&&(e=e(t)),f(e)&&(e=[e]),Array.isArray(e))return e;let i=n=>Object.prototype.hasOwnProperty.call(e,n)?e[n]:void 0;if(!t)return i("default")||[];let s=i(t);return s||(s=i(this.getScriptPartFromCode(t))),s||(s=i(this.formatLanguageCode(t))),s||(s=i(this.getLanguagePartFromCode(t))),s||(s=i("default")),s||[]}toResolveHierarchy(e,t){let i=this.options.fallbackLng,s=Array.isArray(i)?i.join("|"):i;s!==this._cachedFallbackLng&&(this.resolveHierarchyCache={},this._cachedFallbackLng=s);let n=t===void 0||t===!1||f(t),r=t===void 0&&typeof this.options.fallbackLng=="function",a=f(e)&&n&&!r,d=null;if(a){let c;t===void 0?c="undefined":t===!1?c="boolean:false":c=`string:${t}`,d=`${e.length}:${e}|${c}`}if(d!==null){let c=this.resolveHierarchyCache[d];if(c!==void 0)return c.slice()}let u=this.getFallbackCodes((t===!1?[]:t)||this.options.fallbackLng||[],e),l=[],h=c=>{c&&(this.isSupportedCode(c)?l.push(c):this.logger.warn(`rejecting language code not found in supportedLngs: ${c}`))};return f(e)&&(e.includes("-")||e.includes("_"))?(this.options.load!=="languageOnly"&&h(this.formatLanguageCode(e)),this.options.load!=="languageOnly"&&this.options.load!=="currentOnly"&&h(this.getScriptPartFromCode(e)),this.options.load!=="currentOnly"&&h(this.getLanguagePartFromCode(e))):f(e)&&h(this.formatLanguageCode(e)),u.forEach(c=>{let p=this.formatLanguageCode(c);l.includes(p)||h(p)}),d!==null?(Object.keys(this.resolveHierarchyCache).length>=1e3&&(this.resolveHierarchyCache={}),this.resolveHierarchyCache[d]=l,l.slice()):l}},Fe={zero:0,one:1,two:2,few:3,many:4,other:5},Le={select:o=>o===1?"one":"other",resolvedOptions:()=>({pluralCategories:["one","other"]})},ce=class{constructor(e,t={},i=H){this.languageUtils=e,this.options=t,this.logger=i.create("pluralResolver"),this.pluralRulesCache={}}clearCache(){this.pluralRulesCache={}}getRule(e,t={}){let i=U(e==="dev"?"en":e),s=t.ordinal?"ordinal":"cardinal",n=JSON.stringify({cleanedCode:i,type:s});if(n in this.pluralRulesCache)return this.pluralRulesCache[n];let r;try{r=new Intl.PluralRules(i,{type:s})}catch{if(typeof Intl>"u")return this.logger.error("No Intl support, please use an Intl polyfill!"),Le;if(!e.match(/-|_/))return Le;let d=this.languageUtils.getLanguagePartFromCode(e);r=this.getRule(d,t)}return Object.keys(this.pluralRulesCache).length>=1e3&&(this.pluralRulesCache={}),this.pluralRulesCache[n]=r,r}needsPlural(e,t={}){let i=this.getRule(e,t);return i||(i=this.getRule("dev",t)),i?.resolvedOptions().pluralCategories.length>1}getPluralFormsOfKey(e,t,i={}){return this.getSuffixes(e,i).map(s=>`${t}${s}`)}getSuffixes(e,t={}){let i=this.getRule(e,t);return i||(i=this.getRule("dev",t)),i?i.resolvedOptions().pluralCategories.sort((s,n)=>Fe[s]-Fe[n]).map(s=>`${this.options.prepend}${t.ordinal?`ordinal${this.options.prepend}`:""}${s}`):[]}getSuffix(e,t,i={}){let s=this.getRule(e,i);if(s){let n=typeof t=="bigint"?Number(t):t;return`${this.options.prepend}${i.ordinal?`ordinal${this.options.prepend}`:""}${s.select(n)}`}return this.logger.warn(`no plural rule found for: ${e}`),this.getSuffix("dev",t,i)}},Ne=(o,e,t,i=".",s=!0)=>{let n=st(o,e,t);return n==null&&s&&f(t)&&(n=le(o,t,i),n===void 0&&(n=le(e,t,i))),n},Pe=o=>_(o).replace(/["'\\&<>\u0000-\u001f]/g,e=>`\\u${e.charCodeAt(0).toString(16).padStart(4,"0")}`),ne=class{constructor(e={},t=H){this.logger=t.create("interpolator"),this.options=e,this.format=e?.interpolation?.format||(i=>i),this.init(e)}init(e={}){e.interpolation||(e.interpolation={escapeValue:!0});let{escape:t,escapeValue:i,useRawValueToEscape:s,prefix:n,suffix:r,formatSeparator:a,unescapeSuffix:d,unescapePrefix:u,nestingPrefix:l,nestingSuffix:h,nestingOptionsSeparator:c,maxReplaces:p,alwaysFormat:g}=e.interpolation;this.escape=t!==void 0?t:ot,this.escapeValue=i!==void 0?i:!0,this.useRawValueToEscape=s!==void 0?s:!1,this.prefix=n?E(n):"{{",this.suffix=r?E(r):"}}",this.formatSeparator=a||",",this.unescapePrefix=d?"":u?E(u):"-",this.unescapeSuffix=this.unescapePrefix?"":d?E(d):"",this.prefixText=n||"{{",this.nestingPrefixText=l||"$t(",this.nestingPrefix=E(l||"$t("),this.nestingSuffix=E(h||")"),this.nestingOptionsSeparator=c||",",this.maxReplaces=p||1e3,this.alwaysFormat=g!==void 0?g:!1,this.resetRegExp()}reset(){this.options&&this.init(this.options)}resetRegExp(){let e=(t,i)=>t?.source===i?(t.lastIndex=0,t):new RegExp(i,"g");this.regexp=e(this.regexp,`${this.prefix}(.+?)${this.suffix}`),this.regexpUnescape=e(this.regexpUnescape,`${this.prefix}${this.unescapePrefix}(.+?)${this.unescapeSuffix}${this.suffix}`),this.nestingRegexp=e(this.nestingRegexp,`${this.nestingPrefix}((?:[^()"']|"[^"]*"|'[^']*'|\\((?:[^()"']|"[^"]*"|'[^']*')*\\))*?)${this.nestingSuffix}`)}interpolate(e,t,i,s,n){let r,a,d,u=e,l=this.options&&this.options.interpolation&&this.options.interpolation.defaultVariables||{},h=y=>{if(!y.includes(this.formatSeparator)){let T=Ne(t,l,y,this.options.keySeparator,this.options.ignoreJSONStructure);return this.alwaysFormat?this.format(T,void 0,i,{...s,...t,interpolationkey:y}):T}let S=y.split(this.formatSeparator),b=S.shift().trim(),m=S.join(this.formatSeparator).trim();return this.format(Ne(t,l,b,this.options.keySeparator,this.options.ignoreJSONStructure),m,i,{...s,...t,interpolationkey:b})};this.logger.debug&&typeof e=="string"&&/\$t\([^)]*\{[^}]*\{\{-/.test(e)&&this.logger.warn("nesting options string contains a variable inserted unescaped with {{- }}: if its value is attacker-controlled it can inject additional nesting options (e.g. redirect lng/ns). Use {{var}} there, which is escaped for the options, or sanitise untrusted input before passing it to t().");let c=s?.missingInterpolationHandler||this.options.missingInterpolationHandler,p=s?.interpolation?.skipOnVariables!==void 0?s.interpolation.skipOnVariables:this.options.interpolation.skipOnVariables;if(f(e)&&!e.includes(this.prefixText))return e;if(this.resetRegExp(),!n&&(n=y=>this.escapeValue?this.escape(y):y,f(e)&&e.includes(this.nestingPrefixText))){let y=new RegExp(this.nestingRegexp),S=new RegExp(`${E(this.nestingOptionsSeparator)}[ ]*{`),b="",m=0,T;for(;T=y.exec(e);){let k=T.index+this.nestingPrefixText.length,C=S.exec(T[1]),L=C?k+C.index+C[0].length-1:-1,O=k+T[1].lastIndexOf("}")+1;L!==-1&&O>L&&!e.startsWith(this.prefixText,L)&&(b+=this.interpolate(e.slice(m,L),t,i,s,n)+e.slice(L,O),m=O)}if(m)return b+this.interpolate(e.slice(m),t,i,s,n)}let g=[{regex:this.regexpUnescape,safeValue:y=>y},{regex:this.regexp,safeValue:n}],v=[],w=0;return g.forEach(y=>{for(d=0,y.regex.lastIndex=0;r=y.regex.exec(e);){let S=r.index-w,b=v.find(([C,L])=>S>=C&&S<L);if(b){y.regex.lastIndex=b[1]+w;continue}let m=r[1].trim(),T=y.regex.lastIndex;if(a=h(m),y.regex.lastIndex=T,a===void 0)if(typeof c=="function"){let C=c(e,r,s);y.regex.lastIndex=T,a=f(C)?C:""}else if(s&&Object.prototype.hasOwnProperty.call(s,m.split(this.formatSeparator)[0].trim()))a="";else if(p){this.logger.debug&&this.logger.once(`${u}\0${r[0]}`,"warn",`missed to pass in variable ${m} for interpolating ${u}`),a=r[0];continue}else this.logger.warn(`missed to pass in variable ${m} for interpolating ${e}`),a="";else!f(a)&&!this.useRawValueToEscape&&(a=_(a));let k=_(y.safeValue(a));if(e=e.slice(0,r.index)+k+e.slice(r.index+r[0].length),p?(y.regex===this.regexpUnescape?v.push([r.index,r.index+k.length]):w+=k.length-r[0].length,y.regex.lastIndex=T+k.length-r[0].length):y.regex.lastIndex=0,d++,d>=this.maxReplaces)break}}),e}nest(e,t,i={}){let s,n,r,a=(h,c)=>{let p=this.nestingOptionsSeparator;if(!h.includes(p))return h;let g=h.split(new RegExp(`${E(p)}[ ]*{`)),v=`{${g[1]}`;h=g[0];let w,y=S=>{w=this.interpolate(v,c,i.lng,i,S);let b=w.match(/'/g),m=w.match(/"/g);return((b?.length??0)%2===0&&!m||(m?.length??0)%2!==0)&&(w=w.replace(/'/g,'"')),JSON.parse(w)};try{let S=y(Pe),b=this.escapeValue?Object.keys(S).filter(m=>m.startsWith("defaultValue")||m==="joinArrays"):[];if(b.length){let m=y(T=>Pe(this.escape(T)));b.forEach(T=>{S[T]=m[T]})}r=c?{...c,...S}:S}catch(S){return this.logger.warn(`failed parsing options string in nesting for key ${h}`,S),`${h}${p}${w}`}return r.defaultValue&&r.defaultValue.includes(this.prefix)&&delete r.defaultValue,h};if(f(e)&&!e.includes(this.nestingPrefixText))return e;let d=new RegExp(this.nestingRegexp),u="",l=0;for(;s=d.exec(e);){let h=[];r={...i},r=r.replace&&!f(r.replace)?r.replace:r,r.applyPostProcessor=!1,delete r.defaultValue;let c=/{.*}/s.test(s[1])?s[1].lastIndexOf("}")+1:s[1].indexOf(this.formatSeparator);if(c!==-1&&(h=Ve(s[1].slice(c),this.formatSeparator).map(p=>p.trim()).filter(Boolean),s[1]=s[1].slice(0,c)),n=t(a.call(this,s[1].trim(),r),r),n&&s[0]===e&&!f(n))return n;f(n)||(n=_(n)),n||(this.logger.warn(`missed to resolve ${s[1]} for nesting ${e}`),n=""),h.length&&(n=h.reduce((p,g)=>this.format(p,g,i.lng,{...i,interpolationkey:s[1].trim()}),n.trim())),u+=e.slice(l,s.index)+_(n),l=d.lastIndex,this.regexp.lastIndex=0}return l?u+e.slice(l):e}},pt=o=>{let e=o.trim(),t=e.toLowerCase(),i={},s=e.indexOf("(");if(s>-1){t=e.slice(0,s).toLowerCase().trim();let n=e.lastIndexOf(")"),r=n>s?e.slice(s+1,n):e.slice(s+1);t==="currency"&&!r.includes(":")?i.currency||(i.currency=r.trim()):t==="relativetime"&&!r.includes(":")?i.range||(i.range=r.trim()):r.split(";").forEach(d=>{if(d){let[u,...l]=d.split(":"),h=l.join(":").trim().replace(/^'+|'+$/g,""),c=u.trim();i[c]||(i[c]=h),h==="false"&&(i[c]=!1),h==="true"&&(i[c]=!0),!isNaN(h)&&h.trim()!==""&&(i[c]=parseFloat(h))}})}return{formatName:t,formatOptions:i}},ft=1e3,Ie=o=>{let e=new Map;return(t,i,s)=>{let n=s;s?.interpolationkey&&s[s.interpolationkey]!==void 0&&(n={...s,[s.interpolationkey]:void 0});let r;try{r=i+JSON.stringify(n)}catch{return o(U(i),s)(t)}let a=e.get(r);return a||(a=o(U(i),s),e.size>=ft&&e.delete(e.keys().next().value),e.set(r,a)),a(t)}},gt=o=>(e,t,i)=>o(U(t),i)(e),de=class{constructor(e={}){this.logger=H.create("formatter"),this.options=e,this.init(e)}init(e,t={interpolation:{}}){e?.logger?.create&&(this.logger=e.logger.create("formatter")),this.formatSeparator=t.interpolation.formatSeparator||",";let i=t.cacheInBuiltFormats?Ie:gt;this.formats={number:i((s,n)=>{let r=new Intl.NumberFormat(s,{...n});return a=>r.format(a)}),currency:i((s,n)=>{let r=new Intl.NumberFormat(s,{...n,style:"currency"});return a=>r.format(a)}),datetime:i((s,n)=>{let r=new Intl.DateTimeFormat(s,{...n});return a=>r.format(a)}),relativetime:i((s,n)=>{let r=new Intl.RelativeTimeFormat(s,{...n});return a=>r.format(a,n.range||"day")}),list:i((s,n)=>{let r=new Intl.ListFormat(s,{...n});return a=>r.format(a)})}}add(e,t){this.formats[e.toLowerCase().trim()]=t}addCached(e,t){this.formats[e.toLowerCase().trim()]=Ie(t)}format(e,t,i,s={}){return!t||e==null?e:Ve(t,this.formatSeparator).reduce((a,d)=>{let{formatName:u,formatOptions:l}=pt(d);if(this.formats[u]){let h=a;try{let c=s?.formatParams?.[s.interpolationkey]||{},p=c.locale||c.lng||s.locale||s.lng||i;h=this.formats[u](a,p,{...l,...s,...c})}catch(c){this.logger.warn(c)}return h}else this.logger.warn(`there was no format function for ${u}`);return a},e)}},mt=1e3,yt=(o,e)=>{o.pending[e]!==void 0&&(delete o.pending[e],o.pendingCount--)},he=class extends z{constructor(e,t,i,s={}){super(),this.backend=e,this.store=t,this.services=i,this.languageUtils=i.languageUtils,this.options=s,this.logger=(i.logger||H).create("backendConnector"),this.waitingReads=[],this.maxParallelReads=s.maxParallelReads||10,this.readingCalls=0,this.maxRetries=s.maxRetries>=0?s.maxRetries:5,this.retryTimeout=s.retryTimeout>=1?s.retryTimeout:350,this.state={},this.failed=new Set,this.queue=[],this.backend?.init?.(i,s.backend,s),this.callbackApi=ae(this.backend),this.backend&&this.callbackApi===void 0&&(this.backend.read||this.backend.create)&&this.logger.deprecate("backend: set callbackApi to declare the calling convention (true: read(language, namespace, callback) and create(languages, namespace, key, fallbackValue, callback, options); false: both return a promise or a value); guessing it from the number of parameters is deprecated")}queueLoad(e,t,i,s){let n={},r={},a={},d={};return e.forEach(u=>{let l=!0;t.forEach(h=>{let c=`${u}|${h}`;!i.reload&&this.store.hasResourceBundle(u,h)?this.state[c]=2:!i.reload&&this.state[c]<0||(this.state[c]===1?r[c]===void 0&&(r[c]=!0):(this.state[c]=1,l=!1,r[c]===void 0&&(r[c]=!0),n[c]===void 0&&(n[c]=!0),d[h]===void 0&&(d[h]=!0)))}),l||(a[u]=!0)}),(Object.keys(n).length||Object.keys(r).length)&&this.queue.push({pending:r,pendingCount:Object.keys(r).length,loaded:{},errors:[],callback:s}),{toLoad:Object.keys(n),pending:Object.keys(r),toLoadLanguages:Object.keys(a),toLoadNamespaces:Object.keys(d)}}loaded(e,t,i){let s=e.split("|"),n=s[0],r=s[1];if(t&&this.emit("failedLoading",n,r,t),!t&&i&&this.store.addResourceBundle(n,r,i,void 0,void 0,{skipCopy:!0}),this.state[e]=t?-1:2,t&&i&&(this.state[e]=0),this.failed.delete(e),t&&(this.failed.add(e),this.failed.size>mt)){let u=this.failed.values().next().value;this.failed.delete(u),this.state[u]<1&&delete this.state[u]}let a={},d=[];if(this.queue.forEach(u=>{if(it(u.loaded,[n],r),yt(u,e),t&&u.errors.push(t),u.pendingCount===0&&!u.done){Object.keys(u.loaded).forEach(l=>{Object.prototype.hasOwnProperty.call(a,l)||(a[l]={});let h=u.loaded[l];h.length&&h.forEach(c=>{a[l][c]===void 0&&(a[l][c]=!0)})}),u.done=!0;try{u.errors.length?u.callback(u.errors):u.callback()}catch(l){d.push(l)}}}),this.queue=this.queue.filter(u=>!u.done),this.emit("loaded",a),d.length)throw d[0]}read(e,t,i,s=0,n=this.retryTimeout,r){if(!e.length)return r(null,{});if(this.readingCalls>=this.maxParallelReads){this.waitingReads.push({lng:e,ns:t,fcName:i,tried:s,wait:n,callback:r});return}this.readingCalls++;let a=(u,l)=>{if(this.readingCalls--,this.waitingReads.length>0){let h=this.waitingReads.shift();this.read(h.lng,h.ns,h.fcName,h.tried,h.wait,h.callback)}if(u&&l&&s<this.maxRetries){setTimeout(()=>{this.read(e,t,i,s+1,n*2,r)},n);return}r(u,l)},d=this.backend[i].bind(this.backend);if(this.callbackApi===!1||this.callbackApi===void 0&&d.length===2){let u;try{u=d(e,t)}catch(l){a(l);return}u&&typeof u.then=="function"?u.then(l=>a(null,l),a):a(null,u);return}return d(e,t,a)}prepareLoading(e,t,i={},s){if(!this.backend)return this.logger.warn("No backend was added via i18next.use. Will not load resources."),s&&s();f(e)&&(e=this.languageUtils.toResolveHierarchy(e)),f(t)&&(t=[t]);let n=this.queueLoad(e,t,i,s);if(!n.toLoad.length)return n.pending.length||s(),null;let r;if(n.toLoad.forEach(a=>{try{this.loadOne(a)}catch(d){r||(r={error:d})}}),r)throw r.error}load(e,t,i){this.prepareLoading(e,t,{},i)}reload(e,t,i){this.prepareLoading(e,t,{reload:!0},i)}loadOne(e,t=""){let i=e.split("|"),s=i[0],n=i[1];this.read(s,n,"read",void 0,void 0,(r,a)=>{r&&this.logger.warn(`${t}loading namespace ${n} for language ${s} failed`,r),!r&&a&&this.logger.log(`${t}loaded namespace ${n} for language ${s}`,a),this.loaded(e,r,a)})}saveMissing(e,t,i,s,n,r={},a=()=>{},d=this.newestCloneHasLoadedNamespace||this.services?.utils?.hasLoadedNamespace){if(d&&!d(t)){this.logger.warn(`did not save key "${i}" as the namespace "${t}" was not yet loaded`,"This means something IS WRONG in your setup. You access the t function before i18next.init / i18next.loadNamespace / i18next.changeLanguage was done. Wait for the callback or Promise to resolve before accessing it!!!");return}if(!(i==null||i==="")){if(this.backend?.create){let u={...r,isUpdate:n},l=this.backend.create.bind(this.backend);if(this.callbackApi===!1||this.callbackApi===void 0&&l.length<6)try{let h;this.callbackApi===!1||l.length===5?h=l(e,t,i,s,u):h=l(e,t,i,s),h&&typeof h.then=="function"?h.then(c=>a(null,c)).catch(a):a(null,h)}catch(h){a(h)}else l(e,t,i,s,a,u)}!e||!e[0]||this.store.addResource(e[0],t,i,s)}}},pe=()=>({debug:!1,initAsync:!0,ns:["translation"],defaultNS:["translation"],fallbackLng:!1,fallbackNS:!1,supportedLngs:!1,nonExplicitSupportedLngs:!1,load:"all",preload:!1,keySeparator:".",nsSeparator:":",pluralSeparator:"_",contextSeparator:"_",enableSelector:!1,partialBundledLanguages:!1,saveMissing:!1,updateMissing:!1,saveMissingTo:"fallback",saveMissingPlurals:!0,missingKeyHandler:!1,missingInterpolationHandler:!1,postProcess:!1,postProcessPassResolved:!1,returnNull:!1,returnEmptyString:!1,returnObjects:!1,joinArrays:!1,returnedObjectHandler:!1,parseMissingKeyHandler:!1,appendNamespaceToMissingKey:!1,appendNamespaceToCIMode:!1,overloadTranslationOptionHandler:o=>{let e={};if(typeof o[1]=="object"&&(e=o[1]),f(o[1])&&(e.defaultValue=o[1]),f(o[2])&&(e.tDescription=o[2]),typeof o[2]=="object"||typeof o[3]=="object"){let t=o[3]||o[2];Object.keys(t).forEach(i=>{e[i]=t[i]})}return e},interpolation:{escapeValue:!0,prefix:"{{",suffix:"}}",formatSeparator:",",unescapePrefix:"-",nestingPrefix:"$t(",nestingSuffix:")",nestingOptionsSeparator:",",maxReplaces:1e3,skipOnVariables:!0},cacheInBuiltFormats:!0}),De=o=>(f(o.ns)&&(o.ns=[o.ns]),f(o.fallbackLng)&&(o.fallbackLng=[o.fallbackLng]),f(o.fallbackNS)&&(o.fallbackNS=[o.fallbackNS]),o.supportedLngs&&!o.supportedLngs.includes("cimode")&&(o.supportedLngs=o.supportedLngs.concat(["cimode"])),o),Q=()=>{},Ee=o=>{let e=pe(),t={...e,...o};return t.interpolation={...e.interpolation,...o.interpolation},typeof t.overloadTranslationOptionHandler!="function"&&(t.overloadTranslationOptionHandler=e.overloadTranslationOptionHandler),t},Be=o=>{let e=[].concat(o.supportedLngs||[],o.preload||[]);e.push(...Object.keys(o.resources||{}));let t=o.fallbackLng;return f(t)||Array.isArray(t)?e.push(...[].concat(t)):t&&typeof t=="object"&&Object.keys(t).forEach(i=>{i!=="default"&&e.push(i),e.push(...[].concat(t[i]))}),e},V=(o,e)=>!f(e)||Xe(e)||o.configuredLngs?.has(e)?!1:(o.logger.once(`lng:${e}`,"warn",`refused the language code '${e.slice(0,64)}' from lng, changeLanguage(), the language detector, loadLanguages(), loadResources() or reloadResources(): it is not configured and has other characters than letters, digits, '-', '_', '@' and '.' (or '..', or more than 128). List it in supportedLngs to use it`),!0),He=1e3,St=(o,e)=>{let t=e.filter(s=>!o.configuredLngs?.has(s));if(t.length<=He)return e;let i=new Set(t.slice(0,t.length-He));return e.filter(s=>!i.has(s))},Me=(o,e,t)=>{!t||t==="cimode"||o.services.languageUtils.toResolveHierarchy(t).forEach(i=>{i!=="cimode"&&!e.includes(i)&&e.push(i)})},Tt=o=>{Object.getOwnPropertyNames(Object.getPrototypeOf(o)).forEach(t=>{typeof o[t]=="function"&&(o[t]=o[t].bind(o))})},fe=class o extends z{constructor(e={},t){if(super(),this.userOptions=De(e),this.options=Ee(this.userOptions),this.services={postProcessors:Object.create(null)},this.logger=new ee(null,this.options),this.modules={external:[]},Tt(this),t&&!this.isInitialized&&!e.isClone){if(!this.userOptions.initAsync)return this.init(e,t),this;setTimeout(()=>{this.init(e,t)},0)}}init(e={},t){this.isInitializing=!0,typeof e=="function"&&(t=e,e={}),e.defaultNS==null&&e.ns&&(f(e.ns)?e.defaultNS=e.ns:e.ns.includes("translation")||(e.defaultNS=e.ns[0])),De(e);let i={...this.userOptions,...e};this.options=Ee({...this.options,...e}),i.keySeparator!==void 0&&(this.options.userDefinedKeySeparator=i.keySeparator),i.nsSeparator!==void 0&&(this.options.userDefinedNsSeparator=i.nsSeparator),this.options.isClone||(this.configuredLngs=new Set([...this.configuredLngs||[],...Be(i)]));let s=u=>u?typeof u=="function"?new u:u:null;if(!this.options.isClone){this.logger.init(s(this.modules.logger),this.options);let{logger:u}=this;this.pendingWarnings?.forEach(p=>this.logger.warn(p)),this.pendingWarnings=void 0;let l;this.modules.formatter?l=this.modules.formatter:l=de;let h=new se(this.options,u);this.store=new te(this.options.resources,this.options,u);let c=this.services;c.logger=u,c.resourceStore=this.store,c.languageUtils=h,c.pluralResolver=new ce(h,{prepend:this.options.pluralSeparator},u),l&&(c.formatter=s(l),c.formatter.init&&c.formatter.init(c,this.options),this.options.interpolation.format=c.formatter.format.bind(c.formatter)),c.interpolator=new ne(this.options,u),c.utils={hasLoadedNamespace:this.hasLoadedNamespace.bind(this),reloadResources:this.reloadResources.bind(this)},c.backendConnector=new he(s(this.modules.backend),c.resourceStore,c,this.options),c.backendConnector.on("*",(p,...g)=>{this.emit(p,...g)}),this.modules.languageDetector&&(c.languageDetector=s(this.modules.languageDetector),c.languageDetector.init&&c.languageDetector.init(c,this.options.detection,this.options),c.languageDetector.async&&ae(c.languageDetector)===void 0&&this.logger.deprecate("languageDetector: set callbackApi to declare how the async detect() answers (true: detect(callback); false: detect() returns a promise); guessing it from the number of parameters is deprecated")),this.modules.i18nFormat&&(c.i18nFormat=s(this.modules.i18nFormat),c.i18nFormat.init&&c.i18nFormat.init(this)),this.translator=new ie(this.services,this.options),this.translator.on("*",(p,...g)=>{this.emit(p,...g)}),this.modules.external.forEach(p=>{p.init&&p.init(this)})}if(this.format=this.options.interpolation.format,t||(t=Q),this.options.fallbackLng&&!this.services.languageDetector&&!this.options.lng){let u=this.services.languageUtils.getFallbackCodes(this.options.fallbackLng);u.length>0&&u[0]!=="dev"&&(this.options.lng=u[0])}!this.services.languageDetector&&!this.options.lng&&this.logger.warn("init: no languageDetector is used and no lng is defined"),["getResource","hasResourceBundle","getResourceBundle","getDataByLanguage"].forEach(u=>{this[u]=(...l)=>this.store[u](...l)}),["addResource","addResources","addResourceBundle","removeResourceBundle"].forEach(u=>{this[u]=(...l)=>(this.store[u](...l),this)});let a=J(),d=()=>{let u=(l,h)=>{this.isInitializing=!1,this.isInitialized&&!this.initializedStoreOnce&&this.logger.warn("init: i18next is already initialized. You should call init just once!"),this.isInitialized=!0,this.options.isClone||this.logger.log("initialized",this.options),this.emit("initialized",this.options),a.resolve(h),t(l,h)};if((this.languages||this.isLanguageChangingTo)&&!this.isInitialized)return u(null,this.t.bind(this));this.changeLanguage(this.options.lng,u)};return this.options.resources||!this.options.initAsync?d():setTimeout(d,0),a}loadResources(e,t=Q){let i=t,s=f(e)&&!V(this,e)?e:this.language;if(typeof e=="function"&&(i=e),!this.options.resources||this.options.partialBundledLanguages){if(s?.toLowerCase()==="cimode"&&(!this.options.preload||this.options.preload.length===0))return i();let n=[],r=a=>Me(this,n,a);s?r(s):this.services.languageUtils.getFallbackCodes(this.options.fallbackLng).forEach(d=>r(d)),this.options.preload?.forEach?.(a=>r(a)),this.services.backendConnector.load(n,this.options.ns,a=>{!a&&!this.resolvedLanguage&&this.language&&this.setResolvedLanguage(this.language),i(a)})}else i(null)}reloadResources(e,t,i){let s=J();if(typeof e=="function"&&(i=e,e=void 0),typeof t=="function"&&(i=t,t=void 0),e)f(e)?V(this,e)&&(e=[]):e=e.filter(n=>!V(this,n));else{let n=Object.keys(this.services.backendConnector.state).map(r=>r.split("|")[0]);e=[...new Set([...this.languages||[],...n])].filter(r=>r!=="cimode")}return t||(t=this.options.ns),i||(i=Q),this.services.backendConnector.reload(e,t,n=>{s.resolve(),i(n)}),s}use(e){if(!e)throw new Error("You are passing an undefined module! Please check the object you are passing to i18next.use()");if(!e.type)throw new Error("You are passing a wrong module! Please check the object you are passing to i18next.use()");let t=i=>{if(this.modules[i]&&this.modules[i]!==e){let s=`use: this ${i} replaces the ${i} passed to an earlier use() call; only one ${i} is used per instance`;this.isInitializing||this.isInitialized?this.logger.warn(s):(this.pendingWarnings=this.pendingWarnings||[]).push(s)}this.modules[i]=e};return e.type==="backend"&&t("backend"),(e.type==="logger"||e.log&&e.warn&&e.error)&&(this.modules.logger=e),e.type==="languageDetector"&&t("languageDetector"),e.type==="i18nFormat"&&t("i18nFormat"),e.type==="postProcessor"&&(this.services.postProcessors[e.name]=e),e.type==="formatter"&&t("formatter"),e.type==="3rdParty"&&this.modules.external.push(e),this}hydrate(e,t){return this.options.isClone?this:this.services.resourceStore?(e&&!this.initializedStoreOnce&&(this.services.resourceStore.data=e,Object.values(e).forEach(i=>{Object.keys(i).forEach(s=>{this.options.ns.includes(s)||this.options.ns.push(s)})}),this.initializedStoreOnce=!0,this.isInitialized=!0),t&&!this.initializedLanguageOnce&&(this.changeLanguage(t),this.initializedLanguageOnce=!0),this):(this.logger.warn("hydrate: call init() first, the instance has no resource store yet"),this)}setResolvedLanguage(e){if(!(!e||!this.languages)&&!["cimode","dev"].includes(e)){for(let t=0;t<this.languages.length;t++){let i=this.languages[t];if(!["cimode","dev"].includes(i)&&this.store.hasLanguageSomeTranslations(i)){this.resolvedLanguage=i;break}}!this.resolvedLanguage&&!this.languages.includes(e)&&this.store.hasLanguageSomeTranslations(e)&&(this.resolvedLanguage=e,this.languages.unshift(e))}}changeLanguage(e,t){this.isLanguageChangingTo=e;let i=J();this.emit("languageChanging",e);let s=a=>{this.language=a,this.languages=this.services.languageUtils.toResolveHierarchy(a),this.resolvedLanguage=void 0,this.setResolvedLanguage(a)},n=(a,d)=>{d?this.isLanguageChangingTo===e&&(s(d),this.translator.changeLanguage(d),this.isLanguageChangingTo=void 0,this.emit("languageChanged",d),this.logger.log("languageChanged",d)):this.isLanguageChangingTo=void 0,i.resolve((...u)=>this.t(...u)),t&&t(a,(...u)=>this.t(...u))},r=a=>{!e&&!a&&this.services.languageDetector&&(a=[]);let{supportedLngs:d}=this.options;if(a&&!d){let h=[].concat(a).filter(c=>!V(this,c));h.length<[].concat(a).length&&(a=h)}let u=f(a)?a:a&&a[0],l=this.store.hasLanguageSomeTranslations(u)?u:this.services.languageUtils.getBestMatchFromCodes(f(a)?[a]:a);d&&V(this,l)&&(l=this.services.languageUtils.getBestMatchFromCodes([])),l&&(this.language||s(l),this.translator.language||this.translator.changeLanguage(l),this.services.languageDetector?.cacheUserLanguage?.(l)),this.loadResources(l,h=>{n(h,l)})};if(!e&&this.services.languageDetector&&!this.services.languageDetector.async)r(this.services.languageDetector.detect());else if(!e&&this.services.languageDetector&&this.services.languageDetector.async){let a=ae(this.services.languageDetector);a===!1||a===void 0&&this.services.languageDetector.detect.length===0?this.services.languageDetector.detect().then(r):this.services.languageDetector.detect(r)}else r(e);return i}getFixedT(e,t,i,s){let n=s?.scopeNs,r=(a,d,...u)=>{let l;typeof d!="object"?l=this.options.overloadTranslationOptionHandler([a,d].concat(u)):l={...d},l.lng=l.lng||r.lng,l.lngs=l.lngs||r.lngs;let h=l.ns!==void 0&&l.ns!==null;l.ns=l.ns||r.ns,l.keyPrefix!==""&&(l.keyPrefix=l.keyPrefix||i||r.keyPrefix);let c={...this.options,...l};Array.isArray(n)&&!h&&(c.ns=n),typeof l.keyPrefix=="function"&&(l.keyPrefix=j(l.keyPrefix,c));let p=this.options.keySeparator||".",g;return l.keyPrefix&&Array.isArray(a)?g=a.map(v=>(typeof v=="function"&&(v=j(v,c)),`${l.keyPrefix}${p}${v}`)):(typeof a=="function"&&(a=j(a,c)),g=l.keyPrefix?`${l.keyPrefix}${p}${a}`:a),this.t(g,l)};return f(e)?r.lng=e:r.lngs=e,r.ns=t,r.keyPrefix=i,r}t(...e){return this.translator?this.translator.translate(...e):(this.logger.warn("t: called before init(); returning an empty string"),"")}exists(...e){return this.translator?.exists(...e)}setDefaultNamespace(e){this.options.defaultNS=e,this.translator?.options&&(this.translator.options.defaultNS=e)}hasLoadedNamespace(e,t={}){if(!this.isInitialized)return this.logger.warn("hasLoadedNamespace: i18next was not initialized",this.languages),!1;if(!this.languages||!this.languages.length)return this.logger.warn("hasLoadedNamespace: i18n.languages were undefined or empty",this.languages),!1;let i=t.lng||this.resolvedLanguage||this.languages[0],s=this.options?this.options.fallbackLng:!1,n=this.languages[this.languages.length-1];if(i.toLowerCase()==="cimode")return!0;let r=(u,l)=>{let h=this.services.backendConnector.state[`${u}|${l}`];return h===-1||h===0||h===2};if(t.precheck){let u=t.precheck(this,r);if(u!==void 0)return u}if(this.hasResourceBundle(i,e)||!this.services.backendConnector.backend||this.options.resources&&!this.options.partialBundledLanguages)return!0;let{languageUtils:a}=this.services,d=t.lng?a.isSupportedCode(i)&&a.toResolveHierarchy(i,!1)[0]:i;return!!((!d||r(d,e))&&(!s||r(n,e)))}loadNamespaces(e,t){let i=J();return!this.options.ns||!this.services.backendConnector?(t&&t(),Promise.resolve()):(f(e)&&(e=[e]),e.forEach(s=>{this.options.ns.includes(s)||this.options.ns.push(s)}),this.loadResources(s=>{i.resolve(),t&&t(s)}),i)}loadLanguages(e,t){let i=J();f(e)&&(e=[e]);let s=this.options.preload||[],n=e.filter(d=>!s.includes(d)&&!V(this,d)&&this.services.languageUtils.isSupportedCode(d));if(!n.length)return t&&t(),Promise.resolve();this.options.preload=St(this,s.concat(n));let r=d=>{i.resolve(),t&&t(d)};if(this.options.resources&&!this.options.partialBundledLanguages)return r(null),i;let a=[];return n.forEach(d=>Me(this,a,d)),this.services.backendConnector.load(a,this.options.ns,d=>{!d&&!this.resolvedLanguage&&this.language&&this.setResolvedLanguage(this.language),r(d)}),i}dir(e){if(e||(e=this.resolvedLanguage||(this.languages?.length>0?this.languages[0]:this.language)),!e)return"ltr";try{let s=new Intl.Locale(e);if(s&&s.getTextInfo){let n=s.getTextInfo();if(n&&n.direction)return n.direction}}catch{}let t=["ar","shu","sqr","ssh","xaa","yhd","yud","aao","abh","abv","acm","acq","acw","acx","acy","adf","ads","aeb","aec","afb","ajp","apc","apd","arb","arq","ars","ary","arz","auz","avl","ayh","ayl","ayn","ayp","bbz","pga","he","iw","ps","pbt","pbu","pst","prp","prd","ug","ur","ydd","yds","yih","ji","yi","hbo","men","xmn","fa","jpr","peo","pes","prs","dv","sam","ckb"],i=this.services?.languageUtils||new se(pe());return e.toLowerCase().indexOf("-latn")>1?"ltr":t.includes(i.getLanguagePartFromCode(e)?.toLowerCase())||e.toLowerCase().indexOf("-arab")>1?"rtl":"ltr"}static createInstance(e={},t){let i=new o(e,t);return i.createInstance=o.createInstance,i}cloneInstance(e={},t=Q){let i=e.forkResourceStore;i&&(e={...e},delete e.forkResourceStore);let s={...this.options,preload:!1,...e,isClone:!0},n=new o(s);if(n.logger=e.debug!==void 0||e.prefix!==void 0?this.logger.clone(e):this.logger,["store","language"].forEach(a=>{n[a]=this[a]}),n.services={...this.services},n.services.postProcessors=Object.create(this.services.postProcessors),n.services.utils={...n.services.utils,hasLoadedNamespace:n.hasLoadedNamespace.bind(n),reloadResources:n.reloadResources.bind(n)},i){let a=u=>{let l=Array.isArray(u)?[...u]:{...u};return Object.keys(l).forEach(h=>{l[h]&&typeof l[h]=="object"&&(l[h]=a(l[h]))}),l},d=a(this.store.data);n.store=new te(d,s,this.logger),n.services.resourceStore=n.store}if(e.interpolation){let d={...pe().interpolation,...this.options.interpolation,...e.interpolation},u={...s,interpolation:d};n.services.interpolator=new ne(u,this.logger)}return n.configuredLngs=new Set([...this.configuredLngs||[],...Be(e)]),n.translator=new ie(n.services,s),n.translator.on("*",(a,...d)=>{n.emit(a,...d)}),n.init(s,t),n.translator.options=s,n.translator.backendConnector.newestCloneHasLoadedNamespace=n.hasLoadedNamespace.bind(n),n}toJSON(){return{options:this.options,store:this.store,language:this.language,languages:this.languages,resolvedLanguage:this.resolvedLanguage}}},R=fe.createInstance(),xt=R.createInstance,Ot=R.dir,Ft=R.init,Lt=R.loadResources,Nt=R.reloadResources,Pt=R.use,It=R.changeLanguage,Dt=R.getFixedT,Et=R.t,Bt=R.exists,Ht=R.setDefaultNamespace,Mt=R.hasLoadedNamespace,$t=R.loadNamespaces,Vt=R.loadLanguages;var Ue={"ui.viewTheCurrentSessionToolCallsAndSubagentExecutionFlow":"查看当前会话、工具调用与子代理执行流程","ui.flowglass":"流镜","ui.openTheWorkspaceToolbox":"打开工作区工具箱","ui.toolbox":"工具箱","ui.drawer":"抽屉","ui.theFlowglassSidebarHostIsTemporarilyUnavailable":"流镜右侧栏承载暂不可用。","ui.auto":"自动","ui.noRunningToolsInThisCategory":"该分类暂无运行中的工具","ui.noMatchingTools":"无匹配工具","ui.theManagePageManageButtonAtTheTopRightLets":"」；管理页（右上角管理按钮）可把节点拖到别的分类","ui.category":"分类「","ui.totalMatchesNameId":" 个，匹配名称 / ID）","ui.searchTools":"搜索工具（共 ","ui.manage":" · 管理","ui.backToLatest":"↓ 回到最新","ui.smoothlyReturnToTheLatestContentInThisPanel":"平滑回到当前面板的最新内容","ui.loadingPanel":"加载面板…","ui.resync":"重新同步","ui.noToolsYetToolPluginsEGJiraAppearHere":`暂无工具
运行工具插件（如 Jira）后自动出现在这里；已停止的插件可在右上角管理按钮里重新启动`,"ui.thisToolboxBundleIsNotMountedInTheCurrentWorkspace":`当前工作区暂未挂载本工具箱合集
切换到一个有效工作区后自动加载；本工作区下不显示工具`,"ui.noDshDynamicToolboxDetectedInTheCurrentWorkspaceSwitch":`当前工作区未检测到 dsh-dynamic-toolbox
切换到一个包含工具箱的工作区后自动加载；本工作区下不显示工具`,"ui.running":" 运行","format.countSeparator":" 个 · ","ui.clickToCollapseExpandDropANodeOnThisHeading":"点击折叠/展开；拖节点到此标题上即改分类（与导航行联动）","ui.startThisPlugin":"启动该插件","ui.stopThisPlugin":"停止该插件","ui.thisDshLacksTheStopApiStopfrompanelCannotStop":"当前 DSH 缺少停止接口（stopFromPanel），无法停止","ui.hasAClientHalfUseTheCordisPanel":"含 Client 半，请到 Cordis 面板操作","ui.restart":"重跑","ui.restartReloadTheImplementationFromDiskClickThisAfterEditing":"重跑（重新从磁盘加载实现，改完代码点这个）","ui.offAfterRebuild":"重启后关闭","ui.startAfterRebuild":"重启后启动","ui.defaultStartStateForTheNextRebuildStartStopMemory":"下次重建的默认启停（启停记忆）——点击切换；只改记忆，不动当前运行状态","ui.stopped":"已停止","ui.running2":"运行中","ui.dragOntoACategoryHeadingToRecategorize":"拖拽到分类标题上调整归属","ui.noDynamicPlugins":"暂无动态插件","ui.theSwitchTrulyStopsStartsThePluginSameAsThe":"开关 = 真停 / 真启插件（等同 Cordis 面板的停止/运行，两处状态同步），同时写入本合集的启停记忆；「重启后」pill = 下次启动的默认启停，点击切换、只改记忆不动当前状态。停止后 Tab 级联消失，启动后约 0.5s 自动挂回。含 Client 半的插件请到 Cordis 面板操作。","ui.theSwitchTrulyStopsStartsThePluginSameAsThe2":"开关 = 真停 / 真启插件（等同 Cordis 面板的停止/运行，两处状态同步），同时写入启停记忆 .dsh-dynamic-toolbox/toolbox-plugins.json；「重启后」pill = 下次重建的默认启停，点击切换、只改记忆不动当前状态。停止后 Tab 级联消失，启动后约 0.5s 自动挂回。含 Client 半的插件（框架）请到 Cordis 面板操作。","ui.copyCsv":"复制 CSV","ui.copyFailed":"复制失败: ","ui.noClipboardApiInThisEnvironment":"当前环境无剪贴板 API","ui.tools":" 个工具）","ui.ledgerCsvCopied":"台账 CSV 已复制（","ui.copyLedgerSummaryCsvToolCallsOutputTokensErrors":"复制台账汇总 CSV（tool,calls,output_tokens,errors）","ui.failed":" 次","format.failurePrefix":" · 失败 ","ui.callS":" 次 · 输出 ","format.successPrefix":"：成功 ","ui.callS2":" 次 / ","ui.today":"；今日 ","ui.aiUsageLast100LedgerEntries":"AI 用量（台账最近 100 条）：共 ","ui.failed2":" / 失败 ","ui.keptOff":" / 关闭 ","ui.started":" / 启动 ","ui.defined":" · 定义 ","ui.runsHoverForDetailsRedFailures":" 次，悬停看详情；红 = 有失败）","ui.rebuildDurationsLast":"重建耗时（最近 ","ui.appearanceThemeAccentFontSizeAppliedInstantlyAndRemembered":"外观（主题 / 主色 / 字号，即时生效并记住）","ui.filterPluginsByNameId":"按名称 / ID 过滤插件","ui.hideCordisplugin":"隐藏CordisPlugin","ui.currentlyHiding":"；当前隐藏 ","ui.hideHeadlessHostOnlyPluginsInTheBottomLeftCordis":"隐藏左下角 Cordis 面板里的无界面（Host-only）插件（管理页清单不受影响）；亮起为隐藏中，再次点击恢复","ui.stopAll":"全部停止","ui.hideAllHeadlessHostOnlyToolsAndShowOnlyPlugins":"隐藏全部无界面（Host-only）工具，只显示含界面的插件；再次点击恢复","ui.restartAll":"全部重跑","ui.restartAllRunningHostOnlyPluginsAppliesEditedToolCode":"重跑全部运行中的 Host-only 插件（改完多个工具代码一键生效；停着的不动）","ui.startAll":"全部启动","ui.restoreCompiledManifest":"恢复编译清单","ui.rebuildFromPluginsJson":"从 plugins.json 重建/补齐","ui.rebuilding":"重建中…","ui.buildBundleRestoreDefineRunFromTheFrozenManifestDoes":"编译合集：从固化的功能清单恢复 define/run（不读磁盘）","format.closeParenthesis":"）","format.openParenthesis":"（","ui.dragToResize":"拖拽调整大小","ui.dragToResizeHeight":"拖拽调整高度","ui.dragToResizeWidth":"拖拽调整宽度","ui.close":"关闭","ui.dockToTheRight":"停靠到右侧","ui.switchToFloating":"切换为浮动","ui.switchToThreeColumnDockSqueezesTheChatAreaLeft":"切换到三栏停靠（挤压聊天区，左中右并列）","ui.managePlugins":"管理插件","ui.managePluginsStopStart":"管理插件（停止/启动）","ui.backToToolPanel":"返回工具面板","ui.pictureInPicture":"画中画","ui.pictureInPicturePutTheToolboxInASeparateSmall":"画中画：把工具箱放到独立小窗（脱离主窗口，可拖到任意位置）","ui.toggleLightDarkTheme":"切换明暗主题","ui.switchToDarkTheme":"切换到暗色主题","ui.switchToLightTheme":"切换到亮色主题","ui.finishRecovery":"结束恢复","ui.stopThisRecoveryCreatedSessionsAndMessagesAreKeptUnknown":"停止本次恢复，已创建的会话与消息保留；未知结果仍需在会话中核对。","ui.verifyUnknownResults":"核对未知结果","ui.retryFailedItemsOnly":"仅重试明确失败项","ui.viewSession":"查看会话","ui.unknownState":"状态未知","ui.unknown":"结果未知","ui.failed3":"失败","ui.done":"已完成","ui.inProgress":"进行中","ui.waiting":"等待","ui.send":"发送","ui.configure":"配置","ui.create":"创建","ui.branch":"分支 ","ui.backToSourceSession":"返回来源会话","ui.someSessionsAreNotRegisteredInTheConcurrentRecordYet":"部分会话尚未登记到并发记录。返回来源会话后，核对结果可补登记。","ui.branchSendResults":"分支发送结果","ui.saveLocally":"保存到本地","ui.includeSummariesOfCurrentlyVisibleNodesCheckThePreview":"包含当前可见节点摘要（请检查预览）","ui.nodeSnapshotSvg":"节点快照 SVG","ui.diagnosticJson":"诊断摘要 JSON","ui.format":"格式","ui.visibleNodesInTheCurrentViewportByDefaultOnlyNode":" 个可见节点。默认只包含节点类型、状态、位置和计数。","ui.exportScope":"导出范围：当前视口内 ","ui.confirmAppendToDraft":"确认带入草稿","ui.failedToAppend":"带入失败：","ui.appendedTheSourcedConclusionsToTheTargetDraft":"已追加带来源的结论到目标草稿。","ui.chooseASession":"选择会话","ui.targetSession":"目标会话","ui.belowIsADeterministicExcerptOfTheCompletedConclusionsBranch":"以下为已完成结论的确定性摘录。保留各分支来源；内容将在你确认后追加到所选会话草稿。","ui.deleteBookmark":"删除标记","ui.failedToDeleteBookmark":"删除标记失败：","ui.editNote":"编辑备注","ui.jumpTo":"定位","ui.node":"节点 ","ui.noBookmarksYetOpenANodeSDetailsToBookmark":"还没有标记。打开节点详情后可标记重要内容。","ui.saveBookmark":"保存标记","ui.noteOptional":"备注（可选）","ui.node2":" · 节点 ","ui.failedToSaveBookmark":"标记保存失败：","ui.localExportPreview":"本地导出预览","ui.bringIntoSession":"带入会话","ui.branchConclusionPreview":"分支结论预览","ui.nodeBookmarks":"节点标记","ui.clear":"清除","ui.sendNow":"直接发送","ui.sendDirectlyToTheTargetSessionsQueuedWhileRunningStarts":"直接向目标会话发送（运行中排队、空闲立即开工）","ui.bringIntoDraft":"带入草稿","ui.appendContentToTheTargetSessionsInputDraftsNoAuto":"把内容追加到目标会话输入区草稿（不自动发送）","ui.targetSessionS":" 个目标会话","ui.selected":"已选 ","ui.relaySourceSession":"带入来源会话：","ui.joinRun":"加入分支","ui.createJoin":"新建并加入","ui.cancel":"取消","ui.notInTheConcurrentRunSWorkspace":"不在当前并发的工作区","ui.pickSessionsToJoinTheConcurrentRunGroupedByWorkspace":"按工作区分组选择要加入并发的会话","ui.sessionS":" 个会话","ui.addToCurrentConcurrentRun":"添加到当前并发 · ","ui.appendToTheTargetSessionDraftWithoutSending":"追加到目标会话草稿，不自动发送","ui.sessionsGroupedByWorkspace":"按工作区分组的会话","ui.itemS":" 项","ui.bringIntoSession2":"带入会话 · ","ui.clearSelection":"清除框选","ui.newSessionFromSelectionWritesOnlyTheSelectedContentInto":"所选新会话：只写入框选内容草稿，不继承其他历史","ui.enterZenNativeFullscreen":"进入 Zen 原生全屏","ui.exitZenNativeFullscreenEsc":"退出 Zen 原生全屏（Esc）","ui.resetTo100":"恢复 100%","ui.zoomTheFlowCanvasHeaderAndScrollAreaKeepTheir":"缩放流镜画布，不改变 header 和滚动区尺寸","ui.failedToJoinTheCurrentConcurrentRun":"加入当前并发失败: ","ui.joinedTheCurrentConcurrentRun":"已加入当前并发","ui.joiningTheCurrentConcurrentRun":"正在加入当前并发…","ui.otherSessions":"其他会话","ui.failedToCreateAndJoin":"新建并加入失败: ","ui.startAllFailed":"同时开始失败: ","ui.playbackIsReadOnlyExitReplayBeforeCreatingBranches":"回放为只读，请先退出回放再创建分支。","ui.visibleNodesInTheCurrentViewport":"当前视口中的可见节点","ui.flowglassSnapshotOfCurrentlyVisibleNodes":"Flowglass 当前可见节点快照","ui.tool":"工具","ui.mapNode":"关系节点","ui.failedToReadConclusions":"结论读取失败：","ui.source":`
来源：`,"ui.branch2":"## 分支 ","ui.completedConclusionUnavailableOrNodeChanged":"已完成结论不可用或节点已变化：","ui.sourceRoundMisaligned":"来源轮次未对齐","ui.select24CompletedConclusionsToCompare":"请选择 2–4 条已完成结论进行对比。","ui.playbackIsReadOnlyExitReplayBeforeRunningTasks":"回放为只读，请先退出回放再执行任务。","ui.copyContentToClipboard":"复制内容到剪贴板","ui.copyFailed2":"复制失败","ui.copied":"已复制","ui.rebuildError":"重建异常: ","ui.allPluginsInPluginsJsonAlreadyExistNoRebuildNeeded":"plugins.json 内插件均已存在，无需重建","ui.msPayloadReadDefineRunSerial":"ms（payload 读盘 + define + run 串行）","ui.took":"耗时: ","format.semicolon":"；","ui.failed4":"失败: ","format.listSeparator":"、","ui.keptOffStartStopMemory":"保持关闭（启停记忆）: ","ui.skippedAlreadyDefinedFrameworkItself":"跳过（已定义/框架自身）: ","ui.started2":"已启动: ","ui.newlyDefined":"新定义: ","ui.rebuildRequestReturnedNoResponse":"重建请求无响应","ui.batchRestartError":"批量重跑异常: ","ui.noRunningHostOnlyPlugins":"没有运行中的 Host-only 插件","ui.skippedHasAClientHalfUseTheCordisPanel":"跳过（含 Client 半，需到 Cordis 面板）: ","ui.panelBodiesSuchAsPreviewDiffWereResetWithTheir":"（面板大本体如预览/diff 已随闭包重置）","ui.restarted":"已重跑: ","ui.batchRestartReturnedNoResponse":"批量重跑无响应","ui.defaultStartStateError":"默认启停设置异常: ","ui.failedToSetDefaultStartState":"默认启停设置失败","ui.batchOperationError":"批量操作异常: ","ui.noPluginsToOperateOn":"没有可操作的插件","ui.stopped2":"已停止: ","ui.batchOperationReturnedNoResponse":"批量操作无响应","ui.pluginRestartError":"插件重跑异常: ","ui.failedToRestartPlugin":"插件重跑失败","ui.pluginOperationError":"插件操作异常: ","ui.pluginOperationFailed":"插件操作失败","ui.panelRequestError":"面板请求异常: ","ui.failedToLoadPanel":"面板加载失败","ui.characterS":" 字符","ui.copied2":"已复制 ","ui.flowglassSwitchedButHarnessFollowFailed":"Flowglass 已切换，但 Harness 跟随失败: ","ui.panelRequestTimedOut5s":"面板请求超时（5s）","ui.failed5":" 个失败：","format.comma":"，","ui.appendedToDraftsOf":"已带入草稿 ","ui.sentDirectlyTo":"已直接发送 ","ui.appendingToTheSelectedSessionsDrafts":"正在带入选中会话草稿…","ui.sendingDirectlyToTheSelectedSessions":"正在直接发送到选中会话…","ui.pickAtLeastOneTargetSessionFirst":"先点选至少一个目标会话","ui.enterATaskFirstOrClickACardSTo":"先输入任务，或点卡片的 ⇪ 带入它的最新结论","ui.createdAndJoinedSession":"已新建并加入 Session ","ui.joinedTheCurrentConcurrentRunNewSession":"加入当前并发 · 新会话","ui.creatingASessionAndJoiningTheCurrentConcurrentRun":"正在新建 Session 并加入当前并发…","ui.thisVersionDoesNotSupportCreatingSessions":"当前版本不支持新建 Session","ui.forkingThisRoundFailed":"本轮分支失败: ","ui.compareBranches":" 对比分支","ui.created1":" 轮建立 1→","ui.fromRound":"已从第 ","ui.branches":" 轮分支","ui.round":"第 ","ui.branch3":" 轮 · 分支 ","ui.branches2":" 分支…","ui.creating1":" 轮创建 1→","ui.forkingFromRound":"正在从第 ","ui.failed6":" 个：","format.failureComma":"，失败 ","format.roundCompleted":" 轮完成 ","ui.finishedForkingRound":"已从第 ","ui.concurrentRun":" 轮并发","format.roundExecuting":" 轮执行 ","ui.thisRoundNeedsAtLeastTwoForkableSessions":"本轮至少需要两个可分支的会话","ui.thisHarnessVersionDoesNotSupportSessionForking":"Harness 当前版本不支持会话分支","ui.verifiedAvailableEventsBranchesWithoutAReliableReceiptStayUnknown":"已核对可用事件；未找到可靠回执的分支保留未知状态，不会重复发送。","ui.exitReadOnlyReplayBeforeRetryingTheSend":"请先退出只读回放再恢复发送。","ui.sessions":" 个会话","ui.createdInTheCurrentWorkspaceAndStarted":"已在当前工作区新建并开工 ","ui.forkedFromTheCurrentSessionAndStarted":"已从当前会话分叉并开工 ","ui.branches3":" 个分支","ui.continuedCurrent":"已继续当前 ","ui.created":"，新建 ","ui.startedWithTheCurrentSession":"已沿用当前会话开工","ui.resultUnknownNeedsVerification":"结果未知，需核对","format.colon":"：","ui.sessionsInTheCurrentWorkspaceAndStarting":" 个会话并开工…","ui.creating":"正在在当前工作区新建 ","ui.sessionsFromTheCurrentSessionAndStarting":" 个会话并开工…","ui.forking":"正在从当前会话分叉 ","ui.branches4":" 个分支…","ui.continuingCurrent":"正在继续当前 ","ui.moreBranches":" 个分支）…","ui.startingWithTheCurrentSessionCreating":"正在沿用当前会话开工（再新建 ","ui.startAllFailedSessionCreationIsUnavailable":"同时开始失败：缺少新建会话能力","ui.thisHarnessVersionDoesNotSupportCreatingConcurrentSessions":"Harness 当前版本不支持新建并发会话","ui.startAllFailedSessionForkingIsUnavailable":"同时开始失败：缺少会话分支能力","ui.thisHarnessVersionDoesNotSupportForkingExistingSessions":"Harness 当前版本不支持从已有会话分支","ui.startAllFailedHarnessSessionServiceIsUnavailable":"同时开始失败：Harness 会话服务不可用","ui.harnessSessionServiceIsUnavailable":"Harness 会话服务不可用","ui.resolveThePreviousTaskSFailuresOrUnknownResultsBefore":"请先处理上次任务的失败或未知结果，再创建下一次任务。","ui.enterOneSharedTaskBeforeStartingAllAtOnce":"先输入同一个任务再同时开始","ui.playbackIsReadOnlyExitReplayBeforeSending":"回放为只读，请先退出回放再发送。","ui.followCurrent":"跟随当前","ui.concurrentTask":"并发任务","ui.failedToRenameSession":"会话重命名失败","ui.selectmodelWasRejected":"selectModel 被拒绝","ui.modelSelectionChannelIsUnavailable":"模型选择通道不可用","ui.noSendAcknowledgmentReceived":"未收到发送回执","ui.sessionUnavailableOrNotOnline":"会话不可用或未上线","ui.failedToAppend2":"带入失败: ","ui.appendedToTheTargetSessionDraft":"已追加到目标会话草稿","ui.preparingAndAppendingTheSelection":"正在整理并带入选中内容…","ui.chooseATargetSessionFirst":"请选择目标会话","ui.failedToCreateSession":"新建会话失败: ","ui.createdANewSessionDraftContainingOnlyTheSelection":"已创建只包含框选内容的新会话草稿","ui.creatingANewSessionFromTheSelection":"正在用框选内容创建新会话…","ui.thisHarnessVersionDoesNotSupportCreatingBlankSessions":"Harness 当前版本不支持创建空白会话","ui.targetSessionInputAreaIsUnavailable":"目标会话的输入区不可用","ui.targetSessionUiBindingIsUnavailable":"目标会话的 UI 绑定不可用","ui.thisHarnessDoesNotSupportCrossSessionDraftWritesMissing":"当前 Harness 不支持跨会话草稿写入（缺少 uiSession 解析器）","ui.thisHarnessDoesNotSupportCrossSessionDraftWritesMissing2":"当前 Harness 不支持跨会话草稿写入（缺少 uiSession 绑定服务）","ui.unableToReadTheSelection":"无法读取选中内容","ui.selectFlowCardsFirst":"请先框选流程卡片","ui.forkFailed":"分支失败: ","ui.forkedSessionCreated":"已创建分支会话","ui.creatingForkedSession":"正在创建分支会话…","ui.joinedTheCurrentConcurrentRun2":"已加入当前并发：","ui.notInTheCurrentWorkspace":"不在当前工作区","ui.currentConcurrentRunIsFull":"当前并发已满","ui.alreadyInTheCurrentConcurrentRun":"已在当前并发中","ui.noActiveConcurrentRun":"暂无当前并发","ui.joinCurrentConcurrentRun":"加入当前并发分支","ui.markdownPreview":"Markdown 预览","ui.theBrowserRefusedNativeFullscreenFallingBackToViewportZen":"浏览器拒绝原生全屏，已回退到视口 Zen 模式","ui.synced":"已同步","ui.updating":"更新中","ui.syncPaused":"已暂停同步","ui.syncFailed":"同步失败","ui.enlarge":"⤢ 放大","ui.restore":"⤡ 还原","ui.closePictureInPictureAndReturnToTheMainWindow":"关闭画中画，回主窗口抽屉","ui.backToMainWindow":"✕ 回主窗口","ui.enlargeTo7288OfTheScreenClickAgainTo":"放大到屏幕 72%×88%（再点还原）","ui.pictureInPictureMirrorsTheMainWindowInteractionsSyncLive":" · 画中画（内容与主窗口一致，操作实时同步）","ui.pictureInPicture2":" · 画中画","ui.saveSettings":"保存设置","ui.discardChanges":"放弃更改","ui.noDisplayRulesYetAfterSavingAnEmptyListA":"当前没有显示规则。保存空列表后，刷新也不会恢复默认规则。","ui.confirmRestore":"确认恢复","ui.restoreBuiltInRules":"恢复内置规则","ui.replacesTheCurrentRuleListTakesEffectAfterSavingSettings":"将替换当前规则列表，保存设置后生效。","ui.addRule":"添加规则","ui.matchedInOrderFirstHitWinsDefaultAndCustomRules":"按顺序匹配，首条命中生效；默认规则和自定义规则都可关闭、编辑或删除。","ui.toolDisplayRules":"工具显示规则","ui.10Seconds":"10 秒","ui.5Seconds":"5 秒","ui.2Seconds":"2 秒","ui.1Second":"1 秒","ui.pollingOff":"关闭轮询","ui.eventPushesStillApplyOffMeansEventDrivenRefreshOnly":"事件推送仍然生效；关闭表示只使用事件驱动刷新。","ui.pollingRefresh":"轮询刷新","ui.map":"关系图","ui.compare":"对比","ui.overview":"概览","ui.usedWhenNoSavedViewExistsExistingViewsAreKept":"没有已保存历史视图时采用；已有视图保持不变。","ui.defaultConcurrentTasksView":"并发任务默认视图","ui.4Branches":"4 个分支","ui.3Branches":"3 个分支","ui.2Branches":"2 个分支","ui.usedTheFirstTimeANewSessionOpensTheConcurrent":"新会话第一次打开并发开工台时使用。","ui.defaultBranchCount":"默认分支数量","ui.enableConcurrentTasks":"启用并发任务","ui.hidesTheConcurrentTasksEntryWhenOffAndReturnsTo":"关闭后隐藏并发任务入口，并返回当前会话。","ui.autoOpenOnSessionSwitch":"切换会话时默认打开流镜","ui.autoOpenOnSessionSwitchHelp":"选择其他会话时自动打开流镜。关闭后可从右侧栏手动打开；已打开的标签不会被关闭。","ui.behaviorConcurrentTasks":"行为与并发任务","ui.resetTo203545":"恢复 20 / 35 / 45","ui.total100":"合计 100%","ui.tools2":"工具","ui.main":"主干","ui.subagents":"子代理","ui.laneWidth":"列宽百分比","ui.draggingAnyHandleRebalancesTheOtherTwoColumnsTheThree":"拖动任意圆点会自动联动另外两列，三列宽度始终合计 100%。","ui.layout":"布局","ui.settingsAreStoredOnlyInThisBrowserBuiltInDefault":"配置仅保存在当前浏览器；内置默认规则随插件包发布，自定义规则不会写入 Git 或 npm 包。","ui.flowglassSettings":"Flowglass 设置","ui.color":"颜色","ui.optional":"可留空","ui.badge":"徽章","ui.matchesAnySubcommandWhenEmpty":"为空时匹配任意子命令","ui.subcommandsCommaSeparated":"子命令（逗号分隔）","ui.displayName":"显示名称","ui.executablesCommaSeparated":"可执行文件（逗号分隔）","ui.rawToolsCommaSeparated":"原始工具（逗号分隔）","ui.rawToolName":"原始工具名","ui.preview":"显示预览：","ui.anySubcommand":" · 任意子命令","ui.noExecutablesSet":"尚未设置可执行文件","ui.delete":"删除","ui.deleteRule":"删除规则 {{title}}","ui.edit":"编辑","ui.collapse":"收起","ui.editRule":"编辑规则 {{title}}","ui.moveDown":"下移","ui.moveRuleDown":"下移规则 {{title}}","ui.moveUp":"上移","ui.moveRuleUp":"上移规则 {{title}}","ui.enableRule":"启用规则 ","ui.unnamedRule":"未命名规则","ui.settingsSavedAndAppliedToFlowglassInThisBrowser":"设置已保存，并已应用到当前浏览器中的流镜。","ui.appearanceThemeAccentFontSize":"外观（主题 / 主色 / 字号）","ui.inFullInputSeq12OutFullOutputTextDetail":`入 · 完整传入 {"seq": 12}
出 · 完整返回 文本详情示例 Aa123`,"ui.uiTextAa123ButtonsLabelsMessagePreview":"界面文字 Aa123 — 按钮 / 标签 / 消息预览","ui.previewUpdatesAsYouDragTheSliders":"预览（拖动滑杆即时变化）","ui.resetToDefault350px":"恢复默认 350px","ui.default":"默认","ui.inspectorWidthAlsoAdjustableByDraggingItsLeftEdgeRemembered":"详情侧拉框宽度（拖侧拉框左缘也可调，自动记忆）","ui.detailWidth":"详情宽度","ui.detailFontSize":"详情字号","ui.uiFontSize":"界面字号","ui.custom":"✕ 自定义","ui.clearCustomAccentAndReturnToTheThemePreset":"清除自定义主色，回到主题预设","ui.customAccentOverridesThemePresets":"自定义主色（优先于主题预设）","ui.amber":"暖橙","ui.teal":"青绿","ui.amberFromTheOldThemePlugin":"暖橙（原主题插件色）","ui.tealFromTheOldThemePlugin":"青绿（原主题插件色）","ui.builtInDefaultBlue":"内置默认蓝","ui.theme":"主题","ui.builtInDefault":"% = 内置默认）","ui.scaling":"缩放（","ui.fontPreviewCurrentSessionConcurrentTasksLatestConclusion":"字号预览：当前会话 · 并发任务 · 最新结论","ui.reset":"恢复默认","ui.flowFontSize":"流镜字号","ui.scalesFlowglassTitlesNodesButtonsAndHelperTextAtOnce":"统一调整流镜标题、节点、按钮与说明文字；即时生效并保存在当前浏览器。","ui.system":"系统","ui.session":"会话","ui.development":"开发","ui.box":"箱","ui.toolbox2":"（工具集）","ui.localSettingsAreNotSupportedInThisBrowser":"当前浏览器不支持本地设置","ui.laneWidthsMustBeMultiplesOf5Between10And":"三列宽度比例必须都是 10%–80% 的 5% 倍数，且合计 100%","ui.ruleHasAnInvalidColor":"第 {{value}} 条规则颜色无效","ui.ruleNeedsRawToolsAndExecutables":"第 {{value}} 条规则需要原始工具和可执行文件","ui.invalidPresentationRule":"第 {{value}} 条显示规则无效","ui.presentationRulesMustBeAnArrayOfAtMost24":"显示规则必须是数组，最多 24 条","ui.sessionsOpenUnavailable":"sessions.open 不可用","ui.sessionsServiceUnavailable":"sessions 服务不可用","ui.footnotes":"脚注","ui.copyCode":"复制代码","ui.model":" 模型","ui.thinkingEffort":" 思考强度","ui.viewBookmarks":"查看标记","ui.flow":"流镜","ui.parentSession":"上级会话","ui.theSelectedConclusionIsNoLongerAvailableOrNotYet":"所选结论已不可用或尚未完成，请重新选择已完成的助手节点。","ui.clearedAllDisplayRules":"已清空显示规则","ui.deletedRule":"已删除规则 {{value}}","ui.theDisplayRuleToDeleteDoesNotExist":"要删除的显示规则不存在","ui.disabledRule":"已停用规则 {{value}}","ui.enabledRule":"已启用规则 {{value}}","ui.theDisplayRuleToToggleDoesNotExist":"要切换的显示规则不存在","ui.appliedRuleSFromJson":"已从 JSON 应用 {{length}} 条规则","ui.addedRule":"已添加规则 {{length}}","ui.atMostDisplayRules":"显示规则最多 {{MAX_PRESENTATION_RULES}} 条","ui.savedRule":"已保存规则 {{value}}","ui.theDisplayRuleToSaveDoesNotExist":"要保存的显示规则不存在","ui.truncatedCharactersInTotal":"…（截断，共 {{length}} 字符）","ui.latestConclusionFromSession":`【来自会话 {{value}} 的最新结论】
`,"ui.thisSessionHasNoAssistantConclusionToRelayYet":"该会话还没有可带入的助手结论","ui.cannotRelayLiveConclusionsDuringReadOnlyReplayReturnTo":"只读回放中不能带入实时结论，请先返回最新。","ui.theTargetRoundToRestoreIsNoLongerAvailableCheck":"恢复目标轮次已不可用，请在任务历史中核对。","ui.zoom":"大流镜 ","ui.initial":"初始","ui.thisBookmarkedNodeIsNoLongerAvailableTheSessionMay":"此标记的节点已不可用；会话可能已归档、移除，或节点记录已经变化。","ui.currentSessionNotFound":"未找到当前会话","ui.sessionqueryServiceUnavailable":"sessionQuery 服务不可用","ui.showingTheLatestNodesScrollUpToLoadEarlierEvent":"已显示最近 {{length}} 个节点 · 继续向上滚动会自动加载更早 {{value}} 条","ui.thisSessionHasNoEventsYet":"当前会话还没有事件","ui.noNodesToDisplayAtThisPointInTime":"此时点还没有可显示的节点。","ui.noMatchingNodesClearFiltersOrSwitchToSearchingThe":"没有匹配的节点。可清除筛选或改为搜索全会话日志。","ui.retry":"重试","ui.sessionLogUnavailable":"会话日志暂不可用。","ui.needsAttentionFailed":"需要关注 · {{errors}} 项失败","ui.eventsNodes":"{{length}} 条事件 · {{length2}} 个节点","ui.export":"导出","ui.bookmark":"标记","ui.concurrencyTask":"并发任务","ui.currentSession":"当前会话","ui.subagent":"子代理","ui.parentSubagent":"上级子代理","ui.parentSession2":"上级会话","ui.backTo":"返回","ui.observationScope":"观察范围","ui.scrollingToTheTopAutoLoads60EarlierNodesEach":"• 滚到顶部会每次自动加载更早 60 个节点。","ui.clickASubagentCardToViewItsHistoryWhenSwitch":"• 点击子代理卡查看执行过程；“查看时同步切换主会话”开启时 Harness 同步切换。","ui.panelSizeAndFullscreenAreControlledByTheHarnessSidebar":"• 面板大小与全屏由 Harness 侧栏控制。","ui.theCanvasSupportsDragSelectionByDefaultClickingBlankSpace":"• 画布默认可拖动框选，点击空白处取消框选并收起详情；左下可新建仅所选内容的会话草稿或带入已有会话。","ui.hoverAnAssistantCardToCreateAHarnessBranchFrom":"• 悬停助手卡可从该节点创建 Harness 分支。","ui.clickACardToSeeItsFullContent":"• 点击卡片查看完整内容。","ui.theMiddleColumnIsTheUserAssistantMainLineThe":"• 中列是用户/助手主线，右列是工具调用（输入 ▶ / 输出 ◀），左列是子代理分支。","ui.failed7":" · {{errors}} 项失败","ui.noRunningTask":"暂无运行任务","ui.toolS":" · {{pendingTools}} 个工具","ui.readOnlyReplaySeq":"只读回放 · seq {{replaySeq}}","ui.sessionHistory":"会话执行过程","ui.subagentHistory":"子代理过程","ui.generationFailedOrWasInterrupted":"（生成失败或已中断）","ui.showingFirstBranchesSessionSInTotal":"仅显示前 {{length}} 个分支 · 共 {{total}} 个会话","ui.noEventsYet":"（暂无事件）","ui.noBranchSessionsYetStartTogetherWithStartTogetherIn":"还没有分支会话——用开工台「⚡ 同时开始」并发开工，或在单会话里派生子代理","ui.sessionS2":"{{total}} 个会话","ui.thisConcurrency":"本次并发","ui.sessionFanOut1FromRound":"会话 {{value}}：从第 {{displayTurn}} 轮发起 1→{{targetBranchCount}}","ui.createNewSessionSUsingTheRoundAnswerOfSession":"以会话 {{value}} 的第 {{displayTurn}} 轮回答为唯一来源，创建 {{targetBranchCount}} 个新 Session","ui.resultRecorded":"已记录结果","ui.stillRunning":"执行尚未完成","ui.hasFailuresOrInterruptions":"存在失败或中断","ui.baseline":"对比基准","ui.differsFromBaseline":"与基准不同","ui.identicalThisRound":"本轮一致","ui.unaligned":"未对齐","ui.noToolCalls":"无工具调用","ui.thisConversationLacksThisRound":"此对话缺少本轮","ui.branch4":"分支 {{value}} · ","ui.wholeRound":"本轮全部：{{length}}→{{targetBranchCount}}","ui.createNewSessionSFromAllSessionsOfThisRound":"以本轮全部 {{length}} 个会话为来源，创建 {{targetBranchCount}} 个新 Session","ui.result":"结果","ui.files":"文件","ui.flow2":"流程","ui.input":"输入","ui.round2":"第 {{displayTurn}} 轮","ui.sharedInputAligned":"共享输入 · 已对齐","ui.flowDiffers":"流程有差异","ui.flowMissing":"流程缺失","ui.flowIdentical":"流程一致","ui.unalignedMissingSharedInputEvidence":"未对齐 · 缺少同源输入证据","ui.alignedRoundsHaveNoDifferencesSwitchToShowAllTo":"已对齐的轮次没有差异。切换“显示全部”可查看完整过程。","ui.session2":"会话 {{branchIndex}}","ui.rounds":"轮次","ui.graphCanvasArrowKeysPan":"关系图画布，方向键平移","ui.panCanvasRight":"向右平移画布","ui.panCanvasDown":"向下平移画布","ui.panCanvasUp":"向上平移画布","ui.panCanvasLeft":"向左平移画布","ui.zoomInGraph":"放大关系图","ui.zoomOutGraph":"缩小关系图","ui.resetLayout":"恢复布局","ui.focusSelection":"定位选中","ui.fitCanvas":"适应画布","ui.graphViewport":"关系图视口","ui.selectANodeToFocusItArrowKeysMoveBetween":"选择节点后可定位；方向键切换节点，Shift + 方向键平移，Ctrl + 方向键整理位置。","ui.graph":"关系图","ui.fanOut1FromHere":"从这里发起 1→{{targetBranchCount}}","ui.branch5":"分支 {{value}}","ui.selectBranchRound":"选中分支 {{value}} 第 {{displayTurn}} 轮","ui.noFullAnswerThisRoundYet":"（本轮尚无完整回答）","ui.sessionS3":"{{length}} 个会话","ui.currentConcurrency":"当前并发","ui.selectConcurrencyTask":"选中并发任务","ui.createNewSessionSUsingTheRoundAnswerOfAs":"以 {{label}} 的第 {{ri}} 轮回答为唯一来源，创建 {{targetBranchCount}} 个新 Session","ui.round3":"第 {{ri}} 轮","ui.round4":"第 {{ri}} 轮","ui.select":"选中","ui.session3":"会话 {{value}}","ui.viewBranchHistory":"查看分支过程","ui.noCompletedConclusionYet":"尚无已完成结论。","ui.stillRunningNoCompletedConclusionYet":"正在执行，尚无已完成结论。","format.unavailableReason":"（{{unavailableReason}}）","ui.sessionLogUnavailableRefreshAndRetryLater":"会话日志暂不可用，请稍后刷新重试。","ui.latestConclusion":"最新结论","ui.recentActivity":"最近执行过程","ui.currentStep":"当前步骤：","ui.noConcurrentBranchesYetUseNewConcurrencyTaskToStart":"尚无并发分支。使用“创建并发任务”开始比较。","ui.viewSourceSession":"查看来源会话","ui.sourceSession":"来源会话","ui.noSessionsToDisplay":"没有可显示的会话","ui.noConcurrencyRecordsYetEnterATaskAndClickStart":"还没有并发记录——输入任务后点「⚡ 同时开始」","ui.conversation":"对话 {{value}}","ui.expandHistory":"展开历史","ui.collapseHistory":"折叠历史","ui.closeTaskHistory":"关闭任务历史","ui.taskHistory":"任务历史","ui.taskHistory2":"任务历史 · {{length}}","ui.showAll":"显示全部","ui.differencesOnly":"仅看差异","ui.diff":"对比","ui.branchHistory":"分支过程","ui.view":"显示","ui.numberOfBranchesTheNewConcurrencyWillCreate":"新并发将生成的目标分支数","ui.targetBranches":"目标分支数","ui.createSessionsAndSend":"新建 {{length}} 个会话并发送","ui.fanOut1FromCurrentSession":"从当前会话发起 1→{{targetBranchCount}}","ui.reuseCurrentSessionNewBranchEs":"沿用当前会话 + 新建 {{value}} 个分支","ui.sendToCurrentSessionS":"发送到当前 {{length}} 个会话","ui.enterTheFirstTaskToCreateNewConcurrentSessions":"输入第一个任务，创建新的并发 Session","ui.thisMessageForksFromTheCurrentSessionIntoNewBranches":"这条消息将从当前 Session 派生并发送到新分支","ui.thisMessageGoesToTheCurrentSessionAndForksNew":"这条消息将发送到当前会话，并派生 {{value}} 个新分支","ui.thisMessageWillBeSentToAllSessionsListedAbove":"这条消息将同时发送到上面列出的 Session","ui.typeOnceToCreateAndSendToSessionS":"输入一次，创建并发送到 {{targetBranchCount}} 个 Session","ui.newConcurrentSessions":"新建并发会话","ui.sourceSession2":"来源 Session：","ui.fanOut1FromThisSingleSession":"从当前单会话发起 1→{{targetBranchCount}}","ui.reuseCurrentSessionThenCreateMoreBranchEs1":"沿用当前会话，再新建 {{value}} 个分支（1→{{targetBranchCount}}）","ui.reuseCurrentSession":"沿用当前会话","ui.whenOnTheCurrentSessionContinuesAsBranch1And":"开启后：当前会话作为分支 1 直接继续，只新建 {{value}} 个新分支；本轮接进同一条大流镜历史","ui.branchModelAndReasoningEffortLeftToRightMatchesThe":"分支 {{value}}：模型与思考强度（左→右对应看板分支列）","ui.reasoning":"思考：","ui.default2":"默认（{{defaultEffort}}）","ui.reasoningFollowModel":"思考：跟随模型","ui.defaultFollowCurrent":"默认（跟随当前）","ui.compareSelectedConclusions":"比较所选结论","ui.newConcurrencyTask":"创建并发任务","ui.continueTask":"继续任务","ui.viewSelectedBranch":"查看选中分支","ui.concurrencyRun":"并发执行过程","status.branches":"{{length}} 个分支 · {{status}}","ui.noBranchSelected":"未选中分支","ui.currentBranch":"当前分支","ui.live":"{{value}}活","ui.selectConclusion":"选择结论","ui.relayBringsTheLatestConclusionOfThisSessionIntoOther":"• 「带入」将该会话的最新结论带入其他会话。","ui.inTheGraphSameColumnLinksMeanReuseCrossColumn":"• 关系图同列连线表示沿用，跨列连线表示派生。","ui.taskHistoryKeepsRoundRelationshipsContinuingFromAnOlderRound":"• 任务历史按轮次保存关系，从旧轮继续会产生新历史分支。","ui.reuseCurrentSessionContinuesItDirectlyAndOnlyCreatesThe":"• 「沿用当前会话」会直接继续当前会话，只新建剩余分支。","ui.continueSendsToTheCurrentBranchGroupWhileViewingOne":"• 继续任务会向当前分支组发送；查看单个分支时可以从该会话创建并发任务。","ui.concurrencyTasksSupportOverviewDiffAndGraphViewsClickA":"• 并发任务支持概览、对比、关系图。点击分支查看完整过程，用面包屑返回。","ui.openTheFlowViewOfThisSession":"进入该会话的流镜视角","ui.openTheFlowViewOfThisSessionAndSwitchThe":"进入该会话的流镜视角，并切换 Harness","ui.technicalDetails":"技术信息","ui.relay":"带入","ui.relayTheLatestAssistantConclusionOfThisSessionToOther":"把该会话的最新助手结论带入其他会话","ui.relayToOtherSessions":"带入其他会话","ui.logEmptyOrReadFailed":"（日志为空或读取失败）","ui.nodesTools":"节点 {{nodes}} · 工具 {{tools}}","ui.historical":"历史","ui.online":"在线","ui.subagentL":"子代理 L{{value}}","ui.modelRouteOfThisSession":"该会话的模型路由","ui.concurrent":"并发","ui.lineageRoot":"血缘根","ui.panelHome":"面板所属","ui.session4":"会话 {{short}}","ui.addAnotherSession":"添加其他 Session","ui.removeFromTheCurrentConcurrency":"从当前并发移除","ui.selectSessionKeepsTheCurrentViewMode":"选择会话 {{value}}；保持当前观察模式","ui.earlierStepS":"… 更早 {{value}} 步","ui.injected":"注入","ui.assistant":"助手","ui.user":"用户","ui.inProgress2":"（进行中）","ui.failed8":"（失败）","ui.callFailed":"调用失败","ui.assistantGenerationInterrupted":"助手生成中断","ui.parallelSubagents":"并行子代理 ×{{length}}","ui.selectionTooLongTruncated":"…（框选内容过长，已截断）","ui.emptyResult":"（空返回）","ui.inProgress3":"（进行中）","ui.result2":"返回：","ui.noArguments":"（无参数）","ui.input2":"传入：","ui.tool2":"[工具 ","ui.empty":"（空）","ui.belowIsAFlowSelectionItemSFromTheFlowglass":"以下是从 Flowglass 会话 {{sid}} 框选的流程片段（{{length}} 项）：","ui.out":"出","ui.viewFullTaskInputAndOutput":"查看完整任务输入与输出","ui.subagentStarting":"子代理启动中…","ui.earlierStepSNotExpanded":"… 更早 {{value}} 步未展开","ui.open":"进入 →","ui.openTheFullFlowViewOfThisSubagentGoBack":"进入该子代理的完整流程图（可逐级返回）","ui.stepS":"{{total}} 步","ui.in":"入","ui.viewSubagentActivity":"查看子代理过程","ui.clearAll":"清空全部","ui.applyFromJson":"从 JSON 应用","ui.jsonSource":"JSON 源码","ui.newRule":"新增规则","ui.rulesOnlyChangeTitlesAndBadgesInTheFlowView":"规则只改变流镜中的标题和徽章；原始工具名、参数、结果及会话日志保持不变。按顺序匹配，首条命中生效。displayName 为空时不添加名称，badge 为空时不显示徽章。","ui.closeSettings":"关闭设置","ui.dragToResizeRemembered":"拖拽调宽（自动记忆）","ui.noRulesYetClickAddRuleOrExpandTheJson":"暂无规则。点击“添加规则”，或展开 JSON 源码导入。","ui.deleteRule2":"删除规则","ui.enableRule2":"启用规则","ui.disableRule":"停用规则","ui.expandToEditTheRule":"展开编辑规则","rules.summary":" · {{length}} 个程序 · {{actions}} 个子命令","ui.untitledRule":"未命名规则","ui.save":"保存","ui.optional2":"可留空","ui.subcommands":"子命令","ui.executables":"可执行文件","ui.rawTools":"原始工具","ui.memory":"记忆","ui.truncated":"（截断）","ui.fullContent":"完整内容","ui.generating":"正在生成","ui.generationFailedOrInterrupted":"生成失败或已中断","ui.generationCancelled":"生成已取消","ui.details":"详情","ui.branchInANewConversation":"在新对话中分支","ui.createANewHarnessBranchFromThisAssistantMessage":"从这条助手消息在 Harness 中创建新分支","ui.retriedTimeS":"重试 {{length}} 次（{{value}}）","ui.error":"错误 ","ui.end":"结束 ","ui.duration":"耗时 ","ui.outputTok":"输出 +{{tok}} tok","ui.model2":"模型 ","ui.time":"时间 ","ui.systemContext":"系统上下文","ui.assistantMessage":"助手消息","ui.userMessage":"用户消息","ui.time2":" · 时间 ","ui.tool3":"工具 ","format.size":"（{{value}}）","ui.output":"输出","ui.fullArguments":"完整参数","ui.tool4":"工具 · ","ui.toolDetails":"工具详情","ui.inProgressNoResultYet":"（进行中，尚无返回）","ui.fullXml":"完整 XML","ui.rawResult":"原始返回","ui.instructions":"使用说明","ui.resourceNotes":"资源说明","ui.baseDirectory":"基础目录","ui.skill":"技能","ui.skill2":"技能 · ","ui.skillDetails":"技能详情","ui.1Item":" · 1 项","ui.interrupted":"已中断","ui.cancelled":"已取消","ui.generating2":"生成中","ui.generating3":"生成中 · ","ui.viewFullMessage":"查看完整消息","ui.view2":"查看","ui.limitReached":"⤒ 已达上限","ui.outputTruncatedByTheMaxTokensLimit":"输出因 max-tokens 长度上限截断","ui.retrySucceeded":"⟳ 重试 {{retry}}{{max}} · 成功","ui.retryFailed":"⟳ 重试 {{retry}}{{max}} · 失败","ui.retryNeverLaunched":"⟳ 重试 {{retry}}{{max}} 未成行","ui.stepTurnEndedDuringTheBackoffWait":"退避等待期间步骤/轮次已结束","ui.retryInProgress":"⟳ 重试 {{retry}}{{max}} · 进行中","ui.waitingForRetry":"⟳ 等待重试 {{retry}}{{max}}{{value}}","ui.parallel":"并行 ×{{n}}","ui.running3":"运行中 · ","ui.notCompletedAtThisPoint":"此时尚未完成","ui.viewFullInputAndOutput":"查看完整输入与输出","ui.viewToolDetails":"查看工具详情：","ui.output2":"输出 ","ui.outputInProgress":"输出 进行中…","ui.input3":"输入 ","ui.callFailed2":"（调用失败）","ui.back":"返回","ui.closeDetailsEscape":"关闭详情（Escape）","ui.closeDetailsAndReturnToTheFlow":"关闭详情并返回流程","ui.help":"使用说明","ui.off":"关","ui.on":"开","ui.switchMainSessionOnView":"查看时同步切换主会话：","ui.whenViewingABranchOrSubagentAlsoSwitchTheDeepseek":"查看分支或子代理时，同时切换 DeepSeek Harness 主会话","ui.resumeAutoSync":"恢复自动同步","ui.pauseAutoSync":"暂停自动同步","ui.refreshNow":"立即刷新","ui.bookmarks":"标记","ui.more":"更多","ui.failed9":"失败 · ","ui.completed":"已完成 · ","ui.replaysFromRecordedEventsResultsAndLiveContentAfterThis":"按已记录事件回放；此时点之后的结果和实时内容不会显示。","ui.backToLatest2":"返回最新","ui.nextEvent":"下一个事件","ui.previousEvent":"上一个事件","ui.viewAtThisPoint":"查看此时点","ui.replayEventPosition":"回放事件位置","ui.eventPosition":"事件位置","ui.replay":"回放","ui.readOnlyReplay":"只读回放","ui.showingTheFirst200NodesNarrowTheFilter":" · 显示前 200 个节点，请缩小条件","ui.matchedItemS":" · 命中 {{matches}} 项","ui.checkedItemS":" · 已检查 {{searched}} 项","ui.beforeTheReplayPoint":" · 回放时点之前","ui.searchedTheLoadedNodes":"当前已加载节点","ui.searchedTheFullSessionLog":"全会话已记录日志","ui.clearFilters":"清除筛选","ui.search":"查找","ui.allStatuses":"全部状态","ui.status":"状态","ui.allTypes":"全部类型","ui.type":"类型","ui.fullSessionLog":"全会话日志","ui.loadedNodes":"已加载节点","ui.scope":"范围","ui.searchNodes":"查找节点","ui.messagesToolsOrErrors":"消息、工具或错误","ui.matchEs":" · {{matches}} 项","ui.searchAndFilter":"查找与筛选","ui.bookmarked":"已标记","ui.bookmarkThisNode":"标记此节点","ui.editNodeBookmark":"编辑节点标记","ui.generating4":"正在生成…","ui.thinking":"思考中…","ui.preparingToolCall":"正在准备工具调用…","ui.generationInterrupted":"（生成已中断）","ui.cancelled2":"（已取消）","ui.attemptProducedNoMessage":"（尝试未形成消息）","ui.generationFailed":"（生成失败）","ui.toolCall":"（工具调用）","ui.colorOfDisplayRuleMustBeRrggbb":"第 {{value}} 条显示规则的 color 必须是 #RRGGBB","ui.displayRuleMustBeAnObject":"第 {{value}} 条显示规则必须是对象","ui.displayRulesMustBeAnArrayOfAtMostRules":"显示规则必须是数组，最多 {{MAX_PRESENTATION_RULES}} 条","ui.displayRulesAreNotValidJson":"显示规则不是有效 JSON","ui.displayRuleJsonMustBeAtMost16000Characters":"显示规则 JSON 不能超过 16000 字符","ui.ofTheDisplayRuleMustBeAStringArrayOf":"显示规则的 {{name}} 必须是 1–{{maxItems}} 项字符串数组","ui.ofTheDisplayRuleMustBeAtMostCharacters":"显示规则的 {{name}} 最长 {{max}} 字符","ui.displayRuleMissing":"显示规则缺少 ","diff.same":"同","diff.different":"异","diff.missing":"缺","status.runningCount":"{{total}} 运行中","status.noRunningTask":"暂无运行任务","common.any":"任意","kind.skill":"技能","kind.cordis":"插件","kind.mcp":"MCP","kind.shell":"命令","kind.file":"文件","kind.builtin":"内置","audit.tab":"安全审计规则","audit.help":"检查工具输入、文本输出和近期调用。仅提示，不拦截。","audit.filter":"有风险提示","audit.detail":"本地日志审计，不能证明数据已发送或存在投毒。","audit.watch":"注意","audit.high":"高风险","audit.danger":"危险","audit.credentials":"敏感文件访问","audit.credentialsHint":"路径或命令涉及 .env、SSH 私钥、云凭据或令牌配置。","audit.policy":"修改 AI 指令或配置","audit.policyHint":"写入工具或修改命令涉及 AGENTS.md、SKILL.md、MCP 等配置。","audit.network":"网络请求","audit.networkHint":"调用网络工具，或使用 curl、wget、Invoke-WebRequest 等命令。","audit.pipe":"下载后直接执行","audit.pipeHint":"同一命令将下载内容通过管道交给解释器执行。","audit.encoded":"编码命令","audit.encodedHint":"PowerShell 命令带有编码执行参数，需核对实际内容。","audit.upload":"敏感文件与上传参数同时出现","audit.uploadHint":"同一调用出现敏感路径和上传参数，请核对目标及发送内容。","audit.name":"规则名称","audit.level":"风险等级","audit.keyword":"工具名或参数包含（忽略大小写）","audit.empty":"没有启用的审计规则。可添加规则或恢复内置规则。","audit.invalid":"请填写审计规则名称与匹配关键词，并选择风险等级。","audit.custom":"自定义规则","audit.info.condition":"匹配条件","audit.info.example":"命中示例","audit.info.limit":"判断边界","audit.info.credentials":"检查命令和路径字段中的 .env 及其后缀文件、id_rsa、id_ed25519、id_ecdsa、id_dsa、.npmrc、.netrc、.aws/credentials 和 .git-credentials。","audit.info.credentialsLimit":"排除 .env.example、.env.sample 和 .env.template。仅检查文件是否存在也会命中，无法据此判断内容是否被读取。","audit.info.policy":"同一次调用中出现写入、编辑、删除或重定向操作，以及 AGENTS.md、SKILL.md、CLAUDE.md、mcp.json、.mcp.json 或 .codex/config.toml。","audit.info.policyLimit":"单纯读取通常不命中。复制文件时，配置路径也可能是来源，需核对实际写入目标。","audit.info.network":"工具名包含独立的 http、https、fetch、web_fetch、upload 或 download，或命令中出现 curl、wget、iwr、irm、Invoke-WebRequest、Invoke-RestMethod。","audit.info.networkLimit":"本地地址和只请求响应头也会命中。仅凭命令无法确认连接成功或数据外传。","audit.info.pipe":"同一命令中出现下载命令和管道执行标记。管道后可带 sudo，支持 sh、bash、zsh、pwsh、powershell、iex、Invoke-Expression、python、python3 或 node。","audit.info.pipeLimit":"只检查同一次调用，无法追踪分步下载和执行，也不验证管道中实际传递的数据。","audit.info.encoded":"工具名或命令包含 pwsh 或 powershell，且命令带有 -enc 或 -EncodedCommand 和后续参数。","audit.info.encodedLimit":"仅识别参数形式，不解码内容。正常自动化脚本也可能命中。","audit.info.upload":"同一调用同时满足敏感路径、网络操作和上传特征。上传特征包括 -T、-F、-d、--upload-file、--form、--data、--data-binary、--data-raw、-InFile、inputFile、input_file 或 upload 工具。","audit.info.uploadLimit":"不依赖其他规则的开关。需核对敏感文件是否真是上传内容，以及请求是否成功。","audit.info.custom":"在原始工具名和输入参数中查找下方关键词，忽略大小写，按普通文本匹配。","audit.info.customLimit":"不检查工具输出或显示别名。关键词也可能出现在描述文本中。","audit.info.keyword":"匹配关键词","audit.archive":"文件归档","audit.archiveHint":"调用中出现归档工具或压缩命令。","audit.encrypted":"疑似加密归档","audit.encryptedHint":"归档命令含密码或加密参数，请核对用途。","audit.transform":"哈希或编码转换","audit.transformHint":"出现哈希计算或编码命令。校验文件也会触发。","audit.blob":"输出含长段编码文本","audit.blobHint":"工具返回了高熵文本。下方为疑似编码类型与字符数。","audit.secret":"输出疑似包含凭据","audit.secretHint":"文本结果含私钥头或令牌特征。请核对原始输出，避免转发。","audit.chain":"敏感读取与后续处理","audit.chainHint":"敏感读取与归档、转换或可疑输出相邻，请核对节点。不能据此确认外传。","audit.chainExample":"读取敏感文件 → 归档 → 输出长段编码文本","audit.info.archive":"检查 Compress-Archive、7z、zip、rar、tar、gzip、ZipFile 和 make_archive 等特征。","audit.info.archiveLimit":"正常打包、查看归档内容或解压也可能命中。","audit.info.encrypted":"检查 7z、rar 和 zip 命令的密码或加密选项。","audit.info.encryptedLimit":"不读取归档内容，无法确认是否生成了加密文件。","audit.info.transform":"识别 Get-FileHash、sha512sum、md5sum、Base64、ToBase64String、b64encode 等操作。","audit.info.transformLimit":"哈希是摘要，编码不等于加密。仅凭此项无法判断数据外传。","audit.info.blob":"检查至少 1024 个字符的连续或换行编码片段。前 4096 个字符的熵须达到 Hex 3.5 或 Base64 5.3 比特。","audit.info.blobLimit":"超过 524288 字符只检查首尾各 262144 字符。图片和构建产物也可能命中，单条 SHA-512 摘要不会触发。","audit.info.secret":"检查工具文本输出中的 PEM 私钥头、GitHub 令牌及部分 sk- 密钥格式。","audit.info.secretLimit":"大文本只检查首尾各 262144 字符。示例凭据可能误报，不验证密钥是否有效。","audit.info.chain":"检查本次调用及同一会话、同一轮、两分钟内前五次调用。此前的敏感读取须在当前调用前成功结束，后续出现归档、转换或异常输出时提示。","audit.info.chainLimit":"按调用顺序关联，不证明数据来源相同。仅用 Test-Path 检查存在性不会作为读取起点。此规则独立于其他规则开关。"};var ze={"ui.viewTheCurrentSessionToolCallsAndSubagentExecutionFlow":"View the current session, tool calls, and subagent execution flow","ui.flowglass":"Flowglass","ui.openTheWorkspaceToolbox":"Open the workspace toolbox","ui.toolbox":"Toolbox","ui.drawer":" drawer","ui.theFlowglassSidebarHostIsTemporarilyUnavailable":"The Flowglass sidebar host is temporarily unavailable.","ui.auto":"auto","ui.noRunningToolsInThisCategory":"No running tools in this category","ui.noMatchingTools":"No matching tools","ui.theManagePageManageButtonAtTheTopRightLets":'"; the manage page (manage button at the top right) lets you drag nodes to another category',"ui.category":'Category "',"ui.totalMatchesNameId":" total; matches name / ID)","ui.searchTools":"Search tools (","ui.manage":" · manage","ui.backToLatest":"↓ Back to latest","ui.smoothlyReturnToTheLatestContentInThisPanel":"Smoothly return to the latest content in this panel","ui.loadingPanel":"Loading panel…","ui.resync":"Resync","ui.noToolsYetToolPluginsEGJiraAppearHere":`No tools yet
Tool plugins (e.g. Jira) appear here automatically once running; stopped plugins can be restarted via the manage button at the top right`,"ui.thisToolboxBundleIsNotMountedInTheCurrentWorkspace":`This toolbox bundle is not mounted in the current workspace
Switch to a valid workspace to load it automatically; no tools are shown in this workspace`,"ui.noDshDynamicToolboxDetectedInTheCurrentWorkspaceSwitch":`No dsh-dynamic-toolbox detected in the current workspace
Switch to a workspace containing the toolbox to load it automatically; no tools are shown in this workspace`,"ui.running":" running","format.countSeparator":" · ","ui.clickToCollapseExpandDropANodeOnThisHeading":"Click to collapse/expand; drop a node on this heading to recategorize (synced with the nav rows)","ui.startThisPlugin":"Start this plugin","ui.stopThisPlugin":"Stop this plugin","ui.thisDshLacksTheStopApiStopfrompanelCannotStop":"This DSH lacks the stop API (stopFromPanel); cannot stop","ui.hasAClientHalfUseTheCordisPanel":"Has a client half; use the Cordis panel","ui.restart":"Restart","ui.restartReloadTheImplementationFromDiskClickThisAfterEditing":"Restart (reload the implementation from disk; click this after editing code)","ui.offAfterRebuild":"Off after rebuild","ui.startAfterRebuild":"Start after rebuild","ui.defaultStartStateForTheNextRebuildStartStopMemory":"Default start state for the next rebuild (start/stop memory) — click to toggle; only the memory changes, the current running state is untouched","ui.stopped":"Stopped","ui.running2":"Running","ui.dragOntoACategoryHeadingToRecategorize":"Drag onto a category heading to recategorize","ui.noDynamicPlugins":"No dynamic plugins","ui.theSwitchTrulyStopsStartsThePluginSameAsThe":"The switch truly stops / starts the plugin (same as the Cordis panel’s stop/run; both states stay in sync) and writes this bundle’s start/stop memory; the “after rebuild” pill is the default start state for the next start — clicking toggles memory only and never touches the current state. Stopped plugins lose their Tab immediately; started plugins re-mount in about 0.5s. Plugins with a client half are managed in the Cordis panel.","ui.theSwitchTrulyStopsStartsThePluginSameAsThe2":"The switch truly stops / starts the plugin (same as the Cordis panel’s stop/run; both states stay in sync) and writes the start/stop memory to .dsh-dynamic-toolbox/toolbox-plugins.json; the “after rebuild” pill is the default start state for the next rebuild — clicking toggles memory only and never touches the current state. Stopped plugins lose their Tab immediately; started plugins re-mount in about 0.5s. Plugins with a client half (framework) are managed in the Cordis panel.","ui.copyCsv":"Copy CSV","ui.copyFailed":"Copy failed: ","ui.noClipboardApiInThisEnvironment":"No clipboard API in this environment","ui.tools":" tools)","ui.ledgerCsvCopied":"Ledger CSV copied (","ui.copyLedgerSummaryCsvToolCallsOutputTokensErrors":"Copy ledger summary CSV (tool,calls,output_tokens,errors)","ui.failed":" failed","format.failurePrefix":" · ","ui.callS":" call(s) · ","format.successPrefix":": ","ui.callS2":" call(s) / ","ui.today":"; today ","ui.aiUsageLast100LedgerEntries":"AI usage (last 100 ledger entries): ","ui.failed2":" / failed ","ui.keptOff":" / kept off ","ui.started":" / started ","ui.defined":" · defined ","ui.runsHoverForDetailsRedFailures":" runs; hover for details; red = failures)","ui.rebuildDurationsLast":"Rebuild durations (last ","ui.appearanceThemeAccentFontSizeAppliedInstantlyAndRemembered":"Appearance (theme / accent / font size, applied instantly and remembered)","ui.filterPluginsByNameId":"Filter plugins by name / ID","ui.hideCordisplugin":"Hide CordisPlugin","ui.currentlyHiding":"; currently hiding ","ui.hideHeadlessHostOnlyPluginsInTheBottomLeftCordis":"Hide headless (Host-only) plugins in the bottom-left Cordis panel (the manage-page list is unaffected); lit means hiding; click again to restore","ui.stopAll":"Stop all","ui.hideAllHeadlessHostOnlyToolsAndShowOnlyPlugins":"Hide all headless (Host-only) tools and show only plugins with UI; click again to restore","ui.restartAll":"Restart all","ui.restartAllRunningHostOnlyPluginsAppliesEditedToolCode":"Restart all running Host-only plugins (applies edited tool code in one click; stopped ones are untouched)","ui.startAll":"Start all","ui.restoreCompiledManifest":"Restore compiled manifest","ui.rebuildFromPluginsJson":"Rebuild from plugins.json","ui.rebuilding":"Rebuilding…","ui.buildBundleRestoreDefineRunFromTheFrozenManifestDoes":"Build bundle: restore define/run from the frozen manifest (does not read disk)","format.closeParenthesis":")","format.openParenthesis":" (","ui.dragToResize":"Drag to resize","ui.dragToResizeHeight":"Drag to resize height","ui.dragToResizeWidth":"Drag to resize width","ui.close":"Close","ui.dockToTheRight":"Dock to the right","ui.switchToFloating":"Switch to floating","ui.switchToThreeColumnDockSqueezesTheChatAreaLeft":"Switch to three-column dock (squeezes the chat area; left/center/right side by side)","ui.managePlugins":"Manage plugins","ui.managePluginsStopStart":"Manage plugins (stop/start)","ui.backToToolPanel":"Back to tool panel","ui.pictureInPicture":"Picture-in-Picture","ui.pictureInPicturePutTheToolboxInASeparateSmall":"Picture-in-Picture: put the toolbox in a separate small window (detached from the main window, draggable anywhere)","ui.toggleLightDarkTheme":"Toggle light/dark theme","ui.switchToDarkTheme":"Switch to dark theme","ui.switchToLightTheme":"Switch to light theme","ui.finishRecovery":"Finish recovery","ui.stopThisRecoveryCreatedSessionsAndMessagesAreKeptUnknown":"Stop this recovery; created sessions and messages are kept; unknown results still need checking in the sessions.","ui.verifyUnknownResults":"Verify unknown results","ui.retryFailedItemsOnly":"Retry failed items only","ui.viewSession":"View session","ui.unknownState":"Unknown state","ui.unknown":"Unknown","ui.failed3":"Failed","ui.done":"Done","ui.inProgress":"In progress","ui.waiting":"Waiting","ui.send":"Send","ui.configure":"Configure","ui.create":"Create","ui.branch":"Branch ","ui.backToSourceSession":"Back to source session","ui.someSessionsAreNotRegisteredInTheConcurrentRecordYet":"Some sessions are not registered in the concurrent record yet. Return to the source session to verify the results and complete registration.","ui.branchSendResults":"Branch send results","ui.saveLocally":"Save locally","ui.includeSummariesOfCurrentlyVisibleNodesCheckThePreview":"Include summaries of currently visible nodes (check the preview)","ui.nodeSnapshotSvg":"Node snapshot SVG","ui.diagnosticJson":"Diagnostic JSON","ui.format":"Format","ui.visibleNodesInTheCurrentViewportByDefaultOnlyNode":" visible nodes in the current viewport. By default only node kinds, statuses, positions, and counts are included.","ui.exportScope":"Export scope: ","ui.confirmAppendToDraft":"Confirm append to draft","ui.failedToAppend":"Failed to append: ","ui.appendedTheSourcedConclusionsToTheTargetDraft":"Appended the sourced conclusions to the target draft.","ui.chooseASession":"Choose a session","ui.targetSession":"Target session","ui.belowIsADeterministicExcerptOfTheCompletedConclusionsBranch":"Below is a deterministic excerpt of the completed conclusions. Branch sources are kept; the content is appended to the chosen session draft after you confirm.","ui.deleteBookmark":"Delete bookmark","ui.failedToDeleteBookmark":"Failed to delete bookmark: ","ui.editNote":"Edit note","ui.jumpTo":"Jump to","ui.node":"Node ","ui.noBookmarksYetOpenANodeSDetailsToBookmark":"No bookmarks yet. Open a node’s details to bookmark important content.","ui.saveBookmark":"Save bookmark","ui.noteOptional":"Note (optional)","ui.node2":" · node ","ui.failedToSaveBookmark":"Failed to save bookmark: ","ui.localExportPreview":"Local export preview","ui.bringIntoSession":"Bring into session","ui.branchConclusionPreview":"Branch conclusion preview","ui.nodeBookmarks":"Node bookmarks","ui.clear":"Clear","ui.sendNow":"Send now","ui.sendDirectlyToTheTargetSessionsQueuedWhileRunningStarts":"Send directly to the target sessions (queued while running; starts immediately when idle)","ui.bringIntoDraft":"Bring into draft","ui.appendContentToTheTargetSessionsInputDraftsNoAuto":"Append content to the target sessions’ input drafts (no auto-send)","ui.targetSessionS":" target session(s)","ui.selected":"Selected ","ui.relaySourceSession":"Relay source session: ","ui.joinRun":"Join run","ui.createJoin":"Create & join","ui.cancel":"Cancel","ui.notInTheConcurrentRunSWorkspace":"not in the concurrent run’s workspace","ui.pickSessionsToJoinTheConcurrentRunGroupedByWorkspace":"Pick sessions to join the concurrent run, grouped by workspace","ui.sessionS":" session(s)","ui.addToCurrentConcurrentRun":"Add to current concurrent run · ","ui.appendToTheTargetSessionDraftWithoutSending":"Append to the target session draft without sending","ui.sessionsGroupedByWorkspace":"Sessions grouped by workspace","ui.itemS":" item(s)","ui.bringIntoSession2":"Bring into session · ","ui.clearSelection":"Clear selection","ui.newSessionFromSelectionWritesOnlyTheSelectedContentInto":"New session from selection: writes only the selected content into the draft; no other history is inherited","ui.enterZenNativeFullscreen":"Enter Zen native fullscreen","ui.exitZenNativeFullscreenEsc":"Exit Zen native fullscreen (Esc)","ui.resetTo100":"Reset to 100%","ui.zoomTheFlowCanvasHeaderAndScrollAreaKeepTheir":"Zoom the flow canvas; header and scroll area keep their size","ui.failedToJoinTheCurrentConcurrentRun":"Failed to join the current concurrent run: ","ui.joinedTheCurrentConcurrentRun":"Joined the current concurrent run","ui.joiningTheCurrentConcurrentRun":"Joining the current concurrent run…","ui.otherSessions":"Other sessions","ui.failedToCreateAndJoin":"Failed to create and join: ","ui.startAllFailed":"Start-all failed: ","ui.playbackIsReadOnlyExitReplayBeforeCreatingBranches":"Playback is read-only; exit replay before creating branches.","ui.visibleNodesInTheCurrentViewport":"visible nodes in the current viewport","ui.flowglassSnapshotOfCurrentlyVisibleNodes":"Flowglass snapshot of currently visible nodes","ui.tool":"tool","ui.mapNode":"map node","ui.failedToReadConclusions":"Failed to read conclusions: ","ui.source":`
Source: `,"ui.branch2":"## Branch ","ui.completedConclusionUnavailableOrNodeChanged":"Completed conclusion unavailable or node changed: ","ui.sourceRoundMisaligned":"source round misaligned","ui.select24CompletedConclusionsToCompare":"Select 2–4 completed conclusions to compare.","ui.playbackIsReadOnlyExitReplayBeforeRunningTasks":"Playback is read-only; exit replay before running tasks.","ui.copyContentToClipboard":"Copy content to clipboard","ui.copyFailed2":"Copy failed","ui.copied":"Copied","ui.rebuildError":"Rebuild error: ","ui.allPluginsInPluginsJsonAlreadyExistNoRebuildNeeded":"All plugins in plugins.json already exist; no rebuild needed","ui.msPayloadReadDefineRunSerial":"ms (payload read + define + run, serial)","ui.took":"Took: ","format.semicolon":"; ","ui.failed4":"Failed: ","format.listSeparator":", ","ui.keptOffStartStopMemory":"Kept off (start/stop memory): ","ui.skippedAlreadyDefinedFrameworkItself":"Skipped (already defined / framework itself): ","ui.started2":"Started: ","ui.newlyDefined":"Newly defined: ","ui.rebuildRequestReturnedNoResponse":"Rebuild request returned no response","ui.batchRestartError":"Batch restart error: ","ui.noRunningHostOnlyPlugins":"No running Host-only plugins","ui.skippedHasAClientHalfUseTheCordisPanel":"Skipped (has a client half; use the Cordis panel): ","ui.panelBodiesSuchAsPreviewDiffWereResetWithTheir":" (panel bodies such as preview/diff were reset with their closures)","ui.restarted":"Restarted: ","ui.batchRestartReturnedNoResponse":"Batch restart returned no response","ui.defaultStartStateError":"Default start-state error: ","ui.failedToSetDefaultStartState":"Failed to set default start state","ui.batchOperationError":"Batch operation error: ","ui.noPluginsToOperateOn":"No plugins to operate on","ui.stopped2":"Stopped: ","ui.batchOperationReturnedNoResponse":"Batch operation returned no response","ui.pluginRestartError":"Plugin restart error: ","ui.failedToRestartPlugin":"Failed to restart plugin","ui.pluginOperationError":"Plugin operation error: ","ui.pluginOperationFailed":"Plugin operation failed","ui.panelRequestError":"Panel request error: ","ui.failedToLoadPanel":"Failed to load panel","ui.characterS":" character(s)","ui.copied2":"Copied ","ui.flowglassSwitchedButHarnessFollowFailed":"Flowglass switched, but Harness follow failed: ","ui.panelRequestTimedOut5s":"Panel request timed out (5s)","ui.failed5":" failed: ","format.comma":", ","ui.appendedToDraftsOf":"Appended to drafts of ","ui.sentDirectlyTo":"Sent directly to ","ui.appendingToTheSelectedSessionsDrafts":"Appending to the selected sessions’ drafts…","ui.sendingDirectlyToTheSelectedSessions":"Sending directly to the selected sessions…","ui.pickAtLeastOneTargetSessionFirst":"Pick at least one target session first","ui.enterATaskFirstOrClickACardSTo":"Enter a task first, or click a card’s ⇪ to bring in its latest output","ui.createdAndJoinedSession":"Created and joined session ","ui.joinedTheCurrentConcurrentRunNewSession":"Joined the current concurrent run · new session","ui.creatingASessionAndJoiningTheCurrentConcurrentRun":"Creating a session and joining the current concurrent run…","ui.thisVersionDoesNotSupportCreatingSessions":"This version does not support creating sessions","ui.forkingThisRoundFailed":"Forking this round failed: ","ui.compareBranches":" compare branches","ui.created1":", created 1→","ui.fromRound":"From round ","ui.branches":" branches","ui.round":"Round ","ui.branch3":" · Branch ","ui.branches2":" branches…","ui.creating1":": creating 1→","ui.forkingFromRound":"Forking from round ","ui.failed6":" failed: ","format.failureComma":", ","format.roundCompleted":": ","ui.finishedForkingRound":"Finished forking round ","ui.concurrentRun":" concurrent run","format.roundExecuting":": ","ui.thisRoundNeedsAtLeastTwoForkableSessions":"This round needs at least two forkable sessions","ui.thisHarnessVersionDoesNotSupportSessionForking":"This Harness version does not support session forking","ui.verifiedAvailableEventsBranchesWithoutAReliableReceiptStayUnknown":"Verified available events; branches without a reliable receipt stay unknown and will not be sent again.","ui.exitReadOnlyReplayBeforeRetryingTheSend":"Exit read-only replay before retrying the send.","ui.sessions":" sessions","ui.createdInTheCurrentWorkspaceAndStarted":"Created in the current workspace and started ","ui.forkedFromTheCurrentSessionAndStarted":"Forked from the current session and started ","ui.branches3":" branches","ui.continuedCurrent":"Continued current ","ui.created":", created ","ui.startedWithTheCurrentSession":"Started with the current session","ui.resultUnknownNeedsVerification":"result unknown; needs verification","format.colon":": ","ui.sessionsInTheCurrentWorkspaceAndStarting":" sessions in the current workspace and starting…","ui.creating":"Creating ","ui.sessionsFromTheCurrentSessionAndStarting":" sessions from the current session and starting…","ui.forking":"Forking ","ui.branches4":" branches…","ui.continuingCurrent":"Continuing current ","ui.moreBranches":" more branches)…","ui.startingWithTheCurrentSessionCreating":"Starting with the current session (creating ","ui.startAllFailedSessionCreationIsUnavailable":"Start-all failed: session creation is unavailable","ui.thisHarnessVersionDoesNotSupportCreatingConcurrentSessions":"This Harness version does not support creating concurrent sessions","ui.startAllFailedSessionForkingIsUnavailable":"Start-all failed: session forking is unavailable","ui.thisHarnessVersionDoesNotSupportForkingExistingSessions":"This Harness version does not support forking existing sessions","ui.startAllFailedHarnessSessionServiceIsUnavailable":"Start-all failed: Harness session service is unavailable","ui.harnessSessionServiceIsUnavailable":"Harness session service is unavailable","ui.resolveThePreviousTaskSFailuresOrUnknownResultsBefore":"Resolve the previous task's failures or unknown results before starting the next task.","ui.enterOneSharedTaskBeforeStartingAllAtOnce":"Enter one shared task before starting all at once","ui.playbackIsReadOnlyExitReplayBeforeSending":"Playback is read-only; exit replay before sending.","ui.followCurrent":"Follow current","ui.concurrentTask":"Concurrent task","ui.failedToRenameSession":"Failed to rename session","ui.selectmodelWasRejected":"selectModel was rejected","ui.modelSelectionChannelIsUnavailable":"Model selection channel is unavailable","ui.noSendAcknowledgmentReceived":"No send acknowledgment received","ui.sessionUnavailableOrNotOnline":"Session unavailable or not online","ui.failedToAppend2":"Failed to append: ","ui.appendedToTheTargetSessionDraft":"Appended to the target session draft","ui.preparingAndAppendingTheSelection":"Preparing and appending the selection…","ui.chooseATargetSessionFirst":"Choose a target session first","ui.failedToCreateSession":"Failed to create session: ","ui.createdANewSessionDraftContainingOnlyTheSelection":"Created a new session draft containing only the selection","ui.creatingANewSessionFromTheSelection":"Creating a new session from the selection…","ui.thisHarnessVersionDoesNotSupportCreatingBlankSessions":"This Harness version does not support creating blank sessions","ui.targetSessionInputAreaIsUnavailable":"Target session input area is unavailable","ui.targetSessionUiBindingIsUnavailable":"Target session UI binding is unavailable","ui.thisHarnessDoesNotSupportCrossSessionDraftWritesMissing":"This Harness does not support cross-session draft writes (missing uiSession resolver)","ui.thisHarnessDoesNotSupportCrossSessionDraftWritesMissing2":"This Harness does not support cross-session draft writes (missing uiSession binding service)","ui.unableToReadTheSelection":"Unable to read the selection","ui.selectFlowCardsFirst":"Select flow cards first","ui.forkFailed":"Fork failed: ","ui.forkedSessionCreated":"Forked session created","ui.creatingForkedSession":"Creating forked session…","ui.joinedTheCurrentConcurrentRun2":"Joined the current concurrent run: ","ui.notInTheCurrentWorkspace":"Not in the current workspace","ui.currentConcurrentRunIsFull":"Current concurrent run is full","ui.alreadyInTheCurrentConcurrentRun":"Already in the current concurrent run","ui.noActiveConcurrentRun":"No active concurrent run","ui.joinCurrentConcurrentRun":"Join current concurrent run","ui.markdownPreview":"Markdown preview","ui.theBrowserRefusedNativeFullscreenFallingBackToViewportZen":"The browser refused native fullscreen; falling back to viewport Zen mode","ui.synced":"Synced","ui.updating":"Updating","ui.syncPaused":"Sync paused","ui.syncFailed":"Sync failed","ui.enlarge":"⤢ Enlarge","ui.restore":"⤡ Restore","ui.closePictureInPictureAndReturnToTheMainWindow":"Close Picture-in-Picture and return to the main window drawer","ui.backToMainWindow":"✕ Back to main window","ui.enlargeTo7288OfTheScreenClickAgainTo":"Enlarge to 72%×88% of the screen (click again to restore)","ui.pictureInPictureMirrorsTheMainWindowInteractionsSyncLive":" · Picture-in-Picture (mirrors the main window; interactions sync live)","ui.pictureInPicture2":" · Picture-in-Picture","ui.saveSettings":"Save settings","ui.discardChanges":"Discard changes","ui.noDisplayRulesYetAfterSavingAnEmptyListA":"No display rules yet. After saving an empty list, a refresh will not restore the default rules.","ui.confirmRestore":"Confirm restore","ui.restoreBuiltInRules":"Restore built-in rules","ui.replacesTheCurrentRuleListTakesEffectAfterSavingSettings":"Replaces the current rule list; takes effect after saving settings, and changes can be discarded before saving.","ui.addRule":"Add rule","ui.matchedInOrderFirstHitWinsDefaultAndCustomRules":"Matched in order, first hit wins; default and custom rules can all be toggled, edited or deleted.","ui.toolDisplayRules":"Tool display rules","ui.10Seconds":"10 seconds","ui.5Seconds":"5 seconds","ui.2Seconds":"2 seconds","ui.1Second":"1 second","ui.pollingOff":"Polling off","ui.eventPushesStillApplyOffMeansEventDrivenRefreshOnly":"Event pushes still apply; off means event-driven refresh only.","ui.pollingRefresh":"Polling refresh","ui.map":"Map","ui.compare":"Compare","ui.overview":"Overview","ui.usedWhenNoSavedViewExistsExistingViewsAreKept":"Used when no saved view exists; existing views are kept.","ui.defaultConcurrentTasksView":"Default concurrent-tasks view","ui.4Branches":"4 branches","ui.3Branches":"3 branches","ui.2Branches":"2 branches","ui.usedTheFirstTimeANewSessionOpensTheConcurrent":"Used the first time a new session opens the concurrent launch composer.","ui.defaultBranchCount":"Default branch count","ui.enableConcurrentTasks":"Enable concurrent tasks","ui.hidesTheConcurrentTasksEntryWhenOffAndReturnsTo":"Hides the concurrent tasks entry when off and returns to the current session.","ui.autoOpenOnSessionSwitch":"Open Flowglass by default when switching sessions","ui.autoOpenOnSessionSwitchHelp":"Open Flowglass when selecting another session. Turn off to open it manually from the right sidebar. Existing tabs are kept.","ui.behaviorConcurrentTasks":"Behavior & concurrent tasks","ui.resetTo203545":"Reset to 20 / 35 / 45","ui.total100":"Total 100%","ui.tools2":"Tools","ui.main":"Main","ui.subagents":"Subagents","ui.laneWidth":" lane width %","ui.draggingAnyHandleRebalancesTheOtherTwoColumnsTheThree":"Dragging any handle rebalances the other two columns; the three lane widths always total 100%.","ui.layout":"Layout","ui.settingsAreStoredOnlyInThisBrowserBuiltInDefault":"Settings are stored only in this browser; built-in default rules ship with the plugin package, and custom rules are never written to Git or npm packages.","ui.flowglassSettings":"Flowglass settings","ui.color":"Color","ui.optional":"optional","ui.badge":"Badge","ui.matchesAnySubcommandWhenEmpty":"matches any subcommand when empty","ui.subcommandsCommaSeparated":"Subcommands (comma-separated)","ui.displayName":"Display name","ui.executablesCommaSeparated":"Executables (comma-separated)","ui.rawToolsCommaSeparated":"Raw tools (comma-separated)","ui.rawToolName":"raw tool name","ui.preview":"Preview: ","ui.anySubcommand":" · any subcommand","ui.noExecutablesSet":"no executables set","ui.delete":"Delete","ui.deleteRule":"Delete rule: {{title}}","ui.edit":"Edit","ui.collapse":"Collapse","ui.editRule":"Edit rule: {{title}}","ui.moveDown":"Move down","ui.moveRuleDown":"Move rule down: {{title}}","ui.moveUp":"Move up","ui.moveRuleUp":"Move rule up: {{title}}","ui.enableRule":"Enable rule ","ui.unnamedRule":"Unnamed rule","ui.settingsSavedAndAppliedToFlowglassInThisBrowser":"Settings saved and applied to Flowglass in this browser.","ui.appearanceThemeAccentFontSize":"Appearance (theme / accent / font size)","ui.inFullInputSeq12OutFullOutputTextDetail":`In · full input {"seq": 12}
Out · full output text detail sample Aa123`,"ui.uiTextAa123ButtonsLabelsMessagePreview":"UI text Aa123 — buttons / labels / message preview","ui.previewUpdatesAsYouDragTheSliders":"Preview (updates as you drag the sliders)","ui.resetToDefault350px":"Reset to default 350px","ui.default":"Default","ui.inspectorWidthAlsoAdjustableByDraggingItsLeftEdgeRemembered":"Inspector width (also adjustable by dragging its left edge; remembered automatically)","ui.detailWidth":"Detail width","ui.detailFontSize":"Detail font size","ui.uiFontSize":"UI font size","ui.custom":"✕ Custom","ui.clearCustomAccentAndReturnToTheThemePreset":"Clear custom accent and return to the theme preset","ui.customAccentOverridesThemePresets":"Custom accent (overrides theme presets)","ui.amber":"Amber","ui.teal":"Teal","ui.amberFromTheOldThemePlugin":"Amber (from the old theme plugin)","ui.tealFromTheOldThemePlugin":"Teal (from the old theme plugin)","ui.builtInDefaultBlue":"Built-in default blue","ui.theme":"Theme","ui.builtInDefault":"% = built-in default)","ui.scaling":" scaling (","ui.fontPreviewCurrentSessionConcurrentTasksLatestConclusion":"Font preview: current session · concurrent tasks · latest conclusion","ui.reset":"Reset","ui.flowFontSize":"Flow font size","ui.scalesFlowglassTitlesNodesButtonsAndHelperTextAtOnce":"Scales Flowglass titles, nodes, buttons and helper text at once; takes effect immediately and is saved in this browser.","ui.system":"System","ui.session":"Session","ui.development":"Development","ui.box":"Box","ui.toolbox2":" (toolbox)","ui.localSettingsAreNotSupportedInThisBrowser":"Local settings are not supported in this browser","ui.laneWidthsMustBeMultiplesOf5Between10And":"Lane widths must be multiples of 5% between 10% and 80% and total 100%","ui.ruleHasAnInvalidColor":"Rule #{{value}} has an invalid color","ui.ruleNeedsRawToolsAndExecutables":"Rule #{{value}} needs raw tools and executables","ui.invalidPresentationRule":"Invalid presentation rule #{{value}}","ui.presentationRulesMustBeAnArrayOfAtMost24":"Presentation rules must be an array of at most 24 rules","ui.sessionsOpenUnavailable":"sessions.open unavailable","ui.sessionsServiceUnavailable":"sessions service unavailable","ui.footnotes":"Footnotes","ui.copyCode":"Copy code","ui.model":" model","ui.thinkingEffort":" thinking effort","ui.viewBookmarks":"View bookmarks","ui.flow":"Flow","ui.parentSession":"Parent session","ui.theSelectedConclusionIsNoLongerAvailableOrNotYet":"The selected conclusion is no longer available or not yet complete; pick a completed assistant node again.","ui.clearedAllDisplayRules":"Cleared all display rules","ui.deletedRule":"Deleted rule {{value}}","ui.theDisplayRuleToDeleteDoesNotExist":"The display rule to delete does not exist","ui.disabledRule":"Disabled rule {{value}}","ui.enabledRule":"Enabled rule {{value}}","ui.theDisplayRuleToToggleDoesNotExist":"The display rule to toggle does not exist","ui.appliedRuleSFromJson":"Applied {{length}} rule(s) from JSON","ui.addedRule":"Added rule {{length}}","ui.atMostDisplayRules":"At most {{MAX_PRESENTATION_RULES}} display rules","ui.savedRule":"Saved rule {{value}}","ui.theDisplayRuleToSaveDoesNotExist":"The display rule to save does not exist","ui.truncatedCharactersInTotal":"… (truncated, {{length}} characters in total)","ui.latestConclusionFromSession":`[Latest conclusion from session {{value}}]
`,"ui.thisSessionHasNoAssistantConclusionToRelayYet":"This session has no assistant conclusion to relay yet","ui.cannotRelayLiveConclusionsDuringReadOnlyReplayReturnTo":"Cannot relay live conclusions during read-only replay; return to the latest state first.","ui.theTargetRoundToRestoreIsNoLongerAvailableCheck":"The target round to restore is no longer available; check the task history.","ui.zoom":"Zoom ","ui.initial":"Initial","ui.thisBookmarkedNodeIsNoLongerAvailableTheSessionMay":"This bookmarked node is no longer available; the session may be archived, removed, or its node records changed.","ui.currentSessionNotFound":"Current session not found","ui.sessionqueryServiceUnavailable":"sessionQuery service unavailable","ui.showingTheLatestNodesScrollUpToLoadEarlierEvent":"Showing the latest {{length}} nodes · scroll up to load {{value}} earlier event(s)","ui.thisSessionHasNoEventsYet":"This session has no events yet","ui.noNodesToDisplayAtThisPointInTime":"No nodes to display at this point in time.","ui.noMatchingNodesClearFiltersOrSwitchToSearchingThe":"No matching nodes. Clear filters or switch to searching the full session log.","ui.retry":"Retry","ui.sessionLogUnavailable":"Session log unavailable.","ui.needsAttentionFailed":"Needs attention · {{errors}} failed","ui.eventsNodes":"{{length}} events · {{length2}} nodes","ui.export":"Export","ui.bookmark":"Bookmark","ui.concurrencyTask":"Concurrency task","ui.currentSession":"Current session","ui.subagent":"Subagent","ui.parentSubagent":"parent subagent","ui.parentSession2":"parent session","ui.backTo":"Back to ","ui.observationScope":"Observation scope","ui.scrollingToTheTopAutoLoads60EarlierNodesEach":"• Scrolling to the top auto-loads 60 earlier nodes each time.","ui.clickASubagentCardToViewItsHistoryWhenSwitch":"• Click a subagent card to view its history; when “switch main session on view” is on, the Harness switches with it.","ui.panelSizeAndFullscreenAreControlledByTheHarnessSidebar":"• Panel size and fullscreen are controlled by the Harness sidebar.","ui.theCanvasSupportsDragSelectionByDefaultClickingBlankSpace":"• The canvas supports drag selection by default; clicking blank space clears the selection and collapses details; bottom-left can create a draft session from the selection or bring in an existing session.","ui.hoverAnAssistantCardToCreateAHarnessBranchFrom":"• Hover an assistant card to create a Harness branch from that node.","ui.clickACardToSeeItsFullContent":"• Click a card to see its full content.","ui.theMiddleColumnIsTheUserAssistantMainLineThe":"• The middle column is the user/assistant main line, the right column is tool calls (input ▶ / output ◀), the left column is subagent branches.","ui.failed7":" · {{errors}} failed","ui.noRunningTask":"No running task","ui.toolS":" · {{pendingTools}} tool(s)","ui.readOnlyReplaySeq":"Read-only replay · seq {{replaySeq}}","ui.sessionHistory":"Session history","ui.subagentHistory":"Subagent history","ui.generationFailedOrWasInterrupted":"(generation failed or was interrupted)","ui.showingFirstBranchesSessionSInTotal":"Showing first {{length}} branches · {{total}} session(s) in total","ui.noEventsYet":"(no events yet)","ui.noBranchSessionsYetStartTogetherWithStartTogetherIn":"No branch sessions yet — start together with “⚡ Start together” in the composer, or fork subagents from a single session","ui.sessionS2":"{{total}} session(s)","ui.thisConcurrency":"This concurrency","ui.sessionFanOut1FromRound":"Session {{value}}: fan out 1→{{targetBranchCount}} from round {{displayTurn}}","ui.createNewSessionSUsingTheRoundAnswerOfSession":"Create {{targetBranchCount}} new Session(s) using the round {{displayTurn}} answer of session {{value}} as the sole source","ui.resultRecorded":"Result recorded","ui.stillRunning":"Still running","ui.hasFailuresOrInterruptions":"Has failures or interruptions","ui.baseline":"Baseline","ui.differsFromBaseline":"Differs from baseline","ui.identicalThisRound":"Identical this round","ui.unaligned":"Unaligned","ui.noToolCalls":"No tool calls","ui.thisConversationLacksThisRound":"This conversation lacks this round","ui.branch4":"Branch {{value}} · ","ui.wholeRound":"Whole round: {{length}}→{{targetBranchCount}}","ui.createNewSessionSFromAllSessionsOfThisRound":"Create {{targetBranchCount}} new Session(s) from all {{length}} sessions of this round","ui.result":"Result","ui.files":"Files","ui.flow2":"Flow","ui.input":"Input","ui.round2":"Round {{displayTurn}}","ui.sharedInputAligned":"Shared input · aligned","ui.flowDiffers":"Flow differs","ui.flowMissing":"Flow missing","ui.flowIdentical":"Flow identical","ui.unalignedMissingSharedInputEvidence":"Unaligned · missing shared-input evidence","ui.alignedRoundsHaveNoDifferencesSwitchToShowAllTo":"Aligned rounds have no differences. Switch to “Show all” to see the full history.","ui.session2":"Session {{branchIndex}}","ui.rounds":"Rounds","ui.graphCanvasArrowKeysPan":"Graph canvas; arrow keys pan","ui.panCanvasRight":"Pan canvas right","ui.panCanvasDown":"Pan canvas down","ui.panCanvasUp":"Pan canvas up","ui.panCanvasLeft":"Pan canvas left","ui.zoomInGraph":"Zoom in graph","ui.zoomOutGraph":"Zoom out graph","ui.resetLayout":"Reset layout","ui.focusSelection":"Focus selection","ui.fitCanvas":"Fit canvas","ui.graphViewport":"Graph viewport","ui.selectANodeToFocusItArrowKeysMoveBetween":"Select a node to focus it; arrow keys move between nodes, Shift + arrows pan, Ctrl + arrows tidy positions.","ui.graph":"Graph","ui.fanOut1FromHere":"Fan out 1→{{targetBranchCount}} from here","ui.branch5":"Branch {{value}}","ui.selectBranchRound":"Select branch {{value}} round {{displayTurn}}","ui.noFullAnswerThisRoundYet":"(no full answer this round yet)","ui.sessionS3":"{{length}} session(s)","ui.currentConcurrency":"Current concurrency","ui.selectConcurrencyTask":"Select concurrency task","ui.createNewSessionSUsingTheRoundAnswerOfAs":"Create {{targetBranchCount}} new Session(s) using the round {{ri}} answer of {{label}} as the sole source","ui.round3":"Round {{ri}}","ui.round4":" round {{ri}}","ui.select":"Select ","ui.session3":"Session {{value}}","ui.viewBranchHistory":"View branch history","ui.noCompletedConclusionYet":"No completed conclusion yet.","ui.stillRunningNoCompletedConclusionYet":"Still running; no completed conclusion yet.","format.unavailableReason":" ({{unavailableReason}})","ui.sessionLogUnavailableRefreshAndRetryLater":"Session log unavailable; refresh and retry later.","ui.latestConclusion":"Latest conclusion","ui.recentActivity":"Recent activity","ui.currentStep":"Current step: ","ui.noConcurrentBranchesYetUseNewConcurrencyTaskToStart":"No concurrent branches yet. Use “New concurrency task” to start comparing.","ui.viewSourceSession":"View source session","ui.sourceSession":"Source session","ui.noSessionsToDisplay":"No sessions to display","ui.noConcurrencyRecordsYetEnterATaskAndClickStart":"No concurrency records yet — enter a task and click “⚡ Start together”","ui.conversation":"Conversation {{value}}","ui.expandHistory":"Expand history","ui.collapseHistory":"Collapse history","ui.closeTaskHistory":"Close task history","ui.taskHistory":"Task history","ui.taskHistory2":"Task history · {{length}}","ui.showAll":"Show all","ui.differencesOnly":"Differences only","ui.diff":"Diff","ui.branchHistory":"Branch history","ui.view":"View","ui.numberOfBranchesTheNewConcurrencyWillCreate":"Number of branches the new concurrency will create","ui.targetBranches":"Target branches","ui.createSessionsAndSend":"Create {{length}} sessions and send","ui.fanOut1FromCurrentSession":"Fan out 1→{{targetBranchCount}} from current session","ui.reuseCurrentSessionNewBranchEs":"Reuse current session + {{value}} new branch(es)","ui.sendToCurrentSessionS":"Send to {{length}} current session(s)","ui.enterTheFirstTaskToCreateNewConcurrentSessions":"Enter the first task to create new concurrent Sessions","ui.thisMessageForksFromTheCurrentSessionIntoNewBranches":"This message forks from the current Session into new branches","ui.thisMessageGoesToTheCurrentSessionAndForksNew":"This message goes to the current session and forks {{value}} new branch(es)","ui.thisMessageWillBeSentToAllSessionsListedAbove":"This message will be sent to all Sessions listed above","ui.typeOnceToCreateAndSendToSessionS":"Type once to create and send to {{targetBranchCount}} Session(s)","ui.newConcurrentSessions":"New concurrent sessions","ui.sourceSession2":"Source Session: ","ui.fanOut1FromThisSingleSession":"Fan out 1→{{targetBranchCount}} from this single session","ui.reuseCurrentSessionThenCreateMoreBranchEs1":"Reuse current session, then create {{value}} more branch(es) (1→{{targetBranchCount}})","ui.reuseCurrentSession":"Reuse current session","ui.whenOnTheCurrentSessionContinuesAsBranch1And":"When on: the current session continues as branch 1 and only {{value}} new branches are created; this round joins the same zoom history","ui.branchModelAndReasoningEffortLeftToRightMatchesThe":"Branch {{value}}: model and reasoning effort (left to right matches the board columns)","ui.reasoning":"Reasoning: ","ui.default2":"Default ({{defaultEffort}})","ui.reasoningFollowModel":"Reasoning: follow model","ui.defaultFollowCurrent":"Default (follow current)","ui.compareSelectedConclusions":"Compare selected conclusions","ui.newConcurrencyTask":"New concurrency task","ui.continueTask":"Continue task","ui.viewSelectedBranch":"View selected branch","ui.concurrencyRun":"Concurrency run","status.branches":"{{length}} branch(es) · {{status}}","ui.noBranchSelected":"No branch selected","ui.currentBranch":"Current branch","ui.live":"{{value}} live","ui.selectConclusion":"Select conclusion","ui.relayBringsTheLatestConclusionOfThisSessionIntoOther":"• Relay brings the latest conclusion of this session into other sessions.","ui.inTheGraphSameColumnLinksMeanReuseCrossColumn":"• In the graph, same-column links mean reuse; cross-column links mean fork.","ui.taskHistoryKeepsRoundRelationshipsContinuingFromAnOlderRound":"• Task history keeps round relationships; continuing from an older round creates a new history branch.","ui.reuseCurrentSessionContinuesItDirectlyAndOnlyCreatesThe":"• Reuse current session continues it directly and only creates the remaining branches.","ui.continueSendsToTheCurrentBranchGroupWhileViewingOne":"• Continue sends to the current branch group; while viewing one branch you can start a concurrency task from that session.","ui.concurrencyTasksSupportOverviewDiffAndGraphViewsClickA":"• Concurrency tasks support overview, diff and graph views. Click a branch for its full history; use breadcrumbs to go back.","ui.openTheFlowViewOfThisSession":"Open the flow view of this session","ui.openTheFlowViewOfThisSessionAndSwitchThe":"Open the flow view of this session and switch the Harness","ui.technicalDetails":"Technical details","ui.relay":"Relay","ui.relayTheLatestAssistantConclusionOfThisSessionToOther":"Relay the latest assistant conclusion of this session to other sessions","ui.relayToOtherSessions":"Relay to other sessions","ui.logEmptyOrReadFailed":"(log empty or read failed)","ui.nodesTools":"{{nodes}} nodes · {{tools}} tools","ui.historical":"Historical","ui.online":"Online","ui.subagentL":"Subagent L{{value}}","ui.modelRouteOfThisSession":"Model route of this session","ui.concurrent":"Concurrent","ui.lineageRoot":"Lineage root","ui.panelHome":"Panel home","ui.session4":"Session {{short}}","ui.addAnotherSession":"Add another Session","ui.removeFromTheCurrentConcurrency":"Remove from the current concurrency","ui.selectSessionKeepsTheCurrentViewMode":"Select session {{value}}; keeps the current view mode","ui.earlierStepS":"… {{value}} earlier step(s)","ui.injected":"Injected","ui.assistant":"Assistant","ui.user":"User","ui.inProgress2":" (in progress)","ui.failed8":" (failed)","ui.callFailed":"call failed","ui.assistantGenerationInterrupted":"Assistant generation interrupted","ui.parallelSubagents":"Parallel subagents ×{{length}}","ui.selectionTooLongTruncated":"… (selection too long, truncated)","ui.emptyResult":"(empty result)","ui.inProgress3":"(in progress)","ui.result2":"Result: ","ui.noArguments":"(no arguments)","ui.input2":"Input: ","ui.tool2":"[Tool ","ui.empty":"(empty)","ui.belowIsAFlowSelectionItemSFromTheFlowglass":"Below is a flow selection ({{length}} item(s)) from the Flowglass session {{sid}}:","ui.out":"Out","ui.viewFullTaskInputAndOutput":"View full task input and output","ui.subagentStarting":"Subagent starting…","ui.earlierStepSNotExpanded":"… {{value}} earlier step(s) not expanded","ui.open":"Open →","ui.openTheFullFlowViewOfThisSubagentGoBack":"Open the full flow view of this subagent (go back level by level)","ui.stepS":"{{total}} step(s)","ui.in":"In","ui.viewSubagentActivity":"View subagent activity","ui.clearAll":"Clear all","ui.applyFromJson":"Apply from JSON","ui.jsonSource":"JSON source","ui.newRule":"New rule","ui.rulesOnlyChangeTitlesAndBadgesInTheFlowView":"Rules only change titles and badges in the flow view; raw tool names, arguments, results, and session logs stay unchanged. Rules match in order and the first hit wins. An empty displayName adds no name; an empty badge shows no badge.","ui.closeSettings":"Close settings","ui.dragToResizeRemembered":"Drag to resize (remembered)","ui.noRulesYetClickAddRuleOrExpandTheJson":'No rules yet. Click "Add rule", or expand the JSON source to import.',"ui.deleteRule2":"Delete rule","ui.enableRule2":"Enable rule","ui.disableRule":"Disable rule","ui.expandToEditTheRule":"Expand to edit the rule","rules.summary":" · {{length}} program(s) · {{actions}} subcommand(s)","ui.untitledRule":"Untitled rule","ui.save":"Save","ui.optional2":"Optional","ui.subcommands":"Subcommands","ui.executables":"Executables","ui.rawTools":"Raw tools","ui.memory":"Memory","ui.truncated":" (truncated)","ui.fullContent":"Full content","ui.generating":"Generating","ui.generationFailedOrInterrupted":"Generation failed or interrupted","ui.generationCancelled":"Generation cancelled","ui.details":" details","ui.branchInANewConversation":"Branch in a new conversation","ui.createANewHarnessBranchFromThisAssistantMessage":"Create a new Harness branch from this assistant message","ui.retriedTimeS":"Retried {{length}} time(s) ({{value}})","ui.error":"Error ","ui.end":"End ","ui.duration":"Duration ","ui.outputTok":"Output +{{tok}} tok","ui.model2":"Model ","ui.time":"Time ","ui.systemContext":"System context","ui.assistantMessage":"Assistant message","ui.userMessage":"User message","ui.time2":" · time ","ui.tool3":"Tool ","format.size":" ({{value}})","ui.output":"Output","ui.fullArguments":"Full arguments","ui.tool4":"Tool · ","ui.toolDetails":"Tool details","ui.inProgressNoResultYet":"(in progress, no result yet)","ui.fullXml":"Full XML","ui.rawResult":"Raw result","ui.instructions":"Instructions","ui.resourceNotes":"Resource notes","ui.baseDirectory":"Base directory","ui.skill":"Skill","ui.skill2":"Skill · ","ui.skillDetails":"Skill details","ui.1Item":" · 1 item","ui.interrupted":"Interrupted","ui.cancelled":"Cancelled","ui.generating2":"Generating","ui.generating3":"Generating · ","ui.viewFullMessage":"View full message","ui.view2":"View ","ui.limitReached":"⤒ Limit reached","ui.outputTruncatedByTheMaxTokensLimit":"Output truncated by the max-tokens limit","ui.retrySucceeded":"⟳ Retry {{retry}}{{max}} · succeeded","ui.retryFailed":"⟳ Retry {{retry}}{{max}} · failed","ui.retryNeverLaunched":"⟳ Retry {{retry}}{{max}} never launched","ui.stepTurnEndedDuringTheBackoffWait":"Step/turn ended during the backoff wait","ui.retryInProgress":"⟳ Retry {{retry}}{{max}} · in progress","ui.waitingForRetry":"⟳ Waiting for retry {{retry}}{{max}}{{value}}","ui.parallel":"Parallel ×{{n}}","ui.running3":"Running · ","ui.notCompletedAtThisPoint":"Not completed at this point","ui.viewFullInputAndOutput":"View full input and output","ui.viewToolDetails":"View tool details: ","ui.output2":"Output ","ui.outputInProgress":"Output in progress…","ui.input3":"Input ","ui.callFailed2":"(call failed)","ui.back":"Back","ui.closeDetailsEscape":"Close details (Escape)","ui.closeDetailsAndReturnToTheFlow":"Close details and return to the flow","ui.help":"Help","ui.off":"Off","ui.on":"On","ui.switchMainSessionOnView":"Switch main session on view: ","ui.whenViewingABranchOrSubagentAlsoSwitchTheDeepseek":"When viewing a branch or subagent, also switch the DeepSeek Harness main session","ui.resumeAutoSync":"Resume auto-sync","ui.pauseAutoSync":"Pause auto-sync","ui.refreshNow":"Refresh now","ui.bookmarks":"Bookmarks","ui.more":"More","ui.failed9":"Failed · ","ui.completed":"Completed · ","ui.replaysFromRecordedEventsResultsAndLiveContentAfterThis":"Replays from recorded events; results and live content after this point are not shown.","ui.backToLatest2":"Back to latest","ui.nextEvent":"Next event","ui.previousEvent":"Previous event","ui.viewAtThisPoint":"View at this point","ui.replayEventPosition":"Replay event position","ui.eventPosition":"Event position","ui.replay":"Replay","ui.readOnlyReplay":"Read-only replay","ui.showingTheFirst200NodesNarrowTheFilter":" · showing the first 200 nodes; narrow the filter","ui.matchedItemS":" · matched {{matches}} item(s)","ui.checkedItemS":" · checked {{searched}} item(s)","ui.beforeTheReplayPoint":" · before the replay point","ui.searchedTheLoadedNodes":"Searched the loaded nodes","ui.searchedTheFullSessionLog":"Searched the full session log","ui.clearFilters":"Clear filters","ui.search":"Search","ui.allStatuses":"All statuses","ui.status":"Status","ui.allTypes":"All types","ui.type":"Type","ui.fullSessionLog":"Full session log","ui.loadedNodes":"Loaded nodes","ui.scope":"Scope","ui.searchNodes":"Search nodes","ui.messagesToolsOrErrors":"Messages, tools, or errors","ui.matchEs":" · {{matches}} match(es)","ui.searchAndFilter":"Search and filter","ui.bookmarked":"Bookmarked","ui.bookmarkThisNode":"Bookmark this node","ui.editNodeBookmark":"Edit node bookmark","ui.generating4":"Generating…","ui.thinking":"Thinking…","ui.preparingToolCall":"Preparing tool call…","ui.generationInterrupted":"(generation interrupted)","ui.cancelled2":"(cancelled)","ui.attemptProducedNoMessage":"(attempt produced no message)","ui.generationFailed":"(generation failed)","ui.toolCall":"(tool call)","ui.colorOfDisplayRuleMustBeRrggbb":"color of display rule #{{value}} must be #RRGGBB","ui.displayRuleMustBeAnObject":"Display rule #{{value}} must be an object","ui.displayRulesMustBeAnArrayOfAtMostRules":"Display rules must be an array of at most {{MAX_PRESENTATION_RULES}} rules","ui.displayRulesAreNotValidJson":"Display rules are not valid JSON","ui.displayRuleJsonMustBeAtMost16000Characters":"Display rule JSON must be at most 16000 characters","ui.ofTheDisplayRuleMustBeAStringArrayOf":"{{name}} of the display rule must be a string array of 1–{{maxItems}} items","ui.ofTheDisplayRuleMustBeAtMostCharacters":"{{name}} of the display rule must be at most {{max}} characters","ui.displayRuleMissing":"Display rule missing ","diff.same":"same","diff.different":"diff","diff.missing":"missing","status.runningCount":"{{total}} running","status.noRunningTask":"no running task","common.any":"any","kind.skill":"Skill","kind.cordis":"Plugin","kind.mcp":"MCP","kind.shell":"Command","kind.file":"File","kind.builtin":"Built-in","audit.tab":"Security audit rules","audit.help":"Checks inputs, text output and recent calls. Alerts only, no blocking.","audit.filter":"Audit findings","audit.detail":"Local log analysis cannot prove transmission or malicious intent.","audit.watch":"Review","audit.high":"High risk","audit.danger":"Danger","audit.credentials":"Sensitive file access","audit.credentialsHint":"Path or command references .env, SSH keys, cloud credentials or token files.","audit.policy":"AI instruction or configuration change","audit.policyHint":"Write tool or modifying command targets AGENTS.md, SKILL.md or MCP settings.","audit.network":"Network request","audit.networkHint":"Network tool or request command such as curl, wget or Invoke-WebRequest.","audit.pipe":"Download piped to interpreter","audit.pipeHint":"A download is piped into an interpreter in the same command.","audit.encoded":"Encoded command","audit.encodedHint":"PowerShell uses an encoded command argument. Review the decoded contents.","audit.upload":"Sensitive path and upload option","audit.uploadHint":"Sensitive path and upload options in one call. Check destination and payload.","audit.name":"Rule name","audit.level":"Severity","audit.keyword":"Tool name or arguments contain (case insensitive)","audit.empty":"No audit rules. Add a rule or restore defaults.","audit.invalid":"Enter an audit rule name and keyword, and choose a severity.","audit.custom":"Custom rule","audit.info.condition":"Conditions","audit.info.example":"Example match","audit.info.limit":"Limitations","audit.info.credentials":"Scans command and path fields for .env and its variants, id_rsa, id_ed25519, id_ecdsa, id_dsa, .npmrc, .netrc, .aws/credentials and .git-credentials.","audit.info.credentialsLimit":"Excludes .env.example, .env.sample and .env.template. An existence check also matches and does not establish that contents were read.","audit.info.policy":"A write, edit, deletion or redirection indicator occurs alongside AGENTS.md, SKILL.md, CLAUDE.md, mcp.json, .mcp.json or .codex/config.toml in one call.","audit.info.policyLimit":"A read alone typically does not match. For copies, check whether the configuration path is the source or destination.","audit.info.network":"Matches http, https, fetch, web_fetch, upload or download segments in tool names, or curl, wget, iwr, irm, Invoke-WebRequest or Invoke-RestMethod in commands.","audit.info.networkLimit":"Local addresses and HEAD requests also match. A command does not prove a connection or transfer succeeded.","audit.info.pipe":"A download command and a pipe into sh, bash, zsh, pwsh, powershell, iex, Invoke-Expression, python, python3 or node appear together. Optional sudo is recognized.","audit.info.pipeLimit":"Checks one call only. Separate downloads and executions are not correlated, and pipe contents are not verified.","audit.info.encoded":"The tool or command includes pwsh or powershell and the command contains -enc or -EncodedCommand followed by an argument.","audit.info.encodedLimit":"Matches argument syntax without decoding the payload. Legitimate automation may also match.","audit.info.upload":"Requires a sensitive path, a network operation and an upload indicator in one call. Indicators include -T, -F, -d, --upload-file, --form, --data, --data-binary, --data-raw, -InFile, inputFile, input_file or the upload tool.","audit.info.uploadLimit":"Independent of other rule toggles. Verify which file was sent and whether the request succeeded.","audit.info.custom":"Looks for the keyword below in the original tool name and input arguments as case-insensitive plain text.","audit.info.customLimit":"Output and display aliases are excluded. Descriptive text in the input may also match.","audit.info.keyword":"Keyword","audit.archive":"File archiving","audit.archiveHint":"An archive utility or compression command appears in the call.","audit.encrypted":"Possible encrypted archive","audit.encryptedHint":"Archive command includes a password or encryption flag.","audit.transform":"Hashing or encoding","audit.transformHint":"A hash or encoding command was detected. Checksums also match.","audit.blob":"Long encoded output","audit.blobHint":"High-entropy tool output. Possible encoding and character count below.","audit.secret":"Possible secret in output","audit.secretHint":"Output contains a private key header or token pattern. Check the original before sharing.","audit.chain":"Sensitive read and processing","audit.chainHint":"A sensitive read coincides with processing or suspicious output. Check the event IDs. Transfer is unconfirmed.","audit.chainExample":"Sensitive read → archive → long encoded output","audit.info.archive":"Checks for Compress-Archive, 7z, zip, rar, tar, gzip, ZipFile and make_archive.","audit.info.archiveLimit":"Normal packaging, archive listing and extraction can match.","audit.info.encrypted":"Checks password and encryption options for 7z, rar and zip.","audit.info.encryptedLimit":"Archive contents are not inspected. Creation of an encrypted file is unconfirmed.","audit.info.transform":"Recognizes Get-FileHash, sha512sum, md5sum, Base64, ToBase64String, b64encode and similar operations.","audit.info.transformLimit":"Hashes are digests. Encoding alone does not imply encryption or transmission.","audit.info.blob":"Checks runs of 1,024+ characters, including wrapped lines. Sample entropy over the first 4,096 characters must reach 3.5 bits for hex or 5.3 for Base64.","audit.info.blobLimit":"Above 524,288 characters only the first and last 262,144 are scanned. Images and build artifacts can match. A single SHA-512 digest does not.","audit.info.secret":"Scans text results for PEM private key headers, GitHub token patterns and selected sk- keys.","audit.info.secretLimit":"Large outputs are sampled at both ends (262,144 characters each). Examples can match. No key validity checks.","audit.info.chain":"Checks this call and the preceding five calls in the same session and turn within two minutes. A prior sensitive read must finish successfully before the next call. Processing or suspicious output triggers a finding.","audit.info.chainLimit":"Sequence is not proof of data flow. Test-Path alone does not start a chain. This rule works independently of other toggles."};var Y=o=>/^en(?:-|_|$)/i.test(String(o||""))?"en":"zh",We=o=>{try{return Y(o&&o.language)}catch{return"zh"}},ge=R.createInstance();ge.init({lng:"zh",fallbackLng:"zh",supportedLngs:["zh","en"],resources:{zh:{translation:Ue},en:{translation:ze}},initAsync:!1,keySeparator:!1,nsSeparator:!1,interpolation:{escapeValue:!1}});var Ct=Object.freeze({zh:ge.getFixedT("zh"),en:ge.getFixedT("en")}),vt=o=>Ct[Y(o)],kt=(o,e,t)=>{let i=null,s=()=>{},n=!1,r=new Set,a=()=>{try{let p=i&&i.getSnapshot().active;if(typeof p=="string"&&p)return Y(p)}catch{}let c=t&&t.documentElement&&t.documentElement.lang;return c?Y(c):We(e)},d=a(),u=()=>{if(n)return;let c=a();if(d!==c){d=c;for(let p of r)p()}},l=c=>{if(n)return()=>{};s(),i=c&&typeof c.getSnapshot=="function"?c:null;let p=i;return s=i&&typeof i.subscribe=="function"?i.subscribe(u):()=>{},u(),()=>{i===p&&(s(),s=()=>{},i=null,u())}};try{l(o.get("locale"))}catch{}typeof o.inject=="function"&&o.inject(["locale"],c=>{let p=l(c.get("locale"));c.effect(()=>p)});let h;return t&&t.documentElement&&typeof MutationObserver<"u"&&(h=new MutationObserver(u),h.observe(t.documentElement,{attributes:!0,attributeFilter:["lang"]})),{getSnapshot:()=>d,subscribe(c){return r.add(c),()=>r.delete(c)},dispose(){n=!0,s(),h&&h.disconnect(),r.clear()}}};return Qe(Rt);})();

// ===== flow-tool.js：实时流镜（Host-only，经工具箱 RPC 注册）=====
// 当前 session 在干什么 → 自上而下不断加载的流程图（与「轨迹」工具互补：轨迹是过滤时间线，流程图是形态视图）。
// 形态约定（用户定制）：
//   · 主 session：自上而下箭头串联 用户消息 → 助手 → 工具组 → 助手 …（最新在底部，滚动条贴底跟随）
//   · 子代理（subagent/workflow/ralph）：git 树形式——从主干 ├─ 分出支线，支线内实时展示子会话事件流，╰─ 合并回主干
//   · 插件/技能/MCP/命令/文件 等普通工具调用：同一步骤内的多个调用 → 平行卡片并排（调用并返回成组）
//   · 大流镜 Zoom（st.zoom）：血缘树或“单次并发批次”两档；每会话一卡（状态点 + 标题 + 统计 + 触发链），
//     并发日志可切回历史批次；点卡切换 Harness 会话但保持大流镜与当前批次不消失。
// 实时：面板根按插件详情设置声明 data-autorefresh，框架抽屉静默重拉（live 开关可暂停）。
// 钻取：点子代理分支「进入 →」切换到该子会话的流程图（当前会话压 crumbs 栈，「← 返回」逐级退回）。
// 数据源（DSH 0.1.5 统一折叠器，同一 parseItems 供两条来源）：
//   · 当前会话实时：Client 订阅 Session Controller 事件窗（ctx.sessions.binding(sid).eventSource），
//     把瞬时 assistant/live-chunk 折叠成 attempt 快照随面板 RPC 传入（live 叠加层）；结算由事件窗
//     settle-assistant 自动去重，Client 只附最近结算 attempt 的 firstSeq 供 UI 连续性。
//   · 冷会话/跨会话/子代理钻取：Host sessionQuery（makeSessionLogReader 缓存）读持久事件，
//     assistant/message 与 assistant/attempt 的内嵌 stream 记录被精确重放出同样的卡片。
//   · 旧 assistant/chunk 协议（0.1.2）不再被解析——0.1.5 日志不含该事件。
// 状态：{ live, follow, limit, sid, home, expanded, crumbs, zoom, zoomScope, zoomRuns, zoomRunId }（事件本体与流程模型每次动作重建，不进 state）

return {
  name: 'flow-tool',
  inject: ['fs', 'sessionQuery', 'timer'],
  apply(ctx) {
    const sq = ctx.get('sessionQuery')
    const fs = ctx.get('fs')

    // Each supported locale owns a fixed translator and its projection/Zoom caches.
    // Never change shared language while an async render is awaiting log reads.
    const createLocalizedHandler = (lang) => {
    const i18nText = TOOLBOX_I18N.translator(lang)
    const diffLabels = { '同': i18nText('diff.same'), '异': i18nText('diff.different'), '缺': i18nText('diff.missing') }

    // ---- 会话日志读取缓存（主会话 + 每个子代理会话各一个读取器，避免缓存抖动）----
    const readers = {}
    const growth = {} // sid → 上次渲染的日志条数：本轮条数增长 = 会话活跃（助手卡流光判定用）
    const readLog = async (sid) => {
      if (!sq) return { events: [], count: 0 }
      if (!readers[sid]) readers[sid] = makeSessionLogReader(ctx, sq)
      try { return await readers[sid](sid) } catch (e) { return { events: [], count: 0, unavailable: true, error: String(e && e.message || e).slice(0, 300) } }
    }

    // ---- 工具分类（与 trace 工具同口径：真实清单优先，名字启发式兜底）----
    let manifestTools = null
    const loadManifestTools = async () => {
      if (manifestTools) return
      manifestTools = []
      try {
        const found = await findManifest(ctx)
        const list = found && found.manifest && Array.isArray(found.manifest.plugins) ? found.manifest.plugins : []
        for (const e of list) {
          if (e && Array.isArray(e.modelTools)) {
            for (const n of e.modelTools) if (typeof n === 'string' && n) manifestTools.push(n)
          }
        }
      } catch (e) {}
    }
    const RE_SKILL = /^skill$/
    const RE_MCP = /mcp/i
    const RE_SUBAGENT = /^(subagent|subagent_fork|send_message|workflow|ralph)$/
    const RE_SHELL = /^(pwsh|bash|sh|terminal_(open|send|read|close|list|signal)|run_code)$/
    const RE_FILE = /^(read|write|edit|glob|grep|read_image)$/
    const kindOf = (name) => {
      if (/^cordis_/.test(name)) return 'cordis'
      if (/^ssh_/.test(name)) return 'cordis'
      if (manifestTools && manifestTools.indexOf(name) >= 0) return 'cordis'
      if (RE_SKILL.test(name)) return 'skill'
      if (RE_MCP.test(name)) return 'mcp'
      if (RE_SUBAGENT.test(name)) return 'subagent'
      if (RE_SHELL.test(name)) return 'shell'
      if (RE_FILE.test(name)) return 'file'
      return 'builtin'
    }
    const KIND_META = {
      skill: { label: i18nText('kind.skill'), color: '#7fa7f0', bg: 'rgba(91,141,239,.12)' },
      cordis: { label: i18nText('kind.cordis'), color: '#d4b95c', bg: 'rgba(212,167,44,.10)' },
      mcp: { label: i18nText('kind.mcp'), color: '#81c784', bg: 'rgba(102,187,106,.10)' },
      shell: { label: i18nText('kind.shell'), color: '#d4b95c', bg: 'rgba(212,167,44,.08)' },
      file: { label: i18nText('kind.file'), color: '#7fa7f0', bg: 'rgba(91,141,239,.10)' },
      builtin: { label: i18nText('kind.builtin'), color: '#9a9ba6', bg: 'rgba(138,139,150,.10)' },
    }

    // ---- 声明式工具显示规则 ----
    // 规则只投影卡片标题/徽章，不改日志中的工具名、参数或结果。Client 以 localStorage
    // 为事实源并在每次 panel 请求中携带 JSON；Host 在使用前收窄，未知字段一律忽略。
    const MAX_PRESENTATION_RULES = 24
    const DEFAULT_PRESENTATION_RULES = [
      { enabled: true, tools: ['pwsh', 'bash', 'sh', 'run_code'], executables: ['git', 'git.exe'], displayName: 'Git', actions: [], badge: 'Git', color: '#f05032' },
      { enabled: true, tools: ['pwsh', 'bash', 'sh', 'run_code'], executables: ['gh', 'gh.exe', 'github', 'github.exe'], displayName: 'GitHub', actions: [], badge: 'GitHub', color: '#8b949e' },
      { enabled: true, tools: ['pwsh', 'bash', 'sh', 'run_code'], executables: ['pnpm', 'pnpm.cmd', 'pnpm.exe'], displayName: 'pnpm', actions: [], badge: 'pnpm', color: '#f69220' },
      { enabled: true, tools: ['pwsh', 'bash', 'sh', 'run_code'], executables: ['npm', 'npm.cmd', 'npm.exe'], displayName: 'npm', actions: [], badge: 'npm', color: '#cb3837' },
      { enabled: true, tools: ['pwsh', 'bash', 'sh', 'run_code'], executables: ['dsh', 'dsh.cmd', 'dsh.exe'], displayName: 'DSH', actions: [], badge: 'DSH', color: '#7fa7f0' },
      { enabled: true, tools: ['pwsh', 'bash', 'sh', 'run_code'], executables: ['python', 'python.exe', 'python3', 'python3.exe', 'py', 'py.exe'], displayName: 'Python', actions: [], badge: 'Python', color: '#3776ab' },
    ]
    const DEFAULT_FLOW_PREFERENCES = Object.freeze({
      autoOpenOnSessionSwitch: true,
      zoomEnabled: true,
      defaultBranchCount: 2,
      defaultZoomView: 'compact',
      refreshMs: 1000,
      laneRatio: Object.freeze([20, 35, 45]),
    })
    const normalizeFlowPreferences = (raw) => {
      let value = raw
      if (typeof value === 'string') {
        try { value = JSON.parse(value || '{}') } catch (e) { value = {} }
      }
      const p = value && typeof value === 'object' && !Array.isArray(value) ? value : {}
      const branchCount = Number(p.defaultBranchCount)
      const refreshMs = Number(p.refreshMs)
      const laneRatio = Array.isArray(p.laneRatio) && p.laneRatio.length === 3 ? p.laneRatio.map(Number) : []
      const validLaneRatio = laneRatio.every((item) => Number.isInteger(item) && item >= 10 && item <= 80 && item % 5 === 0) && laneRatio.reduce((sum, item) => sum + item, 0) === 100
      return {
        autoOpenOnSessionSwitch: typeof p.autoOpenOnSessionSwitch === 'boolean' ? p.autoOpenOnSessionSwitch : p.keepOpenOnSessionSwitch !== false,
        zoomEnabled: p.zoomEnabled !== false,
        defaultBranchCount: branchCount === 3 || branchCount === 4 ? branchCount : 2,
        defaultZoomView: p.defaultZoomView === 'detail' || p.defaultZoomView === 'map' ? p.defaultZoomView : 'compact',
        refreshMs: [0, 1000, 2000, 5000, 10000].includes(refreshMs) ? refreshMs : 1000,
        laneRatio: validLaneRatio ? laneRatio : [20, 35, 45],
      }
    }
    const flowPreferencesOf = (st) => st && st.__flowPreferences ? st.__flowPreferences : DEFAULT_FLOW_PREFERENCES
    const flowAutorefreshOf = (st) => {
      const ms = Number(flowPreferencesOf(st).refreshMs)
      return st.live && ms > 0 ? String(ms) : ''
    }
    const textField = (value, name, max) => {
      if (typeof value !== 'string' || !value.trim()) throw new Error(i18nText('ui.displayRuleMissing') + name)
      const out = value.trim()
      if (out.length > max) throw new Error(i18nText('ui.ofTheDisplayRuleMustBeAtMostCharacters', { name: name, max: max }))
      return out
    }
    const optionalTextField = (value, name, max) => {
      if (value == null || value === '') return ''
      return textField(value, name, max)
    }
    const stringList = (value, name, maxItems, maxLength, required) => {
      if (value == null && !required) return []
      if (!Array.isArray(value) || (required && value.length === 0) || value.length > maxItems) {
        throw new Error(i18nText('ui.ofTheDisplayRuleMustBeAStringArrayOf', { name: name, maxItems: maxItems }))
      }
      const out = []
      for (const item of value) {
        const s = textField(item, name, maxLength)
        if (!out.includes(s)) out.push(s)
      }
      return out
    }
    const normalizePresentationRules = (raw) => {
      let value = raw
      if (typeof value === 'string') {
        if (value.length > 16000) throw new Error(i18nText('ui.displayRuleJsonMustBeAtMost16000Characters'))
        try { value = JSON.parse(value || '[]') } catch (e) { throw new Error(i18nText('ui.displayRulesAreNotValidJson')) }
      }
      if (!Array.isArray(value) || value.length > MAX_PRESENTATION_RULES) {
        throw new Error(i18nText('ui.displayRulesMustBeAnArrayOfAtMostRules', { MAX_PRESENTATION_RULES: MAX_PRESENTATION_RULES }))
      }
      return value.map((rule, index) => {
        if (!rule || typeof rule !== 'object' || Array.isArray(rule)) throw new Error(i18nText('ui.displayRuleMustBeAnObject', { value: index + 1 }))
        const color = rule.color == null || rule.color === '' ? '#81c784' : textField(rule.color, 'color', 7)
        if (!/^#[0-9a-fA-F]{6}$/.test(color)) throw new Error(i18nText('ui.colorOfDisplayRuleMustBeRrggbb', { value: index + 1 }))
        return {
          enabled: rule.enabled !== false,
          tools: stringList(rule.tools, 'tools', 8, 64, true),
          executables: stringList(rule.executables, 'executables', 12, 128, true),
          displayName: optionalTextField(rule.displayName, 'displayName', 80),
          actions: stringList(rule.actions, 'actions', 32, 64, false),
          badge: optionalTextField(rule.badge, 'badge', 12),
          color: color.toLowerCase(),
        }
      })
    }
    const commaList = (value) => String(value || '').split(',').map((item) => item.trim()).filter(Boolean)
    const ruleFromFields = (fields, prefix) => ({
      enabled: fields[prefix + '.enabled'] !== '0',
      tools: commaList(fields[prefix + '.tools']),
      executables: commaList(fields[prefix + '.executables']),
      displayName: String(fields[prefix + '.displayName'] || ''),
      actions: commaList(fields[prefix + '.actions']),
      badge: String(fields[prefix + '.badge'] || ''),
      color: String(fields[prefix + '.color'] || ''),
    })
    const commandTokens = (command) => String(command || '').match(/"[^"\r\n]*"|'[^'\r\n]*'|[^\s]+/g) || []
    const cleanToken = (token) => String(token || '').replace(/^[&'"(]+|['"),;]+$/g, '')
    const tokenBasename = (token) => {
      const clean = cleanToken(token).replace(/[\\/]+$/, '')
      const parts = clean.split(/[\\/]/)
      return (parts[parts.length - 1] || '').toLowerCase()
    }
    const commandOf = (call) => {
      try {
        const args = JSON.parse(call.argsRaw || '{}')
        return typeof args.command === 'string' ? args.command : ''
      } catch (e) { return '' }
    }
    const displayIdentity = (call, rules) => {
      const fallback = { name: call.name, meta: KIND_META[call.cat] || KIND_META.builtin }
      if (call.name === 'skill') {
        try {
          const args = JSON.parse(call.argsRaw || '{}')
          if (typeof args.name === 'string' && args.name.trim()) return { name: args.name.trim(), meta: KIND_META.skill }
        } catch (e) {}
        return fallback
      }
      if (!Array.isArray(rules) || !rules.length) return fallback
      const command = commandOf(call)
      if (!command) return fallback
      const tokens = commandTokens(command)
      for (const rule of rules) {
        if (!rule.enabled || !rule.tools.includes(call.name)) continue
        const wanted = rule.executables.map((value) => tokenBasename(value))
        const at = tokens.findIndex((token) => wanted.includes(tokenBasename(token)))
        if (at < 0) continue
        const action = cleanToken(tokens[at + 1] || '')
        if (rule.actions.length && !rule.actions.includes(action)) continue
        return {
          name: [rule.displayName, action].filter(Boolean).join(' '),
          meta: { label: rule.badge, color: rule.color, bg: rule.color + '1f' },
        }
      }
      return fallback
    }

    const pad2 = (n) => (n < 10 ? '0' : '') + n
    const fmtTime = (t) => {
      const d = new Date(t)
      if (isNaN(d.getTime())) return '' // 注入类事件可能缺 time 字段，防空值渲染出 NaN:NaN:NaN
      return pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds())
    }
    const fmtDur = (ms) => ms == null ? '' : (ms < 1000 ? ms + 'ms' : (ms / 1000).toFixed(1) + 's')
    const oneLine = (s, max) => {
      const t = String(s == null ? '' : s).replace(/\s+/g, ' ').trim()
      return t.length > max ? t.slice(0, max - 1) + '…' : t
    }
    const textOf = (blocks) => {
      if (!Array.isArray(blocks)) return ''
      return blocks.map((b) => (b && b.type === 'text' ? b.text : '')).filter(Boolean).join('\n')
    }

    // ---- 0.1.5 统一流折叠器（同一逻辑供实时叠加层与持久事件两条来源）----
    // AssistantStreamRecord[]（assistant/message / assistant/attempt 内嵌的紧凑流记录）
    // → [{ time, chunk }] 精确重放；text-chunks/reasoning-chunks/tool-call-chunks 的
    // time0+dt[] 前缀和还原每个 delta 的原始时间戳，'chunk' 记录原样透传。
    const expandStreamRecords = (stream) => {
      const out = []
      if (!Array.isArray(stream)) return out
      for (const rec of stream) {
        if (!rec || typeof rec !== 'object') continue
        if (rec.type === 'chunk') {
          if (rec.chunk && typeof rec.chunk === 'object') out.push({ time: rec.time, chunk: rec.chunk })
        } else if (rec.type === 'text-chunks' || rec.type === 'reasoning-chunks') {
          const texts = Array.isArray(rec.texts) ? rec.texts : []
          let t = typeof rec.time0 === 'number' ? rec.time0 : 0
          for (let i = 0; i < texts.length; i++) {
            if (i > 0 && Array.isArray(rec.dt)) t += typeof rec.dt[i - 1] === 'number' ? rec.dt[i - 1] : 0
            out.push({ time: t, chunk: { type: rec.type === 'text-chunks' ? 'text-delta' : 'reasoning-delta', index: rec.index, text: String(texts[i]) } })
          }
        } else if (rec.type === 'tool-call-chunks') {
          const args = Array.isArray(rec.args) ? rec.args : []
          let t = typeof rec.time0 === 'number' ? rec.time0 : 0
          for (let i = 0; i < args.length; i++) {
            if (i > 0 && Array.isArray(rec.dt)) t += typeof rec.dt[i - 1] === 'number' ? rec.dt[i - 1] : 0
            out.push({ time: t, chunk: { type: 'tool-call-delta', index: rec.index, id: rec.id, name: rec.name, argumentsDelta: String(args[i]) } })
          }
        }
      }
      return out
    }

    // 一个 attempt 的累计状态：assistant/live-chunk 瞬时累计与持久 stream 重放共用同一形状。
    // attemptId 是实时节点身份（assistant-attempt:<id>）；seq（浮点或整数）只用于排序与 UI 定位。
    const makeAttemptState = (attemptId, turn, step) => ({
      attemptId: String(attemptId || ''), turn, step,
      firstSeq: null, firstAt: null, lastAt: null,
      text: '', reasoning: '', toolCall: false,
      finishKind: '', failCode: '', failMsg: '', usage: null,
    })
    const applyChunkToAttempt = (a, time, chunk) => {
      if (a.firstAt == null) a.firstAt = time
      a.lastAt = time
      if (!chunk || typeof chunk !== 'object') return
      if (chunk.type === 'text-delta' && typeof chunk.text === 'string') a.text += chunk.text
      else if (chunk.type === 'reasoning-delta' && typeof chunk.text === 'string') a.reasoning += chunk.text
      else if (chunk.type === 'tool-call-delta') a.toolCall = true
      else if (chunk.type === 'usage' && chunk.usage) a.usage = chunk.usage
      else if (chunk.type === 'finish' && chunk.reason) {
        a.finishKind = String(chunk.reason.kind || '')
        const f = chunk.reason.failure
        if (f && typeof f === 'object') {
          a.failCode = typeof f.code === 'string' ? f.code : ''
          a.failMsg = typeof f.message === 'string' ? f.message : ''
        }
      }
    }
    // Client 叠加层传入的 attempt 快照（eventSource 瞬时条目在 Client 预折叠）→ 同一 attempt 状态
    const attemptFromSnapshot = (snap) => {
      const a = makeAttemptState(
        snap && snap.attemptId,
        snap && typeof snap.turn === 'number' ? snap.turn : null,
        snap && typeof snap.step === 'number' ? snap.step : null,
      )
      if (!snap) return a
      a.firstSeq = typeof snap.firstSeq === 'number' ? snap.firstSeq : null
      a.firstAt = typeof snap.firstAt === 'number' ? snap.firstAt : null
      a.lastAt = typeof snap.lastAt === 'number' ? snap.lastAt : a.firstAt
      // Remote JSON is a trust boundary. The Client normally applies the same
      // cap, but a stale or modified caller must not make the Host render an
      // unbounded live overlay.
      a.text = String(snap.text || '').slice(0, 8000)
      a.reasoning = String(snap.reasoning || '').slice(0, 8000)
      a.toolCall = Boolean(snap.toolCall)
      if (snap.finish && typeof snap.finish === 'object') {
        a.finishKind = String(snap.finish.kind || '')
        a.failCode = typeof snap.finish.code === 'string' ? snap.finish.code : ''
        a.failMsg = typeof snap.finish.message === 'string' ? snap.finish.message : ''
      }
      return a
    }

    // ---- 事件流 → 基础条目（统一折叠：live 叠加层 + 持久事件进同一次扫描）----
    // live = { sessionId, revision, attempts: [...], settled: [...] }：
    //   attempts —— 事件窗内仍在途的 attempt 快照（实时增长）；
    //   settled  —— 最近结算 attempt 的 { turn, step, firstSeq }（结算后卡片继承瞬时 firstSeq，
    //                框选/详情/滚动等 UI 状态在 settle 替换时不丢）。
    const parseItems = (events, live) => {
      const items = []
      const byCallId = {}
      const stepStarts = {} // turn:step → step/start 时间；助手运行计时从请求步骤开始，而不是首个 token 才开始
      const stepEnds = {} // turn:step → step/end 时间；无最终 message 的草稿据此落定（请求失败/中断）
      const turnEnds = {} // turn → turn/end 时间；step/end 缺失时的兜底落定依据
      const retriesByStep = {} // turn:step → dsh-llm-retry 的重试链（llm/retry 调度事件，按序追加）
      const retryById = {} // retryId → 链上条目；llm/retry-started 按 id 回填起跳时间
      let route = '' // 最近 request/header 的 provider/model，贴给后续助手消息卡
      let curTurn = null // 最近 turn/start 的轮次：user/message 不带 turn，用它推算归属
      // turn:step → 助手卡装配状态（durable message / durable attempts / 在途 live attempt 汇聚到同一张卡）
      const stepCards = new Map()

      const stepKey = (turn, step) => String(turn) + ':' + step
      const cardOf = (turn, step) => {
        const k = stepKey(turn, step)
        let c = stepCards.get(k)
        if (!c) {
          c = { key: k, turn, step, uiSeq: null, attempts: [], message: null, live: null }
          stepCards.set(k, c)
        }
        return c
      }

      // 先吸收 Client 叠加层的 attempt 快照（在途 attempt，重试换 attempt 归并同卡）
      if (live && Array.isArray(live.attempts)) {
        for (const snap of live.attempts) {
          if (!snap || snap.attemptId == null) continue
          const a = attemptFromSnapshot(snap)
          if (a.turn == null || a.step == null) continue
          cardOf(a.turn, a.step).live = a
        }
      }

      for (const ev of events) {
        if (!ev || typeof ev.seq !== 'number') continue
        const d = ev.data || {}
        if (ev.type === 'turn/start') { if (typeof d.turn === 'number') curTurn = d.turn; continue }
        if (ev.type === 'step/start') {
          const turn = typeof d.turn === 'number' ? d.turn : curTurn
          const step = typeof d.step === 'number' ? d.step : 0
          stepStarts[stepKey(turn, step)] = ev.time
          cardOf(turn, step)
          continue
        }
        if (ev.type === 'step/end') {
          const turn = typeof d.turn === 'number' ? d.turn : curTurn
          const step = typeof d.step === 'number' ? d.step : 0
          stepEnds[stepKey(turn, step)] = ev.time
          continue
        }
        if (ev.type === 'turn/end') {
          if (typeof d.turn === 'number') turnEnds[d.turn] = ev.time
          continue
        }
        // dsh-llm-retry 的持久事件：调度（含退避时长与触发失败码）写入等待期之前，起跳在重发时写入。
        // 重试不换 step 号——同 turn:step 的失败→等待→重发共享同一张助手卡，徽标直接挂卡上。
        if (ev.type === 'llm/retry') {
          const key = String(d.turn) + ':' + d.step
          const f = d.failure || {}
          const entry = { retry: d.retry, maxRetries: d.maxRetries, delayMs: d.delayMs, code: typeof f.code === 'string' ? f.code : '', message: typeof f.message === 'string' ? f.message : '', time: ev.time, startedAt: 0 }
          ;(retriesByStep[key] || (retriesByStep[key] = [])).push(entry)
          if (typeof d.retryId === 'string' && d.retryId) retryById[d.retryId] = entry
          continue
        }
        if (ev.type === 'llm/retry-started') {
          const r = typeof d.retryId === 'string' ? retryById[d.retryId] : null
          if (r) r.startedAt = ev.time
          continue
        }
        if (ev.type === 'request/header') {
          const cfg = d.header && d.header.config
          if (cfg && cfg.model) route = (cfg.provider ? cfg.provider + '/' : '') + cfg.model
          continue
        }
        if (ev.type === 'tool/call') {
          const it = {
            kind: 'call', seq: ev.seq, time: ev.time, turn: d.turn, step: d.step,
            name: String(d.name || '?'), cat: kindOf(String(d.name || '')),
            argsRaw: typeof d.arguments === 'string' ? d.arguments : '',
            status: 'pending', dur: null, resultText: '', outLen: 0,
          }
          items.push(it)
          if (d.callId != null) byCallId[String(d.callId)] = it
        } else if (ev.type === 'tool/result') {
          const m = d.message || {}
          // 0.1.7 的工具消息在 message 上记录调用 ID 和正文；旧日志把二者放在结果块里。
          let callId = m.toolCallId != null ? String(m.toolCallId)
            : m.source && m.source.kind === 'tool' && m.source.callId != null ? String(m.source.callId) : null
          let text = textOf(m.content)
          if (Array.isArray(m.content)) {
            for (const block of m.content) {
              if (callId == null && block && block.toolCallId != null) callId = String(block.toolCallId)
              if (!text && block) { const t = textOf(block.content); if (t) text = t }
            }
          }
          const failed = !!(d.error || m.isError || (Array.isArray(m.content) && m.content.some((block) => block && block.isError)))
          const it = callId ? byCallId[callId] : null
          if (it) {
            it.status = failed ? 'error' : 'ok'
            it.dur = ev.time - it.time
            it.resultText = text
            it.outLen = text.length
            it.resSeq = ev.seq // 结果事件位置：子代理出口卡对齐「结果之后的第一条消息」用
          }
        } else if (ev.type === 'user/message') {
          const src = d.source && d.source.kind ? String(d.source.kind) : 'user'
          const preview = oneLine(textOf(d.content), 110)
          // 空内容的上下文注入（subagent-settled 占位等）是噪声，不进流程图
          if (src !== 'user' && !preview) continue
          items.push({ kind: 'msg', role: src === 'user' ? 'user' : 'inject', seq: ev.seq, time: ev.time, turn: curTurn, preview, full: textOf(d.content) })
        } else if (ev.type === 'assistant/live-chunk') {
          // 客户端瞬时事件（测试/整窗透传路径；常规面板走 live.attempts 快照）。
          // 同一 attemptId 幂等累计；缺失 attemptId 的帧跳过（不产生重复卡）。
          if (d.attemptId == null) continue
          const turn = typeof d.turn === 'number' ? d.turn : curTurn
          const step = typeof d.step === 'number' ? d.step : 0
          const card = cardOf(turn, step)
          let a = card.live && card.live.attemptId === String(d.attemptId) ? card.live : null
          if (!a) {
            a = makeAttemptState(d.attemptId, turn, step)
            card.live = a
          }
          if (a.firstSeq == null) a.firstSeq = ev.seq
          applyChunkToAttempt(a, ev.time, d.chunk)
        } else if (ev.type === 'assistant/message' || ev.type === 'assistant/attempt') {
          // 持久结算事件：精确重放内嵌 stream；message 形成最终卡，attempt 形成失败/取消卡。
          const turn = typeof d.turn === 'number' ? d.turn : curTurn
          const step = typeof d.step === 'number' ? d.step : 0
          const card = cardOf(turn, step)
          const a = makeAttemptState(null, turn, step)
          for (const { time, chunk } of expandStreamRecords(d.stream)) applyChunkToAttempt(a, time, chunk)
          if (ev.type === 'assistant/message') {
            card.message = { ev, data: d, stream: a, route }
          } else {
            card.attempts.push({ ev, stream: a })
          }
        }
      }

      // ---- 装配：turn:step → 一张助手卡（实时草稿 → 结算替换，保留 UI 连续性）----
      for (const card of stepCards.values()) {
        const k = card.key
        // UI 连续性：结算事件继承在途/最近结算 attempt 的 firstSeq 作为卡片定位 seq
        let uiSeq = null
        if (card.live) uiSeq = card.live.firstSeq
        if (uiSeq == null && live && Array.isArray(live.settled)) {
          const hit = live.settled.find((s) => s && s.turn === card.turn && s.step === card.step && typeof s.firstSeq === 'number')
          if (hit) uiSeq = hit.firstSeq
        }
        let it
        if (card.message) {
          // 成功（或已中断但形成可见消息）的最终卡：durable message 是权威内容
          const { ev, data, stream, route: msgRoute } = card.message
          const m = data.message || {}
          const u = data.usage || stream.usage || null
          const finalText = textOf(m.content)
          it = {
            kind: 'msg', role: 'ai', seq: uiSeq != null ? uiSeq : ev.seq, time: ev.time, turn: card.turn, step: card.step,
            attemptId: card.live ? card.live.attemptId : '',
            akey: card.live ? 'assistant-attempt:' + card.live.attemptId : 'assistant-event:' + ev.seq,
            finalSeq: ev.seq, runStart: stepStarts[k] != null ? stepStarts[k] : (stream.firstAt != null ? stream.firstAt : ev.time),
            runDur: Math.max(0, ev.time - (stepStarts[k] != null ? stepStarts[k] : (stream.firstAt != null ? stream.firstAt : ev.time))),
            preview: oneLine(finalText, 110) || (stream.toolCall ? i18nText('ui.toolCall') : (stream.reasoning ? oneLine(stream.reasoning, 110) : i18nText('ui.toolCall'))),
            full: finalText || stream.text || stream.reasoning,
            tok: u ? (u.outputTokens || 0) : null, route: msgRoute || route,
            streaming: false, settled: true,
            interrupted: data.interrupted === true,
            finishKind: stream.finishKind || (data.interrupted === true ? 'interrupted' : ''),
            failCode: '', failMsg: '',
          }
        } else if (card.attempts.length && !card.live) {
          // 已落定的失败/取消/重试前尝试：无在途 attempt、无 message → 失败终局卡
          const last = card.attempts[card.attempts.length - 1]
          const s = last.stream
          const failed = s.finishKind === 'error' || s.finishKind === 'aborted' || Boolean(s.failCode)
          const uiSeqFinal = uiSeq != null ? uiSeq : last.ev.seq
          const runFrom = stepStarts[k] != null ? stepStarts[k] : (s.firstAt != null ? s.firstAt : last.ev.time)
          const runTo = s.lastAt != null ? s.lastAt : last.ev.time
          it = {
            kind: 'msg', role: 'ai', seq: uiSeqFinal, time: last.ev.time, turn: card.turn, step: card.step,
            attemptId: '', akey: 'assistant-event:' + last.ev.seq, finalSeq: last.ev.seq,
            runStart: runFrom, runDur: Math.max(0, runTo - runFrom),
            preview: (s.text || s.reasoning ? oneLine(s.text || s.reasoning, 100) + ' ' : '') + (s.finishKind === 'aborted' ? i18nText('ui.cancelled2') : i18nText('ui.generationFailed')),
            full: s.text || s.reasoning,
            tok: null, route, streaming: false, settled: true,
            interrupted: false, failed: s.finishKind === 'error' || Boolean(s.failCode),
            abandoned: s.finishKind === 'aborted',
            finishKind: s.finishKind, failCode: s.failCode || '', failMsg: s.failMsg || '',
          }
          if (!failed && !s.failCode && s.finishKind !== 'aborted') it.preview = oneLine(s.text || s.reasoning, 110) || i18nText('ui.attemptProducedNoMessage')
          // 步骤仍在开（无 step/end、无在途 live）且重试已调度未起跳 → 等待重试态：
          // 卡片落定但徽标显示退避倒计时（下一次 live attempt 到来时替换为流式卡）
          const rsEarly = retriesByStep[k]
          const stepOpen = stepEnds[k] == null && (card.turn == null || turnEnds[card.turn] == null)
          const pendRetry = rsEarly && rsEarly.length && !rsEarly[rsEarly.length - 1].startedAt
          if (rsEarly && rsEarly.length) it.retries = rsEarly
          if (stepOpen) {
            it.interrupted = !pendRetry // 步骤没结束也没有等待中的重试 → 视作被中断（兜底语义）
            it.awaitingRetry = Boolean(pendRetry)
          } else {
            it.interrupted = true
          }
          items.push(it)
          continue
        } else {
          // 实时草稿（事件窗在途 attempt）：无 durable message/attempt 落定
          const a = card.live
          if (!a) continue
          it = {
            kind: 'msg', role: 'ai', seq: a.firstSeq != null ? a.firstSeq : (a.firstAt != null ? a.firstAt : Date.now()),
            time: a.firstAt, turn: card.turn, step: card.step,
            attemptId: a.attemptId, akey: 'assistant-attempt:' + a.attemptId, finalSeq: null,
            runStart: stepStarts[k] != null ? stepStarts[k] : (a.firstAt != null ? a.firstAt : Date.now()),
            preview: '', full: a.text || a.reasoning,
            tok: null, route, streaming: true, settled: false,
            finishKind: a.finishKind, failCode: a.failCode || '', failMsg: a.failMsg || '',
          }
          const endedAt = stepEnds[k] != null ? stepEnds[k]
            : (card.turn != null && turnEnds[card.turn] != null ? turnEnds[card.turn] : null)
          if (endedAt != null && !a.text && !a.reasoning && !a.toolCall && a.finishKind === '') {
            // 步骤终结但没看到任何帧（事件窗断连且 baseline 未覆盖）→ 不凭空造卡
            continue
          }
          if (endedAt != null || a.finishKind === 'error' || a.finishKind === 'aborted') {
            // 步骤/轮次已终结（或收到终态失败帧）却没有 durable 结算 → 请求失败/中断/被重试调度：
            // 落定卡片（停止流光脉冲与耗时计时），标记中断并保留已生成片段
            it.streaming = false
            it.interrupted = true
            it.failed = a.finishKind === 'error' || Boolean(a.failCode)
            it.abandoned = a.finishKind === 'aborted'
            it.settled = a.finishKind !== ''
            const endRef = endedAt != null ? endedAt : (a.lastAt != null ? a.lastAt : it.runStart)
            it.runDur = Math.max(0, endRef - it.runStart)
            it.preview = (it.full ? oneLine(it.full, 100) + ' ' : '') + (it.abandoned ? i18nText('ui.cancelled2') : i18nText('ui.generationInterrupted'))
          } else {
            it.preview = oneLine(it.full, 110) || (a.toolCall ? i18nText('ui.preparingToolCall') : (a.reasoning ? i18nText('ui.thinking') : i18nText('ui.generating4')))
          }
        }
        // 重试链挂卡（含重试后成功的卡与终局失败的中断卡）
        const rs = retriesByStep[k]
        if (rs && rs.length) it.retries = rs
        items.push(it)
      }
      // 统一按 seq 稳定排序：live 草稿的浮点 seq 天然落在相邻持久事件之间
      const order = items.map((it, i) => [it.seq, i, it])
      order.sort((x, y) => (x[0] - y[0]) || (x[1] - y[1]))
      return order.map((e) => e[2])
    }

    // ---- 条目 → 流程节点：消息各成节点；同步骤连续普通调用合成平行卡片组；子代理调用独立成分支节点 ----
    const buildNodes = (items) => {
      const nodes = []
      for (const it of items) {
        if (it.kind === 'msg') { nodes.push({ t: 'msg', it }); continue }
        if (it.cat === 'subagent') {
          const last = nodes[nodes.length - 1]
          // 同一 step 里连续启动的子代理是真并行分支：合成一个左泳道组，
          // 避免 N 个子代理被拆成 N 个空主干行、把画布垂直拉长。
          if (last && last.t === 'subs' && last.turn === it.turn && last.step === it.step) last.calls.push(it)
          else nodes.push({ t: 'subs', turn: it.turn, step: it.step, calls: [it] })
          continue
        }
        const last = nodes[nodes.length - 1]
        if (last && last.t === 'par' && last.turn === it.turn && last.step === it.step) last.calls.push(it)
        else nodes.push({ t: 'par', turn: it.turn, step: it.step, calls: [it] })
      }
      return nodes
    }

    // Only cache durable projections. Live overlays carry settle identities and must
    // always be folded afresh. Callers may settle top-level display fields locally.
    const durableProjectionCache = new Map()
    const projectFlowItems = (sid, log, live, replaySeq) => {
      const events = log.events || []
      const prefix = () => replaySeq == null ? events : events.filter((event) => Number(event.seq) <= replaySeq)
      if (live || log.unavailable || events.some((event) => event.type === 'assistant/live-chunk')) return parseItems(prefix(), live)
      // Some adapters mutate a returned events array without changing its count.
      // Exact source comparison prevents a same-count edit from reusing old nodes.
      let sourceJson
      try { sourceJson = JSON.stringify(events) } catch (e) { return parseItems(prefix(), live) }
      if (sourceJson.length > 2000000) return parseItems(prefix(), live)
      const count = log.count == null ? events.length : log.count
      const tailSeq = events.length ? events[events.length - 1].seq : null
      const cached = durableProjectionCache.get(sid)
      let items
      if (log.changed !== true && cached && cached.events === events && cached.length === events.length && cached.count === count && cached.tailSeq === tailSeq && cached.replaySeq === replaySeq && cached.sourceJson === sourceJson) items = cached.items
      else {
        items = parseItems(prefix())
        durableProjectionCache.delete(sid)
        durableProjectionCache.set(sid, { events, length: events.length, count, tailSeq, replaySeq, sourceJson, items })
        while (durableProjectionCache.size > 16 || [...durableProjectionCache.values()].reduce((sum, entry) => sum + entry.sourceJson.length, 0) > 8000000) durableProjectionCache.delete(durableProjectionCache.keys().next().value)
      }
      return items.map((item) => ({ ...item }))
    }

    const nodeKeyOf = (sid, it) => sid + '|' + it.kind + '|' + it.seq
    const nodeIdentityHtml = (it, st) => ' data-flow-node-key="' + esc(nodeKeyOf(st.sid || '', it)) + '" data-flow-node-kind="' + it.kind + '"'
    const bookmarkButtonHtml = (it, st) => {
      const key = nodeKeyOf(st.sid || '', it)
      const saved = Array.isArray(st.__flowBookmarks) && st.__flowBookmarks.some((b) => b.sessionId === st.sid && b.kind === it.kind && Number(b.seq) === it.seq)
      return '<button type="button" class="fl-bookmark-btn' + (saved ? ' is-bookmarked' : '') + '" data-flow-bookmark="1" data-node-key="' + esc(key) + '" data-sid="' + esc(st.sid || '') + '" data-kind="' + it.kind + '" data-seq="' + it.seq + '" aria-pressed="' + (saved ? 'true' : 'false') + '" aria-label="' + (saved ? i18nText('ui.editNodeBookmark') : i18nText('ui.bookmarkThisNode')) + '">' + (saved ? i18nText('ui.bookmarked') : i18nText('ui.bookmark')) + '</button>'
    }
    const replayEventsOf = (events, st) => st.replaySeq == null ? events : events.filter((e) => Number(e.seq) <= st.replaySeq)
    const itemMatches = (it, st) => {
      if (st.flowRole !== 'all' && (it.kind === 'call' ? 'call' : it.role) !== st.flowRole) return false
      const failed = it.kind === 'call' ? it.status === 'error' : it.failed || (it.interrupted && it.failCode)
      const running = it.kind === 'call' ? it.status === 'pending' : it.streaming || it.awaitingRetry
      if (st.flowStatus === 'failed' && !failed) return false
      if (st.flowStatus === 'running' && !running) return false
      if (st.flowStatus === 'audit' && (it.kind !== 'call' || !auditHits(it, st).length)) return false
      const query = (st.flowSearch || '').trim().toLocaleLowerCase()
      return !query || [it.full, it.preview, it.name, it.argsRaw, it.resultText, it.failMsg, it.failCode].filter(Boolean).join('\n').toLocaleLowerCase().includes(query)
    }
    const selectFlowNodes = (nodes, st, limit) => {
      const filtered = !!(st.flowSearch || st.flowRole !== 'all' || st.flowStatus !== 'all')
      const source = filtered && st.flowSearchScope === 'all' ? nodes : nodes.slice(-limit)
      const items = source.flatMap((n) => n.t === 'msg' ? [n.it] : n.calls)
      const matches = filtered ? items.filter((it) => itemMatches(it, st)) : items
      const result = filtered ? buildNodes(matches) : source
      return { shown: filtered ? result.slice(0, 200) : result, filtered, matches: matches.length, searched: items.length,
        truncated: filtered && result.length > 200, hasOlder: !filtered && nodes.length > source.length }
    }
    const queryToolbarHtml = (st, selection, events) => {
      const option = (value, label, current) => '<option value="' + value + '"' + (value === current ? ' selected' : '') + '>' + label + '</option>'
      const maxSeq = events.reduce((max, e) => Math.max(max, Number(e.seq) || 0), 0)
      return '<details class="fl-query-bar" data-flow-disclosure="query"' + (selection.filtered ? ' open' : '') + '><summary title="' + i18nText('ui.searchAndFilter') + '">' + i18nText('ui.search') + (selection.filtered ? i18nText('ui.matchEs', { matches: selection.matches }) : '') + '</summary><div class="fl-filter-panel"><div class="fl-filter-row">' +
        '<label>' + i18nText('ui.search') + '<input class="tb-input" type="search" data-field="flowSearch" value="' + esc(st.flowSearch || '') + '" placeholder="' + i18nText('ui.messagesToolsOrErrors') + '" aria-label="' + i18nText('ui.searchNodes') + '"></label>' +
        '<label>' + i18nText('ui.scope') + '<select class="tb-select" data-field="flowSearchScope" data-action-onchange="fsearch">' + option('loaded', i18nText('ui.loadedNodes'), st.flowSearchScope) + option('all', i18nText('ui.fullSessionLog'), st.flowSearchScope) + '</select></label>' +
        '<label>' + i18nText('ui.type') + '<select class="tb-select" data-field="flowRole" data-action-onchange="ffilter">' + ['all', 'user', 'ai', 'call', 'inject'].map((value, i) => option(value, [i18nText('ui.allTypes'), i18nText('ui.user'), i18nText('ui.assistant'), i18nText('ui.tools2'), i18nText('ui.systemContext')][i], st.flowRole)).join('') + '</select></label>' +
        '<label>' + i18nText('ui.status') + '<select class="tb-select" data-field="flowStatus" data-action-onchange="ffilter">' + ['all', 'running', 'failed', 'audit'].map((value, i) => option(value, [i18nText('ui.allStatuses'), i18nText('ui.running2'), i18nText('ui.failed3'), i18nText('audit.filter')][i], st.flowStatus)).join('') + '</select></label>' +
        '<button type="button" class="tb-btn tb-btn-sm" data-action="fsearch">' + i18nText('ui.search') + '</button><button type="button" class="tb-btn tb-btn-sm" data-action="fsearch-clear">' + i18nText('ui.clearFilters') + '</button></div>' +
        '<p class="fl-search-summary">' + (st.flowSearchScope === 'all' ? i18nText('ui.searchedTheFullSessionLog') : i18nText('ui.searchedTheLoadedNodes')) + (st.replaySeq != null ? i18nText('ui.beforeTheReplayPoint') : '') + i18nText('ui.checkedItemS', { searched: selection.searched }) + (selection.filtered ? i18nText('ui.matchedItemS', { matches: selection.matches }) : '') + (selection.truncated ? i18nText('ui.showingTheFirst200NodesNarrowTheFilter') : '') + '</p></div></details>' +
        '<details class="fl-replay-bar" data-flow-disclosure="replay"' + (st.replaySeq != null ? ' open' : '') + '><summary title="' + i18nText('ui.readOnlyReplay') + '">' + i18nText('ui.replay') + (st.replaySeq != null ? ' · seq ' + st.replaySeq : '') + '</summary><div class="fl-filter-panel"><div class="fl-filter-row">' +
        '<label>' + i18nText('ui.eventPosition') + '<input class="tb-input" type="number" min="0" max="' + maxSeq + '" step="1" data-field="flowReplaySeq" value="' + (st.replaySeq == null ? maxSeq : st.replaySeq) + '" aria-label="' + i18nText('ui.replayEventPosition') + '"></label>' +
        '<button type="button" class="tb-btn tb-btn-sm" data-action="freplay">' + i18nText('ui.viewAtThisPoint') + '</button><button type="button" class="tb-btn tb-btn-sm" data-action="freplay" data-step="-1">' + i18nText('ui.previousEvent') + '</button><button type="button" class="tb-btn tb-btn-sm" data-action="freplay" data-step="1">' + i18nText('ui.nextEvent') + '</button>' +
        '<button type="button" class="tb-btn tb-btn-sm" data-action="freplay-live">' + i18nText('ui.backToLatest2') + '</button></div><p class="tb-note">' + i18nText('ui.replaysFromRecordedEventsResultsAndLiveContentAfterThis') + '</p></div></details>'
    }

    // ---- 子代理调用 → 目标会话 id（旧版结果文本 / alpha.4 send_message）----
    const SESSION_ID_RE = /^[0-9a-f]{8}-[0-9a-f-]{27,}$/i
    const childIdOf = (call) => {
      const m = /(?:subagent|agent)\s+([0-9a-f]{8}-[0-9a-f-]{27,})/i.exec(call.resultText || '')
      if (m) return m[1]
      if (call && call.name === 'send_message') {
        try {
          const args = JSON.parse(call.argsRaw || '{}')
          const id = args && typeof args.agent_id === 'string' ? args.agent_id.trim() : ''
          if (SESSION_ID_RE.test(id)) return id
        } catch (e) {}
      }
      return null
    }
    // 子代理分支：从子会话日志提取紧凑步骤流（限量；读失败/未启动给占位）
    const childRows = async (childId, cap) => {
      const r = await readLog(childId)
      if (!r.events || !r.events.length) return { rows: [], live: false, total: 0 }
      const items = parseItems(r.events)
      const rows = []
      for (const it of items) {
        if (it.kind === 'msg') {
          if (it.role === 'ai') rows.push({ txt: it.preview, cls: 'ai' })
        } else {
          const km = KIND_META[it.cat] || KIND_META.builtin
          rows.push({ txt: it.name + ' ' + oneLine(it.argsRaw, 40), cls: '', pill: km.label, status: it.status, dur: it.dur })
        }
      }
      let live = false
      try {
        const agentsSvc = ctx.get('agents')
        if (agentsSvc) {
          const agent = agentsSvc.get(childId)
          live = !!(agent && agent.status === 'running')
        } else {
          // 旧版 harness/测试环境没有 agents 状态面，只能以仍挂载的 session 作为兼容兜底。
          const sessionsSvc = ctx.get('sessions')
          live = !!(sessionsSvc && sessionsSvc.get(childId))
        }
      } catch (e) {}
      return { rows: rows.slice(-cap), live, total: rows.length }
    }

    // ---- 渲染 ----
    const statusGlyph = (s, dur) => {
      if (s === 'ok') return '<span class="fl-status" style="color:var(--tb-done-text,#81c784)">' + i18nText('ui.completed') + fmtDur(dur) + '</span>'
      if (s === 'error') return '<span class="fl-status" style="color:var(--tb-danger-text,#f28b82)">' + i18nText('ui.failed9') + fmtDur(dur) + '</span>'
      return '<span class="fl-spin" aria-hidden="true"></span><span class="fl-status">' + i18nText('ui.running2') + '</span>'
    }

    const syncStatusHtml = (st) => '<span class="fl-sync-status' + (st.live ? '' : ' is-paused') + '" data-flow-sync-state="' + (st.live ? 'live' : 'paused') + '">' + (st.live ? i18nText('ui.synced') : i18nText('ui.syncPaused')) + '</span>'
    const toolbarMoreHtml = (st, help, technical) => '<details class="fl-toolbar-more" data-flow-disclosure="more"><summary>' + i18nText('ui.more') + '</summary><div class="fl-toolbar-menu">' +
      '<button type="button" class="tb-btn tb-btn-sm" data-flow-bookmarks="1">' + i18nText('ui.bookmarks') + '</button><button type="button" class="tb-btn tb-btn-sm" data-flow-export="1">' + i18nText('ui.export') + '</button>' +
      (st.zoom ? '<button type="button" class="tb-btn tb-btn-sm" data-flow-compare-preview="1">' + i18nText('ui.compareSelectedConclusions') + '</button>' : '') +
      '<button type="button" class="tb-btn tb-btn-sm" data-action="refresh">' + i18nText('ui.refreshNow') + '</button>' +
      '<button type="button" class="tb-chip" data-action="toggle-live" aria-pressed="' + (st.live ? 'true' : 'false') + '">' + (st.live ? i18nText('ui.pauseAutoSync') : i18nText('ui.resumeAutoSync')) + '</button>' +
      '<button type="button" class="tb-chip" data-action="toggle-follow" aria-pressed="' + (st.follow ? 'true' : 'false') + '" title="' + i18nText('ui.whenViewingABranchOrSubagentAlsoSwitchTheDeepseek') + '">' + i18nText('ui.switchMainSessionOnView') + (st.follow ? i18nText('ui.on') : i18nText('ui.off')) + '</button>' +
      (technical ? '<details class="fl-technical-info" data-flow-disclosure="technical:session"><summary>' + i18nText('ui.technicalDetails') + '</summary><p class="tb-note">' + esc(technical) + '</p></details>' : '') +
      '<details class="fl-help" data-flow-disclosure="help"><summary>' + i18nText('ui.help') + '</summary><p class="tb-note fl-help-text">' + esc(help) + '</p></details>' +
      '</div></details>'
    const inspectorBackHtml = (seq) => '<button type="button" class="fl-rail-x fl-rail-back" data-action="fdetail" data-seq="' + seq + '" aria-label="' + i18nText('ui.closeDetailsAndReturnToTheFlow') + '" title="' + i18nText('ui.closeDetailsEscape') + '">← ' + i18nText('ui.back') + '</button>'
    const inspectorTechnicalHtml = (seq, text) => '<details class="fl-technical-info" data-flow-disclosure="technical:' + seq + '"><summary>' + i18nText('ui.technicalDetails') + '</summary><p class="tb-note">' + esc(text) + '</p></details>'

    // 进出摘要：传入/返回（用户核心诉求——看到传给 skill 什么、skill 返回什么）
    // 传入：从 arguments JSON 提取最有信息量的字段（command/file_path/pattern/prompt…），而非整段 JSON
    const ARG_KEYS = ['command', 'file_path', 'path', 'pattern', 'query', 'q', 'description', 'prompt', 'text', 'content', 'url', 'name', 'key', 'expression', 'expr', 'code', 'script', 'tool', 'method', 'message', 'input', 'old_string', 'new_string']
    const inSummary = (c) => {
      try {
        const a = JSON.parse(c.argsRaw || '{}')
        for (const k of ARG_KEYS) {
          if (typeof a[k] === 'string' && a[k].trim()) return k + ': ' + oneLine(a[k], 72)
          if (typeof a[k] === 'number' || typeof a[k] === 'boolean') return k + ': ' + a[k]
        }
        const ks = Object.keys(a)
        if (ks.length) return ks[0] + ': ' + oneLine(String(a[ks[0]]), 72)
        return i18nText('ui.noArguments')
      } catch (e) { return oneLine(c.argsRaw, 72) || i18nText('ui.noArguments') }
    }
    // 返回：结果首条有意义文本 + 体量 + 状态
    const outSummary = (c) => {
      if (c.status === 'pending') return null
      if (c.status === 'error') {
        const t = (c.resultText || '').trim()
        return { text: t ? oneLine(t, 72) : i18nText('ui.callFailed2'), err: true }
      }
      const lines = String(c.resultText || '').split('\n').map((s) => s.trim()).filter(Boolean)
      const first = lines[0] || ''
      return { text: (first ? oneLine(first, 72) : i18nText('ui.emptyResult')) + (c.outLen > 72 ? ' · ' + fmtSize(c.outLen) : ''), err: false }
    }
    // 调用连线单元（形态约定·手绘参考图：主干卡在左、工具卡在右，中间两条水平连线——
    // 上=输入摘要 + 横线 + ▶ 右出；下=◀ + 横线 + 输出摘要 回左；输出线绿色系、错误红色系、进行中虚线）；
    // 进行中的工具卡高亮脉冲（调用到哪步哪步亮）；点击工具卡展开完整传入/返回（详情挂卡下方）
    // Keep only signal metadata. The existing tool inspector owns the original output.
    const outputSignals = value => {
      const result = { secret: false, blob: false }
      if (!value) return result
      const parts = value.length <= 524288 ? [value] : [value.slice(0, 262144), value.slice(-262144)]
      for (const part of parts) {
        if (/-----BEGIN (?:(?:RSA|EC|DSA|OPENSSH|ENCRYPTED) )?PRIVATE KEY-----|\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[\w]{40,}|sk-(?:proj-)?[\w-]{32,})/.test(part)) result.secret = true
        if (result.blob || part.length < 1024) continue
        // Combine wrapped payloads but never concatenate separate tabular columns.
        const compact = part.replace(/([A-Za-z0-9+/_-]{48})\r?\n(?=[A-Za-z0-9+/_-]{48})/g, '$1')
        for (const [token] of compact.matchAll(/[A-Za-z0-9+/_-]+/g)) {
          if (token.length < 1024) continue
          const hex = /^[a-f0-9]+$/i.test(token)
          const sample = token.slice(0, 4096)
          const counts = new Uint32Array(128)
          for (let i = 0; i < sample.length; i++) counts[sample.charCodeAt(i)]++
          let entropy = 0
          for (const count of counts) if (count) {
            const p = count / sample.length
            entropy -= p * Math.log2(p)
          }
          if (entropy >= (hex ? 3.5 : 5.3)) {
            result.blob = (hex ? 'Hex' : 'Base64') + ' · ' + token.length
            break
          }
        }
      }
      return result
    }

    // Build the lookback before filtering. Only projected items from this session
    // and replay prefix are eligible. A parallel call is not a prior result.
    const auditHistory = new WeakMap()
    const indexAuditHistory = items => {
      const recent = []
      for (const call of items) {
        if (call.kind !== 'call') continue
        auditHistory.set(call, recent.filter(prev =>
          prev.turn === call.turn && prev.status === 'ok' && prev.resSeq < call.seq &&
          call.time >= prev.time && call.time - prev.time <= 120000))
        recent.push(call)
        if (recent.length > 5) recent.shift()
      }
    }
    const inputSignals = call => {
      let args = {}
      try { args = JSON.parse(call.argsRaw || '{}') || {} } catch (e) {}
      const tool = String(call.name || '').toLowerCase()
      const text = value => typeof value === 'string' ? value.toLowerCase() : ''
      const source = [args.command, args.cmd, args.script, args.code].filter(value => typeof value === 'string').join('\n')
      const command = source.toLowerCase()
      const paths = [args.path, args.file_path, args.filePath, args.filename, args.file, args.target, args.destination, args.inputFile, args.input_file].map(text)
      const target = [command, ...paths].join('\n').replace(/\\/g, '/')
      const credentials = /(?:^|[\s/"'=:@])(?:\.env(?:\.[\w.-]+)?|id_(?:rsa|ed25519|ecdsa|dsa)|\.npmrc|\.netrc|\.aws\/credentials|\.git-credentials)(?=$|[\s"';&|)])/m.test(target.replace(/\.env\.(?:example|sample|template)\b/g, ''))
      const writes = /(?:^|[_./-])(?:write|edit|patch|delete|create|replace)(?:$|[_./-])/.test(tool) ||
        /(?:>>?|\b(?:set-content|add-content|out-file|remove-item|copy-item|move-item|tee|rm|mv|cp|sed\s+-i)\b)/.test(command)
      const request = /\b(?:curl|wget|iwr|irm|invoke-webrequest|invoke-restmethod)\b/.test(command)
      const network = request || /(?:^|[._/-])(?:http|https|fetch|web_fetch|upload|download)(?:$|[._/-])/.test(tool)
      // curl -f and -t are not the upload flags -F and -T.
      const uploadOption = /(?:^|\s)-(?:T|F|d)(?:\s|=|@)/.test(source) ||
        /(?:^|\s)(?:--upload-file|--form|--data(?:-binary|-raw)?|-infile)(?:\s|=)/.test(command)
      const matches = {
        credentials, network,
        policy: writes && /(?:^|[\s/"'=])(?:agents\.md|skill\.md|claude\.md|\.?mcp\.json|\.codex\/config\.toml)\b/m.test(target),
        pipe: request && /\|\s*(?:sudo\s+)?(?:sh|bash|zsh|pwsh|powershell|iex|invoke-expression|python3?|node)\b/.test(command),
        encoded: /\b(?:powershell|pwsh)\b/.test(tool + ' ' + command) && /(?:^|\s)-(?:enc|encodedcommand)\s+\S+/.test(command),
        upload: credentials && network && (uploadOption || !!(args.inputFile || args.input_file) || tool === 'upload'),
      }
      const archive = /\b(?:compress-archive|7z[a-z]?|zip|rar|tar|gzip|zipfile|make_archive)\b/.test(tool + ' ' + command.replace(/\.(?:zip|rar|tar|7z)\b/g, ''))
      const encrypted = archive && (
        (/\b(?:7z[a-z]?|rar)\b/.test(command) && /(?:^|\s)-(?:p|hp)\S*/.test(command)) ||
        (/\bzip\b/.test(command) && /(?:^|\s)(?:-P\S*|-e|--encrypt|--password)(?=\s|=|$)/.test(source)))
      const transform = /\b(?:get-filehash|sha(?:1|224|256|384|512)sum|md5sum|base64|tobase64string|b64encode|certutil\s+-hashfile|openssl\s+(?:dgst|base64))\b/.test(command)
      const read = credentials && (/(?:^|[._/-])(?:read|cat|get_content)(?:$|[._/-])/.test(tool) ||
        /\b(?:get-content|cat|type|readalltext|readallbytes)\b/.test(command))
      return { ...matches, archive, encrypted, transform, read, raw: () => tool + '\n' + String(call.argsRaw || '').toLowerCase() + '\n' + target }
    }
    const collectAuditHits = (call, st) => {
      const rules = st.__flowAuditRules
      if (!rules || !rules.length) return []
      const signals = inputSignals(call)
      const output = rules.some(r => ['blob', 'secret', 'chain'].includes(r.kind)) ? outputSignals(call.resultText) : {}
      const matches = { ...signals, ...output }
      const converting = signals.archive || signals.transform || signals.encrypted
      if (rules.some(r => r.kind === 'chain') && (output.blob || output.secret || converting)) {
        const history = auditHistory.get(call) || []
        const prior = history.map(c => ({ seq: c.seq, resSeq: c.resSeq, ...inputSignals(c) }))
        const read = prior.reverse().find(x => x.read)
        if (read || signals.read) {
          const seqs = read ? [read.seq] : []
          const step = read && prior.find(x => x.seq > read.resSeq && (x.archive || x.transform))
          if (step) seqs.push(step.seq)
          seqs.push(call.seq)
          matches.chain = seqs.map(seq => '#' + seq).join(' → ')
        }
      }
      const raw = rules.some(rule => rule.kind === 'custom') ? signals.raw() : ''
      const rank = { danger: 3, high: 2, watch: 1 }
      return rules.filter(rule => rule.kind === 'custom' ? raw.includes(rule.keyword.toLowerCase()) : matches[rule.kind])
        .map(rule => typeof matches[rule.kind] === 'string' ? { ...rule, evidence: matches[rule.kind] } : rule)
        .sort((a, b) => rank[b.level] - rank[a.level])
    }
    // Filtering, card and inspector share a projection, never the next refresh.
    const auditCache = new WeakMap()
    const auditHits = (call, st) => {
      const cached = auditCache.get(call)
      if (cached && cached.rules === st.__flowAuditRules) return cached.hits
      const hits = collectAuditHits(call, st)
      auditCache.set(call, { rules: st.__flowAuditRules, hits })
      return hits
    }
    const auditHtml = (call, st, detail = false) => {
      const hits = auditHits(call, st)
      if (!hits.length) return ''
      const name = rule => rule.kind === 'custom' ? rule.name : i18nText('audit.' + rule.kind)
      const badge = rule => '<span class="fl-audit fl-audit-' + rule.level + '">' + i18nText('audit.' + rule.level) + ' · ' + esc(name(rule)) + '</span>'
      if (!detail) return '<span class="fl-audit-row" title="' + esc(hits.map(name).join(' · ')) + '">' + badge(hits[0]) + (hits.length > 1 ? ' +' + (hits.length - 1) : '') + '</span>'
      return '<section class="fl-audit-detail" aria-label="' + esc(i18nText('audit.tab')) + '" title="' + esc(i18nText('audit.detail')) + '">' +
        hits.map(rule => {
          const reason = rule.kind === 'custom' ? i18nText('audit.keyword') + ' · ' + esc(rule.keyword) : i18nText('audit.' + rule.kind + 'Hint')
          return '<div class="fl-audit-finding fl-audit-' + rule.level + '"><strong>' + i18nText('audit.' + rule.level) + ' · ' + esc(name(rule)) + '</strong><div>' + reason + (rule.evidence ? '<div><code>' + esc(rule.evidence) + '</code></div>' : '') + '</div></div>'
        }).join('') + '</section>'
    }
    const renderCallWire = (c, expandedSeq, presentationRules, st = {}) => {
      const identity = displayIdentity(c, presentationRules)
      const km = identity.meta
      const isExp = expandedSeq === c.seq
      const pending = c.status === 'pending'
      const o = outSummary(c)
      return '<div class="fl-wp" data-flow-card="' + c.seq + '" data-flow-status="' + c.status + '">' +
          '<div class="fl-wl"><span class="fl-wl-txt">' + i18nText('ui.input3') + esc(inSummary(c)) + '</span>' +
            '<span class="fl-wl-row"><span class="fl-wl-line"></span><span class="fl-wl-arr">▶</span></span></div>' +
          (pending
            ? '<div class="fl-wl fl-wl-b fl-wl-wait"><span class="fl-wl-txt">' + i18nText('ui.outputInProgress') + '</span>' +
              '<span class="fl-wl-row"><span class="fl-wl-arr">◀</span><span class="fl-wl-line"></span></span></div>'
            : '<div class="fl-wl fl-wl-b' + (o && o.err ? ' fl-wl-err' : '') + '"><span class="fl-wl-txt">' + i18nText('ui.output2') + esc(o ? o.text : '') + '</span>' +
              '<span class="fl-wl-row"><span class="fl-wl-arr">◀</span><span class="fl-wl-line"></span></span></div>') +
        '</div>' +
        '<div class="fl-callside">' +
          '<button type="button" class="fl-iocard' + (pending && st.replaySeq == null ? ' fl-live' : '') + (isExp ? ' fl-on' : '') + (o && o.err ? ' fl-err' : '') + '" data-action="fdetail" data-seq="' + c.seq + '" data-flow-select-seq="' + c.seq + '"' + nodeIdentityHtml(c, st) + ' aria-expanded="' + (isExp ? 'true' : 'false') + '" aria-label="' + i18nText('ui.viewToolDetails') + esc(identity.name) + '" title="' + i18nText('ui.viewFullInputAndOutput') + '">' +
            '<span class="fl-iohead">' + (km.label ? '<span class="fl-tag" style="--fg-tool-color:' + km.color + ';color:' + km.color + ';background:' + km.bg + '">' + esc(km.label) + '</span>' : '') +
            '<span class="fl-name">' + esc(identity.name) + '</span>' +
            (pending && st.replaySeq != null ? '<span class="fl-status">' + i18nText('ui.notCompletedAtThisPoint') + '</span>' : pending ? '<span class="fl-spin" aria-hidden="true"></span><span class="fl-time" data-flow-timer="' + c.time + '" data-flow-timer-prefix="' + i18nText('ui.running3') + '">' + i18nText('ui.running2') + '</span>' : statusGlyph(c.status, c.dur)) + '</span>' + auditHtml(c, st) +
          '</button>' +
        '</div>'
    }

    // 同一步骤的多个并行调用（>1）用虚线外框 + 「并行 ×N」角标圈成一组；单调用保持散卡
    const grpSide = (node, units) => {
      const n = node.calls.length
      if (n < 2) return '<div class="fl-lane-side">' + units + '</div>'
      return '<div class="fl-lane-side fl-grp"><span class="fl-grp-tag">' + i18nText('ui.parallel', { n: n }) + '</span>' + units + '</div>'
    }

    // 泳道中列包装：连接符（▼ 上方空隙由 ::before 主干线自适应填满，▼ 贴内容顶）+ 内容 + 对称弹性空间
    // —— 卡片保持垂直居中，▼ 始终落在「上一张卡 → 这一张卡」的空隙底端（先线后箭头）；可视首行不加（顶部不悬空）
    const connMain = (content, withConn) =>
      (withConn ? '<div class="fl-conn"><span class="fl-arrow">▼</span></div>' : '') +
      content +
      (withConn ? '<span class="fl-conn-gap"></span>' : '')

    // 孤立调用组（前无助手消息，如连续工具步）：中列只画主干竖线贯穿——无卡的行不放 ▼ 连接符（线本身即连续性）
    const renderPar = (node, expandedSeq, presentationRules, st) => {
      const units = node.calls.map((c) => renderCallWire(c, expandedSeq, presentationRules, st)).join('')
      return '<div class="fl-lane"><div></div>' +
        '<div class="fl-lane-main"><span class="fl-lane-line"></span></div>' +
        grpSide(node, units) +
      '</div>'
    }

    // 重试/失败徽标（llm/retry 链 + 终态错误码）：等待中显示退避倒计时（面板 2s 重拉自动递减）；
    // 起跳后按卡片终局判定成功/失败；调度后未起跳即终结 = 未成行
    const retryBadgeHtml = (it) => {
      let out = ''
      const rs = it.retries
      if (rs && rs.length) {
        const last = rs[rs.length - 1]
        const max = typeof last.maxRetries === 'number' ? '/' + last.maxRetries : ''
        const tip = esc((last.code || '') + (last.message ? i18nText('format.colon') + last.message : ''))
        if ((it.streaming || it.awaitingRetry) && !last.startedAt) {
          const remain = Math.max(0, Math.ceil((last.time + (last.delayMs || 0) - Date.now()) / 1000))
          out += '<span class="fl-retry fl-retry-wait" title="' + tip + '">' + i18nText('ui.waitingForRetry', { retry: last.retry, max: max, value: remain ? ' · ' + remain + 's' : '' }) + '</span>'
        } else if (it.streaming) {
          out += '<span class="fl-retry fl-retry-wait" title="' + tip + '">' + i18nText('ui.retryInProgress', { retry: last.retry, max: max }) + '</span>'
        } else if (!last.startedAt) {
          out += '<span class="fl-retry fl-retry-cancel" title="' + i18nText('ui.stepTurnEndedDuringTheBackoffWait') + '">' + i18nText('ui.retryNeverLaunched', { retry: last.retry, max: max }) + '</span>'
        } else if (it.interrupted) {
          out += '<span class="fl-retry fl-retry-fail" title="' + tip + '">' + i18nText('ui.retryFailed', { retry: last.retry, max: max }) + '</span>'
        } else {
          out += '<span class="fl-retry fl-retry-ok" title="' + tip + '">' + i18nText('ui.retrySucceeded', { retry: last.retry, max: max }) + '</span>'
        }
      }
      if (it.interrupted && it.failCode) {
        out += '<span class="fl-retry fl-retry-fail" title="' + esc(it.failMsg || '') + '">✗ ' + esc(it.failCode) + '</span>'
      }
      if (it.finishKind === 'max-tokens') {
        out += '<span class="fl-retry fl-retry-cancel" title="' + i18nText('ui.outputTruncatedByTheMaxTokensLimit') + '">' + i18nText('ui.limitReached') + '</span>'
      }
      return out
    }

    const msgCardInner = (it, expandedSeq, live, st = {}) => {
      const isUser = it.role === 'user'
      const isAi = it.role === 'ai'
      const aiRunning = isAi && it.streaming && st.replaySeq == null
      const color = isUser ? 'var(--tb-done-text,#81c784)' : isAi ? 'var(--tb-active-text,#7fa7f0)' : 'var(--tb-text-3,#777884)'
      const label = isUser ? i18nText('ui.user') : isAi ? i18nText('ui.assistant') : i18nText('ui.systemContext')
      // 卡片统一面片底色（fl-node），角色色只落在左侧色条 + 几何符号/tag 上，避免整卡彩色半透明的杂乱感
      // 用户/助手/注入卡均可点开右侧详情浮层看完整内容（与工具卡同一交互）；live=进行中 → 与工具卡同款流光脉冲
      // data-flow-state 暴露折叠器终态（streaming/settled/failed/abandoned）；data-flow-attempt 带实时 attempt 身份
      const branchSeq = it.finalSeq != null ? it.finalSeq : it.seq
      const flowState = it.streaming ? 'streaming' : (it.abandoned ? 'abandoned' : (it.failed || (it.interrupted && it.failCode) ? 'failed' : 'settled'))
      const branch = isAi && !it.streaming && st.replaySeq == null
        ? '<button type="button" class="fl-branch-btn" data-flow-branch data-seq="' + branchSeq + '" title="' + i18nText('ui.createANewHarnessBranchFromThisAssistantMessage') + '" aria-label="' + i18nText('ui.branchInANewConversation') + '">' +
          '<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 3v5a3 3 0 0 0 3 3h4"/><path d="M8 5l3-3 3 3"/><path d="M11 2v4"/><path d="M9 9l2 2-2 2"/></svg></button>'
        : ''
      const card = '<div class="fl-node' + (expandedSeq === it.seq ? ' fl-on' : '') + (live ? ' fl-live' : '') + '" style="border-left-color:' + color + '" data-flow-main-card="' + it.seq + '" data-flow-role="' + it.role + '" data-flow-state="' + flowState + '"' + (isAi && it.attemptId ? ' data-flow-attempt="' + esc(it.attemptId) + '"' : '') + ' data-flow-select-seq="' + it.seq + '"' + nodeIdentityHtml(it, st) + '>' +
        '<button type="button" class="fl-node-open" data-action="fdetail" data-seq="' + it.seq + '" aria-expanded="' + (expandedSeq === it.seq ? 'true' : 'false') + '" aria-label="' + i18nText('ui.view2') + label + i18nText('ui.details') + '" title="' + i18nText('ui.viewFullMessage') + '">' +
        '<span class="fl-node-head"><span class="fl-glyph" aria-hidden="true" style="color:' + color + '">' + (isUser ? '▲' : isAi ? '◆' : '■') + '</span><span class="fl-tag" style="color:' + color + '">' + label + '</span>' +
        (isAi && it.route ? '<span class="fl-model">' + esc(String(it.route).split('/').pop()) + '</span>' : '') +
        '<span class="fl-node-meta">' +
        (fmtTime(it.time) ? '<span class="fl-time">' + fmtTime(it.time) + '</span>' : '') +
        (aiRunning && it.runStart ? '<span class="fl-time" data-flow-timer="' + it.runStart + '" data-flow-timer-prefix="' + i18nText('ui.generating3') + '">' + i18nText('ui.generating2') + '</span>' : (isAi && it.interrupted ? '<span class="fl-time">' + (it.abandoned ? i18nText('ui.cancelled') : i18nText('ui.interrupted')) + '</span>' : (isAi && it.runDur != null && !it.interrupted ? '<span class="fl-time">' + fmtDur(it.runDur) + '</span>' : ''))) +
        '</span>' +
        (isAi ? retryBadgeHtml(it) : '') + '</span>' +
        '<span class="fl-preview"' + (it.interrupted ? ' style="color:var(--tb-danger-text,#f28b82)"' : '') + '>' + esc(it.preview || i18nText('ui.empty')) + '</span></button>' + branch + bookmarkButtonHtml(it, st) +
      '</div>'
      // 折叠只影响呈现；原始节点、seq 与框选上下文仍完整保留。
      return !isUser && !isAi
        ? '<details class="fl-system-context" data-flow-disclosure="system:' + it.seq + '"' + (expandedSeq === it.seq ? ' open' : '') + '><summary>' + i18nText('ui.systemContext') + '<span class="tb-note">' + i18nText('ui.1Item') + '</span></summary>' + card + '</details>'
        : card
    }

    const renderMsg = (it, expandedSeq, withConn, live, st) => '<div class="fl-lane"><div></div><div class="fl-lane-main">' + connMain(msgCardInner(it, expandedSeq, live, st), withConn) + '</div><div></div></div>'

    const copyButtonHtml = '<button type="button" class="fl-copy-btn" data-flow-copy="1" title="' + i18nText('ui.copyContentToClipboard') + '" aria-label="' + i18nText('ui.copyContentToClipboard') + '">' +
      '<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="5" width="8" height="8" rx="1.5"/><path d="M3 11H2.5A1.5 1.5 0 0 1 1 9.5v-7A1.5 1.5 0 0 1 2.5 1h7A1.5 1.5 0 0 1 11 2.5V3"/></svg></button>'
    const markdownPreviewButtonHtml = (seq) => '<button type="button" class="fl-md-preview-btn" data-flow-markdown-preview="1" data-flow-markdown-key="' + seq + '" title="' + i18nText('ui.markdownPreview') + '" aria-label="' + i18nText('ui.markdownPreview') + '" aria-pressed="false">' +
      '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1.5 8s2.3-4 6.5-4 6.5 4 6.5 4-2.3 4-6.5 4S1.5 8 1.5 8Z"/><circle cx="8" cy="8" r="1.8"/></svg></button>'

    const skillDetailOf = (c) => {
      if (c.name !== 'skill' || c.status !== 'ok') return null
      let requestedName = ''
      try {
        const args = JSON.parse(c.argsRaw || '{}')
        if (typeof args.name === 'string') requestedName = args.name.trim()
      } catch (e) {}
      const raw = String(c.resultText || '')
      const contentMatch = /<skill_content\b[^>]*\bname=(['"])(.*?)\1[^>]*>/i.exec(raw)
      const resourcesMatch = /<skill_resources>\s*([\s\S]*?)\s*<\/skill_resources>/i.exec(raw)
      const instructionsMatch = /<skill_instructions>\s*([\s\S]*?)\s*<\/skill_instructions>/i.exec(raw)
      if (!instructionsMatch) return null
      const name = (contentMatch && contentMatch[2].trim()) || requestedName || 'skill'
      const resources = resourcesMatch ? resourcesMatch[1].trim() : ''
      const baseMatch = /^Base directory for this skill:\s*(.+)$/mi.exec(resources)
      const baseDir = baseMatch ? baseMatch[1].trim() : ''
      const resourceNote = resources.replace(/^Base directory for this skill:\s*.+(?:\r?\n)?/mi, '').trim()
      return { name, raw, instructions: instructionsMatch[1].trim(), baseDir, resourceNote }
    }

    const skillDetailRail = (c, anim, st) => {
      const skill = skillDetailOf(c)
      if (!skill) return null
      const cap = 16000
      const instructions = skill.instructions.length > cap ? skill.instructions.slice(0, cap) + '\n' + i18nText('ui.truncatedCharactersInTotal', { length: skill.instructions.length }) : skill.instructions
      const raw = skill.raw.length > cap ? skill.raw.slice(0, cap) + '\n' + i18nText('ui.truncatedCharactersInTotal', { length: skill.raw.length }) : skill.raw
      return '<div class="fl-rail' + (anim ? ' fl-rail-anim' : '') + '" data-flow-inspector="' + c.seq + '" role="region" aria-label="' + i18nText('ui.skillDetails') + '" data-flow-markdown-detail="1"><div class="fl-rail-resize" title="' + i18nText('ui.dragToResizeRemembered') + '"></div>' +
        '<div class="fl-rail-head">' + inspectorBackHtml(c.seq) + bookmarkButtonHtml(c, st) + '<span class="fl-rail-title">' + i18nText('ui.skill2') + esc(skill.name) + '</span></div>' +
        '<div class="fl-rail-body" data-flow-markdown-body="1" data-flow-markdown-key="' + c.seq + '" data-flow-markdown-streaming="0">' +
          auditHtml(c, st, true) + '<div class="fl-skill-hero"><span class="fl-tag">' + i18nText('ui.skill') + '</span><strong>' + esc(skill.name) + '</strong>' + statusGlyph(c.status, c.dur) + '</div>' +
          (skill.baseDir ? '<div class="fl-skill-field"><span>' + i18nText('ui.baseDirectory') + '</span><code>' + esc(skill.baseDir) + '</code></div>' : '') +
          (skill.resourceNote ? '<div class="fl-sec"><div class="fl-sec-head"><span class="fl-sec-label">' + i18nText('ui.resourceNotes') + '</span>' + copyButtonHtml + '</div><pre class="fl-pre">' + esc(skill.resourceNote) + '</pre></div>' : '') +
          '<div class="fl-sec fl-skill-instructions"><div class="fl-sec-head"><span class="fl-sec-label">' + i18nText('ui.instructions') + '</span>' + markdownPreviewButtonHtml(c.seq) + copyButtonHtml + '</div>' +
          '<pre class="fl-pre" data-flow-markdown-source="1">' + esc(instructions || i18nText('ui.empty')) + '</pre></div>' +
          '<details class="fl-skill-raw"><summary>' + i18nText('ui.rawResult') + '</summary><div class="fl-sec"><div class="fl-sec-head"><span class="fl-sec-label">' + i18nText('ui.fullXml') + (skill.raw.length > cap ? i18nText('ui.truncated') : '') + '</span>' + copyButtonHtml + '</div><pre class="fl-pre">' + esc(raw || i18nText('ui.empty')) + '</pre></div></details>' +
        '</div></div>'
    }

    // 完整详情 → 右侧浮层（不插入流程流撑高内容：展开/收起零跳跃，滚动位置不动）：
    // 完整输入参数（美化 JSON）+ 完整返回结果（均截断标注，防大参数撑爆 HTML）；头部 ✕ 或再点卡片关闭
    const detailRail = (c, anim, presentationRules, st) => {
      const skill = skillDetailRail(c, anim, st)
      if (skill) return skill
      const identity = displayIdentity(c, presentationRules)
      let input = c.argsRaw || ''
      try { input = JSON.stringify(JSON.parse(c.argsRaw || '{}'), null, 2) } catch (e) {}
      const cap = 8000
      const inShown = input.length > cap ? input.slice(0, cap) + '\n' + i18nText('ui.truncatedCharactersInTotal', { length: input.length }) : input
      const out = c.status === 'pending' ? i18nText('ui.inProgressNoResultYet') : (c.resultText || i18nText('ui.emptyResult'))
      const outShown = out.length > cap ? out.slice(0, cap) + '\n' + i18nText('ui.truncatedCharactersInTotal', { length: out.length }) : out
      // anim=是否新展开（轮询重渲染不重播滑入动画，防闪烁）
      return '<div class="fl-rail' + (anim ? ' fl-rail-anim' : '') + '" data-flow-inspector="' + c.seq + '" role="region" aria-label="' + i18nText('ui.toolDetails') + '"><div class="fl-rail-resize" title="' + i18nText('ui.dragToResizeRemembered') + '"></div>' +
        '<div class="fl-rail-head">' + inspectorBackHtml(c.seq) + bookmarkButtonHtml(c, st) + '<span class="fl-rail-title">' + i18nText('ui.tool4') + esc(identity.name) + '</span></div>' +
        '<div class="fl-rail-body fl-tool-io">' +
          '<div class="fl-detail-status">' + statusGlyph(c.status, c.dur) + '</div>' + auditHtml(c, st, true) +
          '<details open class="fl-tool-input" data-flow-disclosure="input:' + c.seq + '"><summary>' + i18nText('ui.input') + (input.length > cap ? i18nText('ui.truncated') : '') + '</summary><div class="fl-sec"><div class="fl-sec-head"><span class="fl-sec-label">' + i18nText('ui.fullArguments') + '</span>' + copyButtonHtml + '</div><pre class="fl-pre">' + esc(inShown) + '</pre></div></details>' +
          '<div class="fl-sec' + (c.status === 'error' ? ' fl-detail-error' : '') + '"><div class="fl-sec-head"><span class="fl-sec-label">' + i18nText('ui.output') + (c.outLen ? i18nText('format.size', { value: fmtSize(c.outLen) }) : '') + '</span>' + copyButtonHtml + '</div><pre class="fl-pre">' + esc(outShown) + '</pre></div>' +
          inspectorTechnicalHtml(c.seq, i18nText('ui.tool3') + c.name + ' · seq ' + c.seq + (fmtTime(c.time) ? i18nText('ui.time2') + fmtTime(c.time) : '')) +
        '</div>' +
      '</div>'
    }

    // 消息详情浮层（用户/助手/注入卡点击）：角色 + 时间/模型/tokens 元信息 + 完整内容（截断标注）
    const msgRail = (it, anim, st) => {
      const label = it.role === 'user' ? i18nText('ui.userMessage') : it.role === 'ai' ? i18nText('ui.assistantMessage') : i18nText('ui.systemContext')
      const cap = 8000
      const full = String(it.full || it.preview || '')
      const shown = full.length > cap ? full.slice(0, cap) + '\n' + i18nText('ui.truncatedCharactersInTotal', { length: full.length }) : full
      const meta = []
      if (fmtTime(it.time)) meta.push(i18nText('ui.time') + fmtTime(it.time))
      if (it.route) meta.push(i18nText('ui.model2') + it.route)
      if (it.attemptId) meta.push('attempt ' + String(it.attemptId).slice(0, 12))
      if (it.tok) meta.push(i18nText('ui.outputTok', { tok: it.tok }))
      if (it.runDur != null) meta.push(i18nText('ui.duration') + fmtDur(it.runDur))
      meta.push('seq ' + it.seq)
      if (it.finishKind && it.finishKind !== 'stop') meta.push(i18nText('ui.end') + it.finishKind)
      if (it.failCode) meta.push(i18nText('ui.error') + it.failCode + (it.failMsg ? i18nText('format.colon') + oneLine(it.failMsg, 80) : ''))
      if (it.retries && it.retries.length) meta.push(i18nText('ui.retriedTimeS', { length: it.retries.length, value: it.retries.map((r) => r.code || '?').join(' → ') }))
      // 与外层助手卡同款分支按钮：详情头部可直接从这条消息创建新分支（复用 data-flow-branch 委托）
      const branch = it.role === 'ai' && !it.streaming && st.replaySeq == null
        ? '<button type="button" class="fl-branch-btn" data-flow-branch data-seq="' + (it.finalSeq != null ? it.finalSeq : it.seq) + '" title="' + i18nText('ui.createANewHarnessBranchFromThisAssistantMessage') + '" aria-label="' + i18nText('ui.branchInANewConversation') + '">' +
          '<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 3v5a3 3 0 0 0 3 3h4"/><path d="M8 5l3-3 3 3"/><path d="M11 2v4"/><path d="M9 9l2 2-2 2"/></svg></button>'
        : ''
      const markdown = it.role === 'ai'
      return '<div class="fl-rail' + (anim ? ' fl-rail-anim' : '') + '" data-flow-inspector="' + it.seq + '" role="region" aria-label="' + label + i18nText('ui.details') + '"' + (markdown ? ' data-flow-markdown-detail="1"' : '') + '><div class="fl-rail-resize" title="' + i18nText('ui.dragToResizeRemembered') + '"></div>' +
        '<div class="fl-rail-head">' + inspectorBackHtml(it.seq) + bookmarkButtonHtml(it, st) + '<span class="fl-rail-title">' + label + '</span>' + branch + '</div>' +
        '<div class="fl-rail-body"' + (markdown ? ' data-flow-markdown-body="1" data-flow-markdown-key="' + it.seq + '" data-flow-markdown-streaming="' + (it.streaming ? '1' : '0') + '"' : '') + '>' +
          (it.interrupted ? '<div class="fl-detail-error">' + esc(it.failMsg || (it.abandoned ? i18nText('ui.generationCancelled') : i18nText('ui.generationFailedOrInterrupted'))) + '</div>' : it.streaming ? '<div class="fl-detail-status">' + i18nText('ui.generating') + '</div>' : '') +
          '<div class="fl-sec"><div class="fl-sec-head"><span class="fl-sec-label">' + i18nText('ui.fullContent') + (full.length > cap ? i18nText('ui.truncated') : '') + '</span>' + (markdown ? markdownPreviewButtonHtml(it.seq) : '') + copyButtonHtml + '</div><pre class="fl-pre"' + (markdown ? ' data-flow-markdown-source="1"' : '') + '>' + esc(shown || i18nText('ui.empty')) + '</pre></div>' +
          inspectorTechnicalHtml(it.seq, meta.join(' · ')) +
        '</div>' +
      '</div>'
    }

    const presentationRulesRail = (st, anim) => {
      const value = JSON.stringify(st.presentationRules || [], null, 2)
      const example = '[\n  {\n    "enabled": true,\n    "tools": ["pwsh"],\n    "executables": ["engram-memory.ps1"],\n    "displayName": "engram-lattice",\n    "actions": ["search", "recall", "memory"],\n    "badge": "' + i18nText('ui.memory') + '",\n    "color": "#81c784"\n  }\n]'
      const trashIcon = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 4.5h10M6 2.5h4l.7 2H5.3l.7-2Z"/><path d="M4.5 4.5l.6 9h5.8l.6-9M7 7v4M9 7v4"/></svg>'
      const chevronIcon = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="m5.5 3.5 4.5 4.5-4.5 4.5"/></svg>'
      const plusIcon = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 3v10M3 8h10"/></svg>'
      const input = (field, value, placeholder) => '<input class="tb-input" data-field="' + field + '" value="' + esc(value) + '"' + (placeholder ? ' placeholder="' + esc(placeholder) + '"' : '') + '>'
      const fieldsFor = (prefix, rule) => '<div class="fl-rule-grid">' +
        '<label><span>' + i18nText('ui.rawTools') + '</span>' + input(prefix + '.tools', (rule.tools || []).join(', '), 'pwsh, bash') + '</label>' +
        '<label><span>' + i18nText('ui.executables') + '</span>' + input(prefix + '.executables', (rule.executables || []).join(', '), 'tool.ps1, tool') + '</label>' +
        '<label><span>' + i18nText('ui.displayName') + '</span>' + input(prefix + '.displayName', rule.displayName || '', i18nText('ui.optional2')) + '</label>' +
        '<label><span>' + i18nText('ui.subcommands') + '</span>' + input(prefix + '.actions', (rule.actions || []).join(', '), 'search, recall') + '</label>' +
        '<label><span>' + i18nText('ui.badge') + '</span>' + input(prefix + '.badge', rule.badge || '', i18nText('ui.optional2')) + '</label>' +
        '<label><span>' + i18nText('ui.color') + '</span><input class="fl-rule-color" type="color" data-field="' + prefix + '.color" value="' + esc(rule.color || '#81c784') + '"></label>' +
      '</div>'
      const editor = (prefix, rule, saveAction, index) => '<div class="fl-rule-editor">' +
        '<input type="hidden" data-field="' + prefix + '.enabled" value="' + (rule.enabled ? '1' : '0') + '">' + fieldsFor(prefix, rule) +
        '<div class="fl-rule-editor-actions"><button type="button" class="tb-btn tb-btn-sm" data-flow-rule-cancel="1">' + i18nText('ui.cancel') + '</button>' +
        '<button type="button" class="tb-btn tb-btn-sm tb-btn-primary" data-action="' + saveAction + '"' + (index == null ? '' : ' data-index="' + index + '"') + '>' + i18nText('ui.save') + '</button></div></div>'
      const rows = (st.presentationRules || []).map((rule, index) => {
        const title = rule.displayName || i18nText('ui.untitledRule')
        const summary = rule.tools.join(', ') + i18nText('rules.summary', { length: rule.executables.length, actions: rule.actions.length || i18nText('common.any') })
        return '<section class="fl-rule-card' + (!rule.enabled ? ' fl-rule-off' : '') + '"><div class="fl-rule-summary">' +
          '<button type="button" class="fl-rule-main" data-flow-rule-edit="1" title="' + i18nText('ui.expandToEditTheRule') + '" aria-expanded="false">' +
            '<span class="fl-rule-dot" style="background:' + esc(rule.color) + '"></span>' +
            (rule.badge ? '<span class="fl-rule-badge" style="color:' + esc(rule.color) + ';background:' + esc(rule.color) + '1f">' + esc(rule.badge) + '</span>' : '') +
            '<span class="fl-rule-copy"><strong>' + esc(title) + '</strong><small>' + esc(summary) + '</small></span>' +
            '<span class="fl-rule-chevron">' + chevronIcon + '</span></button>' +
          '<button type="button" class="fl-rule-switch' + (rule.enabled ? ' is-on' : '') + '" data-action="ftoggle-rule" data-index="' + index + '" title="' + (rule.enabled ? i18nText('ui.disableRule') : i18nText('ui.enableRule2')) + '" aria-label="' + (rule.enabled ? i18nText('ui.disableRule') : i18nText('ui.enableRule2')) + '" aria-pressed="' + (rule.enabled ? 'true' : 'false') + '"><span></span></button>' +
          '<button type="button" class="fl-rule-icon fl-rule-delete" data-action="fdelete-rule" data-index="' + index + '" title="' + i18nText('ui.deleteRule2') + '" aria-label="' + i18nText('ui.deleteRule2') + '">' + trashIcon + '</button></div>' +
          editor('flowRule.' + index, rule, 'fsave-rule', index) + '</section>'
      }).join('')
      const empty = '<div class="tb-notice">' + i18nText('ui.noRulesYetClickAddRuleOrExpandTheJson') + '</div>'
      const blank = { tools: [], executables: [], displayName: '', actions: [], badge: '', color: '#81c784' }
      return '<div class="fl-rail' + (anim ? ' fl-rail-anim' : '') + '"><div class="fl-rail-resize" title="' + i18nText('ui.dragToResizeRemembered') + '"></div>' +
        '<div class="fl-rail-head"><span class="fl-rail-title">' + i18nText('ui.toolDisplayRules') + '</span><button type="button" class="fl-rule-add" data-flow-rule-new="1" aria-expanded="false">' + plusIcon + '<span>' + i18nText('ui.addRule') + '</span></button>' +
        '<button type="button" class="fl-rail-x" data-action="fsettings" title="' + i18nText('ui.closeSettings') + '">✕</button></div>' +
        '<div class="fl-rail-body">' +
          '<div class="tb-note">' + i18nText('ui.rulesOnlyChangeTitlesAndBadgesInTheFlowView') + '</div>' +
          '<div class="fl-rule-list">' + (rows || empty) + '</div>' +
          '<section class="fl-rule-card fl-rule-new"><div class="fl-rule-new-title">' + i18nText('ui.newRule') + '</div>' + editor('flowRule.new', blank, 'fcreate-rule') + '</section>' +
          (st.ruleNotice ? '<div class="tb-note" style="color:var(--tb-done-text,#81c784)">' + esc(st.ruleNotice) + '</div>' : '') +
          '<details class="fl-rule-source"><summary class="tb-note">' + i18nText('ui.jsonSource') + '</summary><textarea class="tb-textarea" spellcheck="false" data-field="flowPresentationRules" placeholder="' + esc(example) + '">' + esc(value) + '</textarea>' +
          '<div class="tb-row"><button type="button" class="tb-btn tb-btn-sm" data-action="fapply-rule-json">' + i18nText('ui.applyFromJson') + '</button>' + ((st.presentationRules || []).length ? '<button type="button" class="tb-btn tb-btn-sm" data-action="freset-rules">' + i18nText('ui.clearAll') + '</button>' : '') + '</div></details>' +
        '</div></div>'
    }

    // 子代理分支内容（左列）：入口卡（可点详情）+ 支线步骤（限高滚动）+ 出口卡
    // 运行中 = 调用在途（pending）或子会话仍 live——任一成立入口卡持续 fl-live（流光/脉冲/转圈）
    const subBranchHtml = async (c, st) => {
      const cid = childIdOf(c)
      let subLive = st.replaySeq == null && c.status === 'pending'
      let sub2 = null
      if (cid && st.replaySeq == null) {
        try { sub2 = await childRows(cid, 10); if (sub2.live) subLive = true } catch (e) {}
      }

      // 有子会话 id 后，整张入口卡就是“进入子流镜”的主点击面；
      // 子代理尚在启动时仍保留详情行为，避免点击无效。
      let sub = '<div class="fl-sub-card fl-sub-open' + (subLive ? ' fl-live' : '') + '" role="button" tabindex="0" data-action="' + (cid && st.replaySeq == null ? 'fenter' : 'fdetail') + '" data-seq="' + c.seq + '" data-flow-select-seq="' + c.seq + '"' + nodeIdentityHtml(c, st) + ' title="' + (cid && st.replaySeq == null ? i18nText('ui.viewSubagentActivity') : i18nText('ui.viewFullTaskInputAndOutput')) + '">' +
        '<div class="fl-iohead"><span class="fl-tag" style="color:var(--tb-active-text,#7fa7f0);background:rgba(91,141,239,.12)">' + i18nText('ui.subagent') + '</span>' +
        '<span class="fl-name">' + esc(c.name) + '</span>' + statusGlyph(c.status, c.dur) + '</div>' + auditHtml(c, st) +
        '<div class="fl-sub-io"><span class="fl-io-tag">' + i18nText('ui.in') + '</span><span class="fl-branch-txt">' + esc(inSummary(c)) + '</span></div>' +
      '</div>'
      let steps = ''
      if (cid && sub2) {
        steps += '<div class="fl-sub-meta"><span class="fl-time">↳ ' + esc(cid.slice(0, 8)) + '… · ' + i18nText('ui.stepS', { total: sub2.total }) + '</span>' + (sub2.live ? '<span class="fl-tag" style="color:var(--tb-done-text,#81c784)">' + i18nText('ui.running2') + '</span>' : '') +
          '<button type="button" class="tb-btn tb-btn-sm" data-action="fenter" data-seq="' + c.seq + '" title="' + i18nText('ui.openTheFullFlowViewOfThisSubagentGoBack') + '">' + i18nText('ui.open') + '</button></div>'
        for (const r of sub2.rows) {
          steps += '<div class="fl-sub-step">' +
            (r.pill ? '<span class="fl-branch-pill">' + esc(r.pill) + '</span>' : '') +
            '<span class="fl-branch-txt' + (r.pill ? '' : ' fl-branch-ai') + '">' + esc(r.txt) + '</span>' +
            (r.pill ? statusGlyph(r.status, r.dur) : '') +
          '</div>'
        }
        if (sub2.total > sub2.rows.length) steps += '<div class="fl-sub-step"><span class="fl-time">' + i18nText('ui.earlierStepSNotExpanded', { value: sub2.total - sub2.rows.length }) + '</span></div>'
      } else if (c.status === 'pending') {
        steps = '<div class="fl-sub-step"><span class="fl-time">' + i18nText('ui.subagentStarting') + '</span></div>'
      }
      if (steps) sub += '<div class="fl-sub-steps">' + steps + '</div>'
      if (c.status !== 'pending') {
        const o = outSummary(c)
        sub += '<div class="fl-sub-card fl-sub-close" role="button" tabindex="0" data-action="fdetail" data-seq="' + c.seq + '" title="' + i18nText('ui.viewFullTaskInputAndOutput') + '">' +
          '<div class="fl-sub-io"><span class="fl-io-tag">' + i18nText('ui.out') + '</span>' +
          '<span class="fl-time">' + fmtDur(c.dur) + '</span>' +
          (o ? '<span class="fl-args">' + esc(o.text) + '</span>' : '') + '</div>' +
        '</div>'
      }
      return sub
    }

    const flowContextOf = (items, seqs, sid) => {
      const wanted = new Set(seqs)
      const selected = items.filter((it) => wanted.has(it.seq)).sort((a, b) => a.seq - b.seq)
      const chunks = [i18nText('ui.belowIsAFlowSelectionItemSFromTheFlowglass', { sid: sid, length: selected.length })]
      for (const it of selected) {
        if (it.kind === 'msg') {
          const role = it.role === 'user' ? i18nText('ui.user') : it.role === 'ai' ? i18nText('ui.assistant') : i18nText('ui.injected')
          chunks.push('\n[' + role + ' · seq ' + it.seq + ']\n' + String(it.full || it.preview || i18nText('ui.empty')))
        } else {
          chunks.push('\n' + i18nText('ui.tool2') + it.name + ' · seq ' + it.seq + ']\n' + i18nText('ui.input2') + (it.argsRaw || i18nText('ui.noArguments')) + '\n' + i18nText('ui.result2') + (it.status === 'pending' ? i18nText('ui.inProgress3') : (it.resultText || i18nText('ui.emptyResult'))))
        }
      }
      const text = chunks.join('\n')
      const cap = 24000
      return {
        sourceSessionId: sid,
        seqs: selected.map((it) => it.seq),
        text: text.length > cap ? text.slice(0, cap) + '\n' + i18nText('ui.selectionTooLongTruncated') : text,
      }
    }

    // 同步子代理组：每个分支是一个可自行拉伸的小流镜，宽屏自动多列、窄屏回落单列。
    const subGroupHtml = async (node, st) => {
      const branches = await Promise.all(node.calls.map((c) => subBranchHtml(c, st)))
      return (node.calls.length > 1 ? '<span class="fl-subgrp-tag">' + i18nText('ui.parallelSubagents', { length: node.calls.length }) + '</span>' : '') +
        branches.map((html) => '<div class="fl-subbranch">' + html + '</div>').join('')
    }

    const subColHtml = (node, html) => '<div class="fl-subcol' + (node.calls.length > 1 ? ' fl-subgrp' : '') + '">' + html + '</div>'

    // 普通流镜与大流镜详细对比共用同一泳道渲染器：返回视觉顺序（旧→新）的行。
    const renderFlowNodeRows = async (nodes, st, liveAiSeq) => {
      const subHtmls = {}
      await Promise.all(nodes.map(async (n, i) => { if (n.t === 'subs') subHtmls[i] = await subGroupHtml(n, st) }))
      const rows = []
      for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i]
        const withConn = rows.length > 0
        let h
        if (n.t === 'msg' && n.it.role === 'ai' && nodes[i + 1] && (nodes[i + 1].t === 'par' || nodes[i + 1].t === 'subs')) {
          let parN = null, subN = null, subIdx = -1, next = i + 1
          if (nodes[next] && nodes[next].t === 'par') { parN = nodes[next]; next++ }
          if (nodes[next] && nodes[next].t === 'subs') { subN = nodes[next]; subIdx = next; next++ }
          if (!parN && nodes[next] && nodes[next].t === 'par') { parN = nodes[next]; next++ }
          const subCalls = subN ? subN.calls : []
          const aiLive = (parN && parN.calls.some((c) => c.status === 'pending')) || subCalls.some((c) => c.status === 'pending') || n.it.seq === liveAiSeq
          let main = msgCardInner(n.it, st.expanded, st.replaySeq == null && aiLive, st)
          let lastI = next - 1
          const allSettled = subCalls.length > 0 && subCalls.every((c) => c.resSeq != null)
          const resultSeq = allSettled ? Math.max(...subCalls.map((c) => c.resSeq)) : null
          if (resultSeq != null) {
            for (let j = next; j < nodes.length; j++) {
              const m = nodes[j]
              if (m.t !== 'msg') break
              if (subN.turn != null && m.it.turn != null && m.it.turn !== subN.turn) break
              main += '<span class="fl-arrow">▼</span>' + msgCardInner(m.it, st.expanded, m.it.seq === liveAiSeq, st)
              lastI = j
              if (m.it.seq > resultSeq) break
            }
          }
          h = '<div class="fl-lane">' +
            (subN ? subColHtml(subN, subHtmls[subIdx] || '') : '<div></div>') +
            '<div class="fl-lane-main">' + connMain(main, withConn) + '</div>' +
            (parN ? grpSide(parN, parN.calls.map((c) => renderCallWire(c, st.expanded, st.presentationRules, st)).join('')) : '<div></div>') +
          '</div>'
          i = lastI
        } else if (n.t === 'msg') h = renderMsg(n.it, st.expanded, withConn, n.it.seq === liveAiSeq, st)
        else if (n.t === 'par') h = renderPar(n, st.expanded, st.presentationRules, st)
        else h = '<div class="fl-lane">' + subColHtml(n, subHtmls[i] || '') + '<div class="fl-lane-main"><span class="fl-lane-line"></span></div><div></div></div>'
        rows.push(h)
      }
      return rows
    }

    // ---- 开工台模型分支：路由 + 思考强度清单（llm 服务缺失时仅跟随当前）----
    const ai = makeLlmHelper(ctx)
    const zoomLlm = ctx.get('llm')
    let zoomRoutesCache = null
    const buildZoomRoutes = async () => {
      if (zoomRoutesCache) return zoomRoutesCache
      const routes = []
      try {
        const providers = await ai.listProviders()
        for (const p of providers) {
          const models = await ai.listModels(p.id)
          for (const m of models) {
            let reasoning = null
            try {
              const info = zoomLlm && typeof zoomLlm.resolveModelInfo === 'function'
                ? await zoomLlm.resolveModelInfo(p.id, m.id)
                : null
              reasoning = info && info.reasoning ? info.reasoning : null
            } catch (e) {}
            routes.push({
              value: p.id + '/' + m.id,
              label: (p.name || p.id) + ' / ' + (m.name || m.id),
              efforts: reasoning && Array.isArray(reasoning.efforts)
                ? reasoning.efforts.map((x) => ({ id: String(x.id), name: x.name || String(x.id) }))
                : [],
              defaultEffort: reasoning && reasoning.defaultEffort != null ? String(reasoning.defaultEffort) : '',
            })
          }
        }
      } catch (e) {}
      zoomRoutesCache = routes
      return routes
    }
    try { ctx.on('llm/adapters-updated', () => { zoomRoutesCache = null }) } catch (e) {}

    // ---- 大流镜 Zoom：多会话并发总览（对比各会话的流程触发差异）=====
    // 会话集合两档：tree=面板所属会话的血缘树（本会话 + 全部子代理后代，含已落盘）；
    // live=Harness 当前全部在线会话（跨工作区并发面）。每会话一张卡：状态点 + 触发链
    // 条带（用户 ▲ / 助手 ◆ / 工具名徽章，错误红、进行中脉冲）+ 统计行；点卡进入该会话
    // 的完整流镜（crumb 带 zoom 标记，「← 返回」回到总览），跟随开启时 Harness 同步切换。
    // 摘要缓存按「日志条数 + 显示规则哈希」命中（日志只追加），静止会话 2s 轮询零重解析。
    const ZOOM_CAP = 12
    const ZOOM_STRIP = 16
    const zoomCache = {} // sid → { key, data }
    const zoomGrowth = {} // sid → 上轮日志条数（agents 状态面缺失时的活跃度兜底，与单会话 growth 同构）
    const hashText = (s) => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0; return h.toString(36) }

    // 大流镜历史是“带继承前缀的并发拓扑版本”，每个 history 内含初始态 + 多个并发轮次。
    const normalizeZoomRuns = (value) => {
      if (!Array.isArray(value)) return []
      const out = []
      for (const raw of value.slice(-20)) {
        if (!raw || typeof raw !== 'object') continue
        const id = typeof raw.id === 'string' && /^[\w-]{1,80}$/.test(raw.id) ? raw.id : ''
        const legacySids = Array.isArray(raw.sids) ? raw.sids.map(String).filter((s) => /^[\w-]{1,80}$/.test(s)).slice(0, 4) : []
        const rounds = []
        const sourceRounds = Array.isArray(raw.rounds) && raw.rounds.length ? raw.rounds : (legacySids.length ? [{ id: id + '-round-1', kind: 'round', at: raw.at, prompt: raw.prompt, sids: legacySids, routes: raw.routes, efforts: raw.efforts, sourceSids: [] }] : [])
        for (let i = 0; i < sourceRounds.length; i++) {
          const rr = sourceRounds[i] || {}
          const sids = Array.isArray(rr.sids) ? [...new Set(rr.sids.map(String).filter((s) => /^[\w-]{1,80}$/.test(s)))].slice(0, 4) : []
          if (!sids.length) continue
          rounds.push({
            id: typeof rr.id === 'string' && /^[\w-]{1,100}$/.test(rr.id) ? rr.id : id + '-round-' + (i + 1),
            kind: rr.kind === 'initial' ? 'initial' : 'round',
            at: Number.isFinite(Number(rr.at)) ? Number(rr.at) : 0,
            prompt: typeof rr.prompt === 'string' ? rr.prompt.slice(0, 240) : '',
            sourceSids: Array.isArray(rr.sourceSids) ? [...new Set(rr.sourceSids.map(String).filter((s) => /^[\w-]{1,80}$/.test(s)))].slice(0, 4) : [],
            sids,
            routes: Array.isArray(rr.routes) ? rr.routes.map(String).slice(0, sids.length) : [],
            efforts: Array.isArray(rr.efforts) ? rr.efforts.map(String).slice(0, sids.length) : [],
          })
        }
        if (!id || !rounds.length) continue
        const last = rounds[rounds.length - 1]
        out.push({
          id,
          at: Number.isFinite(Number(raw.at)) ? Number(raw.at) : 0,
          prompt: typeof raw.prompt === 'string' ? raw.prompt.slice(0, 240) : '',
          name: typeof raw.name === 'string' && raw.name ? raw.name.slice(0, 40) : '',
          parentId: typeof raw.parentId === 'string' ? raw.parentId : '',
          forkRoundId: typeof raw.forkRoundId === 'string' ? raw.forkRoundId : '',
          rounds,
          sids: last.sids,
          routes: last.routes,
          efforts: last.efforts,
        })
      }
      for (let i = 0; i < out.length; i++) if (!out[i].name) out[i].name = i18nText('ui.zoom') + String.fromCharCode(65 + (i % 26))
      return out
    }

    const zoomTopology = (history) => {
      const rounds = history && Array.isArray(history.rounds) ? history.rounds : []
      if (!rounds.length) return ''
      const nums = [rounds[0].sids.length]
      for (let i = 1; i < rounds.length; i++) {
        const r = rounds[i]
        const sourceCount = r.sourceSids.length || nums[nums.length - 1]
        if (sourceCount !== nums[nums.length - 1]) nums.push(sourceCount)
        nums.push(r.sids.length)
      }
      return nums.join('→')
    }

    // 当前 Harness 会话可能位于某条历史的早期轮次，或作为后一轮的来源。
    // 选择包含它的最近活跃历史，并展示该历史的最新一轮，而不是沿用别的会话留下的 activeId。
    const latestZoomRunForSession = (runs, sid) => {
      if (!sid) return null
      let best = null
      for (let runIndex = 0; runIndex < runs.length; runIndex++) {
        const run = runs[runIndex]
        const rounds = Array.isArray(run.rounds) ? run.rounds : []
        // initial 轮只是“从哪些 Session 发起”的来源占位，不代表这些 Session 属于输出分支组。
        const memberRounds = rounds.filter((round) => round.kind !== 'initial' && round.sids.includes(sid))
        const sourceRounds = rounds.filter((round) => round.sourceSids.includes(sid) || (round.kind === 'initial' && round.sids.includes(sid)))
        if (!memberRounds.length && !sourceRounds.length) continue
        // “当前 Session 属于哪组”优先看它作为成员的轮次；仅作为某次 1→N 的来源，不能把
        // 全景劫持到新建输出 Session。只有完全找不到成员轮次时，才以来源关系兜底。
        const membership = memberRounds.length ? 1 : 0
        const round = membership ? memberRounds[memberRounds.length - 1] : sourceRounds[sourceRounds.length - 1]
        const score = Number(round && round.at) || Number(run.at) || 0
        if (!best || membership > best.membership || (membership === best.membership && (score > best.score || (score === best.score && runIndex > best.runIndex)))) {
          best = { run, round, score, runIndex, membership }
        }
      }
      return best
    }

    const agentRunning = (sid) => {
      try {
        const agentsSvc = ctx.get('agents')
        if (!agentsSvc || typeof agentsSvc.get !== 'function') return null // 无状态面：调用方走增长兜底
        const a = agentsSvc.get(sid)
        return !!(a && a.status === 'running')
      } catch (e) { return null }
    }
    const sessionLive = (sid) => {
      try {
        const ss = ctx.get('sessions')
        return !!(ss && typeof ss.get === 'function' && ss.get(sid))
      } catch (e) { return false }
    }

    // 单会话紧凑摘要：首条用户消息作标题（触发内容即会话身份，便于对比「同一触发引发的不同流程」）、
    // 节点/工具/错误/tok 统计、最近 ZOOM_STRIP 个触发 glyph 条带（工具名过显示规则投影）
    const boardSummary = async (sid, rulesKey, rules) => {
      const r = await readLog(sid)
      const prev = zoomGrowth[sid]
      zoomGrowth[sid] = r.count || 0
      const grew = prev != null && (r.count || 0) > prev
      const key = (r.count || 0) + ':' + rulesKey
      const hit = zoomCache[sid]
      if (hit && hit.key === key) return { ...hit.data, grew }
      const items = parseItems(r.events || [])
      let tools = 0, toolErr = 0, tok = 0, lastTime = 0, title = '', route = '', hasSubagent = false
      let conclusion = null, currentStep = '', latestError = ''
      const strip = []
      for (const it of items) {
        if (typeof it.time === 'number' && it.time > lastTime) lastTime = it.time
        if (it.kind === 'msg') {
          if (it.role === 'user') { if (!title && it.preview) title = it.preview; strip.push({ g: 'user', txt: it.preview }) }
          else if (it.role === 'ai') { if (it.tok) tok += it.tok; if (it.route) route = it.route; strip.push({ g: 'ai', txt: it.preview }); if (!it.streaming && !it.failed && !it.interrupted) conclusion = { seq: it.seq, text: String(it.full || it.preview || '') }; if (it.failed || it.interrupted) latestError = it.failMsg || it.preview || i18nText('ui.assistantGenerationInterrupted') }
          else strip.push({ g: 'sys', txt: it.preview })
        } else {
          tools++
          if (it.cat === 'subagent') hasSubagent = true
          if (it.status === 'error') { toolErr++; latestError = it.name + i18nText('format.colon') + oneLine(it.resultText || i18nText('ui.callFailed'), 160) }
          if (it.status === 'pending') currentStep = it.name
          const identity = displayIdentity(it, rules)
          strip.push({ g: 'tool', name: identity.name, status: it.status, color: identity.meta.color, bg: identity.meta.bg, txt: inSummary(it) })
        }
      }
      const data = { sid, nodes: items.length, tools, toolErr, tok, lastTime, title, route, hasSubagent, conclusion, currentStep, latestError, unavailable: r.unavailable === true, unavailableReason: r.error || '', strip: strip.slice(-ZOOM_STRIP), stripTotal: strip.length }
      zoomCache[sid] = { key, data }
      return { ...data, grew }
    }

    // 会话集合收集：tree=当前会话可达血缘根 + 整棵后代树（SessionLineageNode 递归，带深度）；
    // live=sessions.list() 在线会话。trace 不可用/失败时兜底仅 home（在线判定走 sessions）。
    // run=当前选中的一次并发批次，严格只显示该次创建的会话；tree=当前会话血缘树。
    const collectZoomSessions = async (st, home) => {
      const out = []
      const seen = new Set()
      const archived = st.__archivedSessionIds instanceof Set ? st.__archivedSessionIds : new Set()
      const recordTitle = (rec) => {
        const header = rec && rec.header
        return String((rec && (rec.title || rec.name)) || (header && (header.title || header.name)) || '')
      }
      const fleetTitle = (title) => {
        const m = String(title || '').match(/^⚡\s*(.*?)\s*·\s*分支\s*(\d+)\s*\/\s*(\d+)(?:\s*·.*)?$/)
        if (!m) return null
        const index = Number(m[2]), total = Number(m[3])
        return index >= 1 && total >= 2 && index <= total ? { prompt: m[1].trim(), index, total } : null
      }
      const push = (rec, depth) => {
        const header = (rec && rec.header) || null
        const sid2 = header && header.id ? String(header.id) : ''
        if (!sid2 || seen.has(sid2) || archived.has(sid2)) return
        seen.add(sid2)
        out.push({ sid: sid2, header, live: !!(rec && rec.live), persisted: !!(rec && rec.persisted), depth,
          fleetPeer: !!(rec && rec.fleetPeer), fleetPrompt: rec && rec.fleetPrompt ? String(rec.fleetPrompt) : '' })
      }
      if (st.zoomScope === 'run') {
        const run = st.zoomRuns.find((x) => x.id === st.zoomRunId) || st.zoomRuns[st.zoomRuns.length - 1]
        const round = run && (run.rounds.find((x) => x.id === st.zoomRoundId) || run.rounds[run.rounds.length - 1])
        for (const runSid of (round && round.sids) || []) {
          let header = null
          try { const ss = ctx.get('sessions'); const s = ss && typeof ss.get === 'function' ? ss.get(runSid) : null; if (s) header = s.header || null } catch (e) {}
          if (!header) { try { const rr = await readLog(runSid); header = { ...((rr && rr.header) || {}), id: runSid } } catch (e) { header = { id: runSid } } }
          push({ header, live: sessionLive(runSid), persisted: true }, 0)
          const rec = out[out.length - 1]
          if (rec && rec.sid === runSid) rec.fleet = true
        }
      } else {
        if (home && sq && typeof sq.traceSession === 'function') {
          try {
            let tr = await sq.traceSession(home)
            // traceSession(home).descendants 只包含当前目标的后代。从侧栏直接进入某个叶子分支时，
            // 这会退化为单卡；沿 ancestors 找到可达根并重新 trace，才能恢复共同父级及兄弟分支。
            const ancestors = tr && Array.isArray(tr.ancestors) ? tr.ancestors : []
            const rootRec = ancestors.length ? ancestors[ancestors.length - 1] : null
            const rootSid = rootRec && rootRec.header && rootRec.header.id ? String(rootRec.header.id) : ''
            if (rootSid && rootSid !== home) {
              try { tr = await sq.traceSession(rootSid) } catch (e) {}
            }
            push(tr && tr.target, 0)
            const walk = (nodes, d) => { for (const n of nodes || []) { push(n && n.session, d); walk(n && n.descendants, d + 1) } }
            walk(tr && tr.descendants, 1)
          } catch (e) {}
        }
        if (!seen.has(home) && home) out.unshift({ sid: home, header: null, live: sessionLive(home), persisted: false, depth: 0 })
        // Harness 并发创建的普通 Session 不是 subagent，traceSession 没有父子血缘；关联只体现在
        // 标准标题“⚡ <任务> · 分支 i/n · <模型>”和相邻创建记录中。没有可见兄弟时，从最近会话
        // 索引恢复同组分支，仍以虚拟并发根横向展示，避免全景退化成当前 Session 一张卡。
        if (out.length <= 1) {
          try {
            const clientIndex = Array.isArray(st.__zoomSessionIndex) ? st.__zoomSessionIndex : []
            const recent = clientIndex.length
              ? clientIndex
              : (sq && typeof sq.listSessions === 'function' ? await sq.listSessions() : [])
            const current = (recent || []).find((x) => String((x && (x.id || (x.header || {}).id)) || '') === home)
            let meta = fleetTitle(recordTitle(current))
            if (!meta) {
              const rr = await readLog(home)
              meta = fleetTitle(recordTitle(rr))
            }
            if (meta) {
              const matches = []
              for (const item of recent || []) {
                const parsed = fleetTitle(recordTitle(item))
                const itemSid = String((item && (item.id || (item.header || {}).id)) || '')
                if (!itemSid || !parsed || parsed.prompt !== meta.prompt || parsed.total !== meta.total) continue
                matches.push({ item, sid: itemSid, index: parsed.index })
              }
              // 每个分支序号只取最近列表中的第一条；必须包含当前会话且至少恢复两条。
              const unique = []
              const indexes = new Set()
              for (const hit of matches) if (!indexes.has(hit.index)) { indexes.add(hit.index); unique.push(hit) }
              if (unique.length >= 2 && unique.some((x) => x.sid === home)) {
                unique.sort((a, b) => a.index - b.index)
                out.length = 0; seen.clear()
                for (const hit of unique) {
                  const rawHeader = (hit.item && hit.item.header) || {}
                  push({ header: { ...rawHeader, id: hit.sid, title: recordTitle(hit.item) }, live: sessionLive(hit.sid), persisted: true, fleetPeer: true, fleetPrompt: meta.prompt }, 1)
                  const added = out[out.length - 1]
                  if (added && added.sid === hit.sid) added.fleet = true
                }
              }
            }
          } catch (e) {}
        }
      }
      return out
    }

    // 分支纵向流程：最近 ZOOM_FLOW 步，自上而下（最新在底，与单会话流镜同向）；
    // 左侧竖轨 + 每步横挑（git 树语感），工具步带状态色徽章 + ✓/✗/转圈
    const ZOOM_FLOW = 8
    const zoomFlowHtml = (sum) => {
      const flow = sum.strip.slice(-ZOOM_FLOW)
      const rows = flow.map((e) => {
        if (e.g === 'tool') {
          const cls = e.status === 'error' ? ' fl-zoom-tool-err' : e.status === 'pending' ? ' fl-zoom-tool-pending' : ''
          return '<div class="fl-zoom-step">' +
            '<span class="fl-zoom-tool' + cls + '" style="color:' + e.color + ';background:' + e.bg + '" title="' + esc(e.name + (e.txt ? ' · ' + e.txt : '')) + (e.status === 'error' ? i18nText('ui.failed8') : e.status === 'pending' ? i18nText('ui.inProgress2') : '') + '">' + esc(e.name) + '</span>' +
            '<span class="fl-zoom-step-txt">' + esc(oneLine(e.txt || '', 24)) + '</span>' +
            (e.status === 'pending' ? '<span class="fl-spin"></span>' : e.status === 'error' ? '<span class="fl-zoom-step-err">✗</span>' : '<span class="fl-zoom-step-ok">✓</span>') +
          '</div>'
        }
        const glyph = e.g === 'user' ? '▲' : e.g === 'ai' ? '◆' : '■'
        const color = e.g === 'user' ? 'var(--tb-done-text,#81c784)' : e.g === 'ai' ? 'var(--tb-active-text,#7fa7f0)' : 'var(--tb-text-3,#777884)'
        const label = e.g === 'user' ? i18nText('ui.user') : e.g === 'ai' ? i18nText('ui.assistant') : i18nText('ui.injected')
        return '<div class="fl-zoom-step"><span class="fl-zoom-glyph" style="color:' + color + '" title="' + label + '">' + glyph + '</span>' +
          '<span class="fl-zoom-step-txt">' + esc(oneLine(e.txt || '', 26)) + '</span></div>'
      }).join('')
      const more = sum.stripTotal > flow.length ? '<div class="fl-zoom-step"><span class="fl-zoom-more">' + i18nText('ui.earlierStepS', { value: sum.stripTotal - flow.length }) + '</span></div>' : ''
      return '<div class="fl-zoom-flow">' + more + rows + '</div>'
    }

    // 详细模式轮次对比：按 turn 对齐输入、工具轨迹和助手结果；只做确定性的文本/调用签名比较。
    const buildZoomTurnCompare = async (branches) => {
      const perSession = new Map()
      const turnSet = new Set()
      const fileRefs = (raw) => {
        const out = []
        try {
          const value = JSON.parse(raw || '{}')
          const walk = (v, key) => {
            if (typeof v === 'string') {
              if (/(?:file|path|cwd|root|target)/i.test(key || '') || /(?:[A-Za-z]:[\\/]|\/)[^\s"']+/.test(v)) out.push(v.replace(/\\/g, '/'))
            } else if (Array.isArray(v)) for (const x of v) walk(x, key)
            else if (v && typeof v === 'object') for (const k of Object.keys(v)) walk(v[k], k)
          }
          walk(value, '')
        } catch (e) {}
        return out
      }
      await Promise.all(branches.map(async (c) => {
        const grouped = new Map()
        try {
          const r = await readLog(c.rec.sid)
          let pendingInput = []
          for (const it of parseItems(r.events || [])) {
            if (it.kind === 'msg' && it.role === 'user') { pendingInput.push(it); continue }
            if (!Number.isFinite(Number(it.turn))) continue
            const turn = Number(it.turn)
            let row = grouped.get(turn)
            if (!row) { row = { input: [], tools: [], files: [], result: [], items: [] }; grouped.set(turn, row) }
            if (pendingInput.length && (it.kind === 'call' || it.role === 'ai')) {
              row.items.push(...pendingInput)
              row.input.push(...pendingInput.map((input) => String(input.full || input.preview || '')))
              pendingInput = []
            }
            row.items.push(it)
            if (it.kind === 'call') {
              row.tools.push(it.name + ':' + it.status + ':' + (it.argsRaw || ''))
              row.files.push(...fileRefs(it.argsRaw || ''))
            }
            else if (it.role === 'user') row.input.push(String(it.full || it.preview || ''))
            else if (it.role === 'ai') row.result.push(String(it.full || it.preview || ''))
          }
          if (pendingInput.length) {
            const turn = Math.max(0, ...grouped.keys()) + 1
            grouped.set(turn, { input: pendingInput.map((it) => String(it.full || it.preview || '')), tools: [], files: [], result: [], items: pendingInput })
          }
        } catch (e) {}
        for (const turn of grouped.keys()) turnSet.add(turn)
        perSession.set(c.rec.sid, grouped)
      }))
      const turns = [...turnSet].sort((a, b) => a - b)
      const norm = (xs) => xs.join('\n').replace(/\s+/g, ' ').trim()
      const rows = turns.map((turn) => {
        const values = branches.map((c) => {
          const raw = perSession.get(c.rec.sid).get(turn)
          return raw ? { input: norm(raw.input), tools: norm(raw.tools), files: [...new Set(raw.files)].sort().join('\n'), result: norm(raw.result), items: raw.items } : null
        })
        const dimension = (key) => {
          if (values.some((v) => !v)) return '缺'
          return new Set(values.map((v) => v[key])).size === 1 ? '同' : '异'
        }
        const dims = { input: dimension('input'), flow: dimension('tools'), files: dimension('files'), result: dimension('result') }
        // 相同数组位置或 turn 数字不是同源证据；只在完整输入一致时声明对齐。
        const aligned = values.length > 1 && values.every((v) => v && v.input) && dims.input === '同'
        return { turn, values, dims, aligned, sharedInput: aligned ? values[0].input : '',
          same: aligned && dims.flow === '同' && dims.files === '同', identical: aligned && Object.values(dims).every((value) => value === '同') }
      })
      return { rows, branches, perSession }
    }

    const renderZoom = async (st, sid, live) => {
      const home = st.home || sid
      await loadManifestTools()
      const rules = Array.isArray(st.presentationRules) ? st.presentationRules : []
      const rulesKey = hashText(JSON.stringify(rules))
      const recs = await collectZoomSessions(st, home)
      // 摘要并行预取（串行 await 会让多会话读日志延迟叠加，与子代理分支同处理）
      const cards = await Promise.all(recs.map(async (rec) => {
        let sum = null
        try { sum = await boardSummary(rec.sid, rulesKey, rules) } catch (e) {}
        const ar = agentRunning(rec.sid)
        const running = ar === true || (ar === null && !!(sum && sum.grew))
        const live = running || rec.live || sessionLive(rec.sid)
        return { rec, sum, running, live }
      }))
      // 分支左右顺序 = 收集顺序（血缘 DFS / 在线创建序 / 开工登记序），不按活跃重排：
      // 树形布局的分支列不能随 2s 轮询逐帧跳位（运行中状态由状态点/流光表达，不靠排序）
      const total = cards.length
      const runningCount = cards.filter((c) => c.running).length
      const shownCards = cards.slice(0, ZOOM_CAP)
      const bySid = new Map(shownCards.map((c) => [c.rec.sid, c]))
      // 超脱单会话的俯视树：tree 以面板所属会话为根；run 以当前批次为虚拟根。
      // tree 总览的顶卡是实际血缘根（depth=0），不是当前叶子 Session；当前选中项由 selectedCard 独立表示。
      const inferredFleet = st.zoomScope === 'tree' && shownCards.some((c) => c.rec.fleetPeer)
      const inferredFleetPrompt = inferredFleet ? ((shownCards.find((c) => c.rec.fleetPrompt) || {}).rec || {}).fleetPrompt : ''
      const rootC = st.zoomScope === 'tree' && !inferredFleet ? (shownCards.find((c) => c.rec.depth === 0) || bySid.get(home) || null) : null
      const allBranches = rootC ? shownCards.filter((c) => c !== rootC) : shownCards
      const activeRun = st.zoomRuns.find((x) => x.id === st.zoomRunId) || st.zoomRuns[st.zoomRuns.length - 1] || null
      const activeRound = activeRun && (activeRun.rounds.find((x) => x.id === st.zoomRoundId) || activeRun.rounds[activeRun.rounds.length - 1])
      // 观察模式与会话选择正交：全景展示所选并发的全部分支；近观用原单会话流镜
      // 铺满画布。切换分支只更新 selectedSid，不得隐式改变 zoomMode。
      // tree 模式的 rootC 也是一个合法 Session：从侧栏直接进入叶子分支时，树只有根、没有
      // allBranches。若只从 allBranches 选目标，「近观」会被误判为无目标并 disabled。
      const selectableCards = rootC ? shownCards : allBranches
      // 进入大流镜的默认尺度（fzoom 打开时置位，消费即删）：全景有多张卡可看才默认全景；
      // 单卡会话（普通/新会话的全景只有它自己，没有信息量）默认近观，直接用完整流镜铺满画布。
      if (st.zoomAutoMode) {
        delete st.zoomAutoMode
        st.zoomMode = shownCards.length > 1 ? 'panorama' : 'near'
        st.zoomMotion = shownCards.length > 1 ? 'overview' : 'focus'
      }
      const nearMode = st.zoomMode === 'near'
      // 近观的权威目标是当前实际查看的 st.sid，而不是“最新并发轮”的第一条输出。
      // 当前 Session 可能只是该轮 sourceSids，不在 activeRound.sids 中；此时构造一张临时卡读取它本身。
      let selectedCard = nearMode && st.sid ? (selectableCards.find((c) => c.rec.sid === st.sid) || null) : null
      if (!selectedCard && !nearMode && typeof st.zoomFocusSid === 'string') selectedCard = selectableCards.find((c) => c.rec.sid === st.zoomFocusSid) || null
      if (!selectedCard && st.sid) selectedCard = selectableCards.find((c) => c.rec.sid === st.sid) || null
      if (!selectedCard && nearMode && st.sid) {
        let header = null
        try { const rr = await readLog(st.sid); header = { ...((rr && rr.header) || {}), id: st.sid } } catch (e) { header = { id: st.sid } }
        let sum = null
        try { sum = await boardSummary(st.sid, rulesKey, rules) } catch (e) {}
        selectedCard = { rec: { sid: st.sid, header, live: sessionLive(st.sid), persisted: true, depth: 0 }, sum, running: agentRunning(st.sid) === true, live: sessionLive(st.sid) }
      }
      if (!selectedCard) selectedCard = selectableCards[0] || null
      st.zoomFocusSid = selectedCard ? selectedCard.rec.sid : ''
      const branches = allBranches
      // 全景发送 = N→N 继续现有组；近观发送 = 当前单 Session 的 1→N 派生。
      const continueBranches = !nearMode && (st.zoomScope === 'run' || inferredFleet) ? branches : []
      const continueCurrentGroup = continueBranches.length >= 2
      const zoomView = st.zoomView
      const targetBranchCount = Math.max(2, Math.min(4, st.zoomLanes.length || 2))
      let nearFlow = null
      if (nearMode && selectedCard) {
        const nearLog = await readLog(selectedCard.rec.sid)
        const nearLive = live && live.sessionId === selectedCard.rec.sid ? live : null
        const items = projectFlowItems(selectedCard.rec.sid, nearLog, nearLive, null)
        indexAuditHistory(items)
        const nodes = buildNodes(items)
        const limit = Number.isFinite(Number(st.limit)) ? Math.max(60, Math.floor(Number(st.limit) / 60) * 60) : 60
        st.limit = limit
        const selection = selectFlowNodes(nodes, st, limit)
        nearFlow = { items, nodes, shown: selection.shown, selection, events: nearLog.events || [], hasOlder: selection.hasOlder }
      }
      const zoomMotion = st.zoomMotion === 'focus' || st.zoomMotion === 'overview' ? st.zoomMotion : ''
      delete st.zoomMotion
      const currentConversationItems = activeRun && activeRound ? activeRound.sids.map((runSid, i) =>
        '<span class="fl-zoom-current-item"><button type="button" class="fl-zoom-current-session' + (runSid === st.zoomFocusSid ? ' is-active' : '') + '" data-action="fzoom-open" data-run="' + esc(activeRun.id) + '" data-sid="' + esc(runSid) + '" title="' + i18nText('ui.selectSessionKeepsTheCurrentViewMode', { value: i + 1 }) + '">' +
          '<span>' + i18nText('ui.session3', { value: i + 1 }) + '</span><span>' + esc(activeRound.routes[i] || i18nText('ui.followCurrent')) + '</span><code>' + esc(runSid.replace(/^session-/, '').slice(0, 8)) + '</code>' +
        '</button><button type="button" class="fl-zoom-current-remove" data-action="fzoom-run-remove" data-sid="' + esc(runSid) + '" title="' + i18nText('ui.removeFromTheCurrentConcurrency') + '">×</button></span>').join('') : ''
      const addSessionMenu = activeRound && activeRound.sids.length < 4
        ? '<button type="button" class="fl-zoom-add-picker" data-zoom-add-picker="1">＋ ' + i18nText('ui.addAnotherSession') + '</button>'
        : ''
      const headOf = (c, isRoot, quiet) => {
        const rec = c.rec
        const sum = c.sum
        const short = rec.sid.replace(/^session-/, '').slice(0, 8)
        const indexed = (st.__zoomSessionIndex || []).find((row) => row.id === rec.sid)
        const title = (indexed && indexed.title) || (rec.header && rec.header.title) || (sum && sum.title) || i18nText('ui.session4', { short: short })
        const badges = []
        if (isRoot) badges.push('<span class="fl-zoom-badge fl-zoom-badge-home">' + (rec.sid === home ? i18nText('ui.panelHome') : i18nText('ui.lineageRoot')) + '</span>')
        if (rec.fleet) badges.push('<span class="fl-zoom-badge fl-zoom-badge-fleet">⚡ ' + i18nText('ui.concurrent') + '</span>')
        if (sum && sum.route) badges.push('<span class="fl-zoom-badge fl-zoom-badge-model" title="' + i18nText('ui.modelRouteOfThisSession') + '">' + esc(sum.route) + '</span>')
        if (rec.header && rec.header.origin === 'subagent') badges.push('<span class="fl-zoom-badge">' + i18nText('ui.subagentL', { value: Math.max(1, rec.depth || 1) }) + '</span>')
        if (st.zoomScope === 'run' && rec.header && rec.header.cwd) {
          const cwdShort = String(rec.header.cwd).replace(/[\\/]+$/, '').split(/[\\/]/).pop()
          if (cwdShort) badges.push('<span class="fl-zoom-badge fl-zoom-badge-cwd" title="' + esc(rec.header.cwd) + '">' + esc(cwdShort) + '</span>')
        }
        const dotCls = c.running ? ' fl-zoom-dot-running' : c.live ? ' fl-zoom-dot-online' : ''
        const statusTxt = c.running ? i18nText('ui.running2') : c.live ? i18nText('ui.online') : i18nText('ui.historical')
        const stats = sum
          ? i18nText('ui.nodesTools', { nodes: sum.nodes, tools: sum.tools }) + (sum.toolErr ? ' · ✗ ' + sum.toolErr : '') + (sum.tok ? ' · +' + sum.tok + ' tok' : '') + (sum.lastTime ? ' · ' + fmtTime(sum.lastTime) : '')
          : i18nText('ui.logEmptyOrReadFailed')
        return '<div class="fl-zoom-head">' +
            '<span class="fl-zoom-dot' + dotCls + '" title="' + statusTxt + '"></span>' +
            '<span class="fl-zoom-title">' + esc(oneLine(title, 42)) + '</span>' +
            '<span class="fl-zoom-status">' + statusTxt + '</span>' +
            '<button type="button" class="fl-zoom-relay" data-action="fzoom-relay" data-sid="' + esc(rec.sid) + '" aria-label="' + i18nText('ui.relayToOtherSessions') + '" title="' + i18nText('ui.relayTheLatestAssistantConclusionOfThisSessionToOther') + '">' + i18nText('ui.relay') + '</button>' +
          '</div>' +
          (quiet ? '<details class="fl-technical-info" data-flow-disclosure="branch:' + esc(rec.sid) + '"><summary>' + i18nText('ui.technicalDetails') + '</summary><p class="tb-note">Session ' + esc(rec.sid) + '</p>' : '') +
          (badges.length ? '<div class="fl-zoom-badges">' + badges.join('') + '</div>' : '') +
          '<div class="fl-zoom-stats">' + esc(stats) + '</div>' + (quiet ? '</details>' : '')
      }
      const openTip = st.follow ? i18nText('ui.openTheFlowViewOfThisSessionAndSwitchThe') : i18nText('ui.openTheFlowViewOfThisSession')
      const zoomHelp = [
        i18nText('ui.concurrencyTasksSupportOverviewDiffAndGraphViewsClickA'),
        i18nText('ui.continueSendsToTheCurrentBranchGroupWhileViewingOne'),
        i18nText('ui.reuseCurrentSessionContinuesItDirectlyAndOnlyCreatesThe'),
        i18nText('ui.taskHistoryKeepsRoundRelationshipsContinuingFromAnOlderRound'),
        i18nText('ui.inTheGraphSameColumnLinksMeanReuseCrossColumn'),
        i18nText('ui.relayBringsTheLatestConclusionOfThisSessionIntoOther'),
      ].join('\n')
      const parts = []
      const conclusionSelector = (sourceSid, seq, round) => '<label class="fl-conclusion-select"><input type="checkbox" data-flow-conclusion="1" data-sid="' + esc(sourceSid) + '" data-seq="' + seq + '" data-round="' + esc(round || '') + '" data-node-key="' + esc(nodeKeyOf(sourceSid, { kind: 'msg', seq })) + '">' + i18nText('ui.selectConclusion') + '</label>'
      parts.push('<div class="jr-tabpanel tb-root tb-pane' + (zoomMotion ? ' fl-zoom-motion-' + zoomMotion : '') + '" data-flow' + (!nearMode ? ' data-flow-board="1"' : '') + ' data-flow-view="' + esc(zoomView) + '" data-flow-scope="' + esc(sid) + '" data-zoom-active-sids="' + esc(continueBranches.map((c) => c.rec.sid).join(',')) + '" data-zoom-run-id="' + esc(activeRun ? activeRun.id : '') + '" data-zoom-round-id="' + esc(activeRound ? activeRound.id : '') + '" data-flow-has-older="' + (nearFlow && nearFlow.hasOlder ? '1' : '0') + '" data-flow-visible="' + (nearFlow ? nearFlow.shown.length : shownCards.length) + '" data-flow-total="' + (nearFlow ? nearFlow.nodes.length : total) + '" data-autorefresh="' + flowAutorefreshOf(st) + '" data-tab-badge="' + (st.live && runningCount ? i18nText('ui.live', { value: String(runningCount) }) : '') + '">')
      parts.push('<div class="tb-pane-head">')
      const selectedTitle = selectedCard ? oneLine((selectedCard.sum && selectedCard.sum.title) || i18nText('ui.currentBranch'), 36) : i18nText('ui.noBranchSelected')
      parts.push('<div class="tb-row fl-context-bar"><nav class="fl-breadcrumbs" aria-label="' + i18nText('ui.observationScope') + '">' +
        '<button type="button" class="tb-chip" data-action="fzoom">' + i18nText('ui.currentSession') + '</button><span aria-hidden="true">/</span>' +
        '<button type="button" class="tb-chip' + (!nearMode ? ' tb-chip-on' : '') + '" data-action="fzoom-focus-back"' + (!nearMode ? ' aria-current="page"' : '') + '>' + i18nText('ui.concurrencyTask') + '</button>' +
        (nearMode ? '<span aria-hidden="true">/</span><span aria-current="page">' + esc(selectedTitle) + '</span>' : '') + '</nav>' +
        '<span class="fl-execution-status">' + i18nText('status.branches', { length: branches.length, status: runningCount ? i18nText('status.runningCount', { total: runningCount }) : i18nText('status.noRunningTask') }) + '</span>' + syncStatusHtml(st) + '</div>')
      parts.push('<div class="tb-row fl-toolbar">' +
        '<span class="fl-session-title">' + esc(nearMode ? selectedTitle : oneLine((activeRun && activeRun.prompt) || inferredFleetPrompt || i18nText('ui.concurrencyRun'), 56)) + '</span>' +
        (!nearMode && selectedCard ? '<button type="button" class="tb-btn tb-btn-sm" data-action="fzoom-focus-current">' + i18nText('ui.viewSelectedBranch') + '</button>' : '') +
        '<button type="button" class="tb-btn tb-btn-sm tb-btn-primary" data-action="fzoom-composer" aria-expanded="' + (st.zoomComposerOpen ? 'true' : 'false') + '">' + (continueCurrentGroup ? i18nText('ui.continueTask') : i18nText('ui.newConcurrencyTask')) + '</button>' +
        '<button type="button" class="tb-btn tb-btn-sm" data-flow-bookmarks="1">' + i18nText('ui.bookmark') + '</button><button type="button" class="tb-btn tb-btn-sm" data-flow-export="1">' + i18nText('ui.export') + '</button>' +
        (!nearMode ? '<button type="button" class="tb-btn tb-btn-sm" data-flow-compare-preview="1">' + i18nText('ui.compareSelectedConclusions') + '</button>' : '') +
        toolbarMoreHtml(st, zoomHelp, 'Session ' + sid + ' · ' + i18nText('ui.sessionS2', { total: total })) + '</div>')
      if (nearFlow) parts.push(queryToolbarHtml(st, nearFlow.selection, nearFlow.events))
      // 开工台（客户端行为，不经 Host RPC：输入/启动按钮由 Client 面板委托读写）：
      // 同一任务 ⚡ 同时开始 —— 旧会话从当前完成轮次分叉，新会话在同一工作区新建；每条
      // 分支可在同一紧凑控件内选模型与思考强度。输入非空时 Client 暂停自动刷新；选择经
      // data-action-onchange 回写 state（重渲染不丢）。
      parts.push('</div>')
      if (st.zoomComposerOpen) {
        const routes = await buildZoomRoutes()
        const routeOptions = (sel) => '<option value="">' + i18nText('ui.defaultFollowCurrent') + '</option>' + routes.map((r) => '<option value="' + esc(r.value) + '"' + (r.value === sel ? ' selected' : '') + '>' + esc(r.label) + '</option>').join('')
        const effortOptions = (route, sel) => {
          const meta = routes.find((r) => r.value === route)
          if (!meta || !meta.efforts.length) return '<option value="">' + i18nText('ui.reasoningFollowModel') + '</option>'
          const inherited = meta.defaultEffort ? i18nText('ui.default2', { defaultEffort: meta.defaultEffort }) : i18nText('ui.default')
          return '<option value="">' + i18nText('ui.reasoning') + esc(inherited) + '</option>' + meta.efforts.map((e) => '<option value="' + esc(e.id) + '"' + (e.id === sel ? ' selected' : '') + '>' + esc(e.name) + '</option>').join('')
        }
        const laneSelects = st.zoomLanes.map((lane, i) =>
          '<span class="fl-zoom-lane-group" title="' + i18nText('ui.branchModelAndReasoningEffortLeftToRightMatchesThe', { value: i + 1 }) + '">' +
            '<select class="tb-select fl-zoom-lane fl-zoom-lane-model" data-field="zoomLane.' + i + '" data-action-onchange="fzoom-lane" data-lane="' + i + '" data-zoom-lane="1">' + routeOptions(lane) + '</select>' +
            '<select class="tb-select fl-zoom-lane fl-zoom-lane-effort" data-field="zoomEffort.' + i + '" data-action-onchange="fzoom-effort" data-lane="' + i + '" data-zoom-effort="1"' + (!lane ? ' disabled' : '') + '>' + effortOptions(lane, st.zoomEfforts[i] || '') + '</select>' +
          '</span>'
        ).join('')
        // 近观 1→N 可「沿用当前会话」：当前会话作为分支 1 直接继续，只新建 N−1 个分支。
        // Client 启动时读 chip 的 aria-pressed（data-zoom-reuse）；开关经 fzoom-reuse 回写 state，重渲染不丢。
        const zoomReuseOn = nearMode && selectedCard && st.zoomReuse === true
        const reuseChip = nearMode && selectedCard
          ? '<button type="button" class="tb-chip' + (zoomReuseOn ? ' tb-chip-on' : '') + '" data-action="fzoom-reuse" data-zoom-reuse="1" aria-pressed="' + (zoomReuseOn ? 'true' : 'false') + '" title="' + i18nText('ui.whenOnTheCurrentSessionContinuesAsBranch1And', { value: targetBranchCount - 1 }) + '">' + i18nText('ui.reuseCurrentSession') + '</button>'
          : ''
        const zoomComposerContext = continueCurrentGroup && activeRun && activeRound
          ? '<div class="fl-zoom-composer-context"><strong>' + i18nText('ui.sendToCurrentSessionS', { length: activeRound.sids.length }) + '</strong><span>' + esc(oneLine(activeRun.prompt || i18nText('ui.concurrencyTask'), 28)) + ' · ' + esc(zoomTopology(activeRun)) + '</span><div class="fl-zoom-composer-targets" data-zoom-add-drop="1">' + currentConversationItems + addSessionMenu + '</div></div>'
          : nearMode && selectedCard
            ? '<div class="fl-zoom-composer-context"><strong>' + (zoomReuseOn ? i18nText('ui.reuseCurrentSessionThenCreateMoreBranchEs1', { value: targetBranchCount - 1, targetBranchCount: targetBranchCount }) : i18nText('ui.fanOut1FromThisSingleSession', { targetBranchCount: targetBranchCount })) + '</strong><span>' + i18nText('ui.sourceSession2') + esc(selectedCard.rec.sid.replace(/^session-/, '').slice(0, 8)) + '</span></div>'
            : '<div class="fl-zoom-composer-context"><strong>' + i18nText('ui.newConcurrentSessions') + '</strong><span>' + i18nText('ui.typeOnceToCreateAndSendToSessionS', { targetBranchCount: targetBranchCount }) + '</span></div>'
        const zoomPromptPlaceholder = continueCurrentGroup ? i18nText('ui.thisMessageWillBeSentToAllSessionsListedAbove') : nearMode && selectedCard ? (zoomReuseOn ? i18nText('ui.thisMessageGoesToTheCurrentSessionAndForksNew', { value: targetBranchCount - 1 }) : i18nText('ui.thisMessageForksFromTheCurrentSessionIntoNewBranches')) : i18nText('ui.enterTheFirstTaskToCreateNewConcurrentSessions')
        const zoomLaunchLabel = continueCurrentGroup ? i18nText('ui.sendToCurrentSessionS', { length: continueBranches.length }) : nearMode && selectedCard ? (zoomReuseOn ? i18nText('ui.reuseCurrentSessionNewBranchEs', { value: targetBranchCount - 1 }) : i18nText('ui.fanOut1FromCurrentSession', { targetBranchCount: targetBranchCount })) : i18nText('ui.createSessionsAndSend', { length: st.zoomLanes.length })
        parts.push('<div class="fl-zoom-composer">' +
          zoomComposerContext +
          '<textarea class="tb-input fl-zoom-prompt" data-zoom-prompt="1" rows="2" placeholder="' + zoomPromptPlaceholder + '"></textarea>' +
          '<div class="fl-zoom-composer-controls">' + laneSelects + reuseChip +
            '<span class="fl-zoom-target-label">' + i18nText('ui.targetBranches') + '</span>' +
            '<span class="fl-zoom-count" title="' + i18nText('ui.numberOfBranchesTheNewConcurrencyWillCreate') + '">' + [2, 3, 4].map((n) => '<button type="button" class="tb-chip' + (st.zoomLanes.length === n ? ' tb-chip-on' : '') + '" data-action="fzoom-lanes" data-count="' + n + '">' + n + '</button>').join('') + '</span>' +
            '<span class="fl-zoom-composer-spacer"></span>' +
            '<button type="button" class="tb-btn tb-btn-sm tb-btn-primary" data-zoom-launch="1">⚡ ' + zoomLaunchLabel + '</button>' +
          '</div></div>')
      }
      // 显示方式与历史保留为轻量工具行；并发路径、目标 Session 与发送输入统一收进上方发送区。
      parts.push('<div class="tb-row fl-zoom-logbar"><span class="tb-note fl-zoom-log-spacer"></span>' +
        '<span class="tb-sec-label">' + i18nText('ui.view') + '</span>' +
        (nearMode ? '<span class="tb-note">' + i18nText('ui.branchHistory') + '</span>' :
          '<button type="button" class="tb-chip' + (st.zoomView === 'compact' ? ' tb-chip-on' : '') + '" data-action="fzoom-view" data-view="compact" aria-pressed="' + (st.zoomView === 'compact' ? 'true' : 'false') + '">' + i18nText('ui.overview') + '</button>' +
          '<button type="button" class="tb-chip' + (st.zoomView === 'detail' ? ' tb-chip-on' : '') + '" data-action="fzoom-view" data-view="detail" aria-pressed="' + (st.zoomView === 'detail' ? 'true' : 'false') + '">' + i18nText('ui.diff') + '</button>' +
          '<button type="button" class="tb-chip' + (st.zoomView === 'map' ? ' tb-chip-on' : '') + '" data-action="fzoom-view" data-view="map" aria-pressed="' + (st.zoomView === 'map' ? 'true' : 'false') + '">' + i18nText('ui.graph') + '</button>') +
        (!nearMode && zoomView === 'detail' ? '<button type="button" class="tb-chip" data-action="fdifferences" aria-pressed="' + (st.flowDifferences ? 'true' : 'false') + '">' + (st.flowDifferences ? i18nText('ui.differencesOnly') : i18nText('ui.showAll')) + '</button>' : '') +
        '<button type="button" class="tb-btn tb-btn-sm" data-action="fzoom-history">' + i18nText('ui.taskHistory2', { length: st.zoomRuns.length }) + '</button>' +
      '</div>')
      if (st.zoomHistoryOpen) {
        parts.push('<aside class="fl-zoom-history-drawer"><div class="fl-zoom-history-drawer-head"><strong>' + i18nText('ui.taskHistory') + '</strong><button type="button" data-action="fzoom-history" aria-label="' + i18nText('ui.closeTaskHistory') + '">×</button></div><div class="fl-zoom-history-tree">' +
          st.zoomRuns.slice().reverse().map((run) => {
            const active = run.id === st.zoomRunId
            const expanded = st.zoomExpandedHistories.includes(run.id)
            const summary = oneLine(run.prompt || run.name || i18nText('ui.concurrencyTask'), 24)
            return '<section class="fl-history-node' + (active ? ' is-active' : '') + '"><div class="fl-history-run-line">' +
              '<button type="button" class="fl-history-toggle" data-action="fzoom-history-toggle" data-run="' + esc(run.id) + '" aria-expanded="' + (expanded ? 'true' : 'false') + '" title="' + (expanded ? i18nText('ui.collapseHistory') : i18nText('ui.expandHistory')) + '">' + (expanded ? '▾' : '▸') + '</button>' +
              '<button type="button" class="fl-history-run" data-action="fzoom-run" data-run="' + esc(run.id) + '" title="' + esc(run.prompt || i18nText('ui.concurrencyTask')) + '"><span>⚡ ' + esc(summary) + '</span><small>' + esc(zoomTopology(run)) + '</small></button></div>' +
              (expanded ? '<div class="fl-history-rounds">' + run.rounds.map((round, ri) => '<section class="fl-history-round-node' + (active && round.id === st.zoomRoundId ? ' is-active' : '') + '"><button type="button" class="fl-history-round" data-action="fzoom-round" data-run="' + esc(run.id) + '" data-round="' + esc(round.id) + '"><span>└ ' + (ri === 0 ? i18nText('ui.initial') : i18nText('ui.round3', { ri: ri })) + '</span><small>' + (round.sourceSids.length ? round.sourceSids.length + '→' : '') + round.sids.length + '</small></button>' +
                '<div class="fl-history-children">' + round.sids.map((runSid, i) => '<button type="button" class="fl-history-session" data-action="fzoom-open" data-run="' + esc(run.id) + '" data-round="' + esc(round.id) + '" data-sid="' + esc(runSid) + '"><span>└ ' + i18nText('ui.conversation', { value: i + 1 }) + '</span><code>' + esc(runSid.replace(/^session-/, '').slice(0, 8)) + '</code></button>').join('') + '</div></section>').join('') + '</div>' : '') + '</section>'
          }).join('') + '</div></aside>')
      }
      parts.push('<div class="tb-pane-body tb-pane-col">')
      if (!shownCards.length) {
        parts.push('<div class="tb-notice">' + (st.zoomScope === 'run' ? i18nText('ui.noConcurrencyRecordsYetEnterATaskAndClickStart') : i18nText('ui.noSessionsToDisplay')) + '</div>')
      } else if (nearFlow && selectedCard) {
        // 近观不是单列 diff：直接复用原单会话流镜节点，铺满大流镜画布。
        const nearRows = await renderFlowNodeRows(nearFlow.shown, st, null)
        if (nearFlow.hasOlder) nearRows.push('<div class="tb-notice fl-older" data-flow-older-hint>' + i18nText('ui.showingTheLatestNodesScrollUpToLoadEarlierEvent', { length: nearFlow.shown.length, value: Math.min(60, nearFlow.nodes.length - nearFlow.shown.length) }) + '</div>')
        // 普通流镜把 rows.reverse() 作为 tb-pane-body 的直接子项，再由 column-reverse 还原视觉时间序。
        // 近观多了一层 wrapper，不能再 reverse，否则视觉顺序会变成“助手在上、用户在下”。
        parts.push('<div class="fl-zoom-near-flow" data-flow-near-session="' + esc(selectedCard.rec.sid) + '">' + (nearRows.length ? nearRows.join('') : '<div class="tb-notice">' + i18nText('ui.thisSessionHasNoEventsYet') + '</div>') + '</div>')
      } else if (zoomView === 'compact') {
        if (rootC) parts.push('<div class="fl-overview-source"><span class="tb-sec-label">' + i18nText('ui.sourceSession') + '</span><span>' + esc(oneLine((rootC.sum && rootC.sum.title) || rootC.rec.sid, 80)) + '</span><button type="button" class="tb-btn tb-btn-sm" data-action="fzoom-open" data-sid="' + esc(rootC.rec.sid) + '">' + i18nText('ui.viewSourceSession') + '</button></div>')
        if (!branches.length) parts.push('<div class="tb-notice">' + i18nText('ui.noConcurrentBranchesYetUseNewConcurrencyTaskToStart') + '</div>')
        parts.push('<div class="fl-overview-list">' + branches.map((c, i) => '<article class="fl-overview-card' + (c.sum && c.sum.latestError ? ' has-errors' : '') + '" data-flow-detail-session="' + esc(c.rec.sid) + '">' +
          '<div class="fl-diff-session-label">' + i18nText('ui.branch5', { value: i + 1 }) + '</div>' + headOf(c, false, true) +
          (c.sum && c.sum.currentStep ? '<p class="fl-current-step">' + i18nText('ui.currentStep') + esc(c.sum.currentStep) + '</p>' : '') +
          (c.sum && c.sum.latestError ? '<p class="fl-detail-error">' + esc(c.sum.latestError) + '</p>' : '') +
          (c.sum && c.sum.strip.length ? '<div class="fl-overview-process"><span class="tb-sec-label">' + i18nText('ui.recentActivity') + '</span>' + zoomFlowHtml(c.sum) + '</div>' : '') +
          '<div class="fl-overview-conclusion"><span class="tb-sec-label">' + i18nText('ui.latestConclusion') + '</span><p>' + esc(c.sum && c.sum.unavailable ? i18nText('ui.sessionLogUnavailableRefreshAndRetryLater') + (c.sum.unavailableReason ? i18nText('format.unavailableReason', { unavailableReason: c.sum.unavailableReason }) : '') : c.sum && c.sum.conclusion ? oneLine(c.sum.conclusion.text, 260) : c.running ? i18nText('ui.stillRunningNoCompletedConclusionYet') : i18nText('ui.noCompletedConclusionYet')) + '</p></div>' +
          '<div class="fl-overview-actions"><button type="button" class="tb-btn tb-btn-sm" data-action="fzoom-open" data-sid="' + esc(c.rec.sid) + '">' + i18nText('ui.viewBranchHistory') + '</button>' +
          (c.sum && c.sum.conclusion ? conclusionSelector(c.rec.sid, c.sum.conclusion.seq, activeRound && activeRound.id) : '') + '</div></article>').join('') + '</div>')
      } else {
        if ((st.zoomScope === 'run' || inferredFleet || zoomView === 'detail') && branches.length) {
          // 精简/详细共用 Git diff 轮次网格；详细单元格用普通流镜泳道，精简只保留轮次摘要。
          const comparison = await buildZoomTurnCompare(branches)
          const widths = zoomView === 'detail'
            ? branches.map((c) => (c.sum && c.sum.hasSubagent) ? 'minmax(620px,680px)' : 'minmax(420px,480px)')
            : branches.map(() => 'minmax(220px,280px)')
          if (zoomView === 'map') {
            const nodeW = 244
            const nodeH = 126
            const colGap = 94
            const rowGap = 54
            const rootW = 190
            const rootY = 24
            const firstRowY = 156
            const nodePos = new Map()
            const nodeHtml = []
            const turnHtml = []
            const edges = []
            let canvasW = 760
            let canvasH = 520
            // 分支树导图（run 视角且有历史轮次）：每条会话一条竖列（分叉的新会话插到来源列右侧），
            // 历史的每个轮次一行；每节点一条父边——同列竖线 = 沿用继续，跨列斜线 = 分叉。
            // 覆盖全部轮次，不再只画最新一轮的分支（单分支继续/子组派生都在同一棵树上）。
            const runRounds = st.zoomScope === 'run' && activeRun && Array.isArray(activeRun.rounds) ? activeRun.rounds : []
            if (runRounds.length) {
              const MAP_CAP_ROUNDS = 8
              const MAP_CAP_LANES = 8
              const workRounds = runRounds.filter((r) => r && r.kind !== 'initial').slice(-MAP_CAP_ROUNDS)
              const laneOrder = [] // 会话竖列顺序：首现追加；分叉插到来源列右侧
              const laneTurn = new Map() // sid → 已分配的最近日志 turn（分叉会话含继承前缀）
              const latestNode = new Map() // sid → 最近一次出现的节点 id
              const titleIndex = new Map((Array.isArray(st.__zoomSessionIndex) ? st.__zoomSessionIndex : []).map((x) => [x.id, x.title]))
              const mapCards = []
              for (const round of workRounds) for (const s of round.sids) if (!mapCards.some((c) => c.rec.sid === s)) mapCards.push({ rec: { sid: s } })
              const mapCompare = await buildZoomTurnCompare(mapCards)
              // 第一遍：定列（laneOrder）与每节点的日志 turn——沿用 = 自身 turn+1；新分会话 = 来源当前 turn+1
              const nodeRows = []
              workRounds.forEach((round, rowIdx) => {
                const ri = runRounds.indexOf(round) // 历史轮次序号（含初始轮），与历史抽屉的「第 N 轮」一致
                const sources = round.sourceSids.length ? round.sourceSids : (ri > 0 ? runRounds[ri - 1].sids : [])
                const inserted = new Map()
                const rowNodes = []
                round.sids.forEach((sid, i) => {
                  const src = sources.includes(sid) ? sid : (sources.length ? sources[Math.min(i, sources.length - 1)] : null)
                  if (!laneOrder.includes(sid)) {
                    if (laneOrder.length >= MAP_CAP_LANES) return
                    if (src && laneOrder.includes(src)) {
                      const at = laneOrder.indexOf(src) + 1 + (inserted.get(src) || 0)
                      laneOrder.splice(at, 0, sid)
                      inserted.set(src, (inserted.get(src) || 0) + 1)
                    } else laneOrder.push(sid)
                  }
                  // A fork inherits earlier conversation turns. Topology row numbers
                  // are not log turn numbers: locate the actual submitted input.
                  const grouped = mapCompare.perSession.get(sid)
                  const prompt = String(round.prompt || '').replace(/\s+/g, ' ').trim()
                  const previous = laneTurn.get(sid) || 0
                  const candidates = grouped ? [...grouped.entries()].filter(([turn, value]) => turn > previous && prompt && value.input.some((input) => String(input).slice(0, 240).replace(/\s+/g, ' ').trim() === prompt)) : []
                  const distance = ([, value]) => Math.min(...value.items.filter((it) => it.role === 'user').map((it) => Math.abs(Number(it.time) - Number(round.at))))
                  candidates.sort((a, b) => distance(a) - distance(b))
                  const matched = candidates.length === 1 || (candidates.length > 1 && distance(candidates[0]) < distance(candidates[1])) ? candidates[0] : null
                  const turn = matched ? matched[0] : null
                  if (turn != null) laneTurn.set(sid, turn)
                  rowNodes.push({ sid, round, ri, rowIdx, src, turn })
                })
                nodeRows.push(rowNodes)
              })
              const treeLaneWidth = laneOrder.length * nodeW + Math.max(0, laneOrder.length - 1) * colGap
              canvasW = Math.max(760, treeLaneWidth + 220)
              const laneStartX = Math.round((canvasW - treeLaneWidth) / 2)
              const rootX = Math.round((canvasW - rootW) / 2)
              canvasH = Math.max(520, firstRowY + nodeRows.length * nodeH + Math.max(0, nodeRows.length - 1) * rowGap + 44)
              nodePos.set('root', { x: rootX, y: rootY, w: rootW, h: 84 })
              nodeHtml.push('<article class="fl-map-node fl-map-root" data-map-node="root" data-map-default-x="' + rootX + '" data-map-default-y="' + rootY + '" style="left:' + rootX + 'px;top:' + rootY + 'px;width:' + rootW + 'px"><button type="button" class="fl-map-select" data-map-select aria-pressed="false" aria-label="' + i18nText('ui.selectConcurrencyTask') + '">' + esc(oneLine((activeRun && activeRun.prompt) || i18nText('ui.currentConcurrency'), 28)) + '</button><span>' + esc(zoomTopology(activeRun)) + ' · ' + i18nText('ui.sessionS3', { length: laneOrder.length }) + '</span></article>')
              nodeRows.forEach((rowNodes2, rowIdx) => {
                if (!rowNodes2.length) return
                const ri = rowNodes2[0].ri
                const rowY = firstRowY + rowIdx * (nodeH + rowGap)
                turnHtml.push('<div class="fl-map-turn-label" style="left:' + Math.max(12, laneStartX - 86) + 'px;top:' + (rowY + Math.round(nodeH / 2) - 15) + 'px"><span>' + ri + '</span><strong>' + i18nText('ui.round3', { ri: ri }) + '</strong></div>')
                // 同一轮内先成节点、再统一连边：边的来源解析到「上一轮」的状态（分叉边从被分叉的那一轮连出），
                // 最后才更新 latestNode——避免同轮相邻节点互相串链。
                for (const n of rowNodes2) {
                  const lane = laneOrder.indexOf(n.sid)
                  const nodeId = 'r' + n.ri + '-' + n.sid
                  n.nodeId = nodeId
                  n.from = n.src && latestNode.has(n.src) ? latestNode.get(n.src) : 'root'
                  const x = laneStartX + lane * (nodeW + colGap)
                  const y = rowY
                  nodePos.set(nodeId, { x, y, w: nodeW, h: nodeH })
                  const grouped = mapCompare.perSession.get(n.sid)
                  const value = grouped ? grouped.get(n.turn) : null
                  const lastAi = value ? value.items.filter((it) => it.kind === 'msg' && it.role === 'ai' && !it.streaming).slice(-1)[0] : null
                  const branchSeq = lastAi ? (lastAi.finalSeq != null ? lastAi.finalSeq : lastAi.seq) : null
                  const result = oneLine((value && value.result) || i18nText('ui.noFullAnswerThisRoundYet'), 92)
                  const card = bySid.get(n.sid)
                  const title = titleIndex.get(n.sid) || (card && card.sum && card.sum.title) || ''
                  const label = title ? oneLine(title, 16) : i18nText('ui.session3', { value: lane + 1 })
                  nodeHtml.push('<article class="fl-map-node" data-map-node="' + nodeId + '" data-map-default-x="' + x + '" data-map-default-y="' + y + '" data-flow-detail-session="' + esc(n.sid) + '" style="left:' + x + 'px;top:' + y + 'px;width:' + nodeW + 'px">' +
                    '<header><button type="button" class="fl-map-select" data-map-select aria-pressed="false" aria-label="' + i18nText('ui.select') + esc(label) + i18nText('ui.round4', { ri: n.ri }) + '">' + esc(label) + '</button><span>' + i18nText('ui.round3', { ri: n.ri }) + '</span></header>' +
                    '<p>' + esc(result) + '</p>' +
                    (branchSeq == null ? '' : '<button type="button" class="fl-map-branch" data-flow-branch data-history="' + esc(activeRun.id) + '" data-round="' + esc(n.round.id) + '" data-turn="' + n.ri + '" data-seq="' + branchSeq + '" title="' + i18nText('ui.createNewSessionSUsingTheRoundAnswerOfAs', { label: label, ri: n.ri, targetBranchCount: targetBranchCount }) + '">' + i18nText('ui.fanOut1FromHere', { targetBranchCount: targetBranchCount }) + '</button>') +
                  '</article>')
                }
                for (const n of rowNodes2) {
                  if (!edges.some((e) => e.from === n.from && e.to === n.nodeId)) edges.push({ from: n.from, to: n.nodeId })
                  latestNode.set(n.sid, n.nodeId)
                }
              })
            } else {
            // 无并发历史（血缘树/推断并发）：保留按日志轮次 × 当前分支列的旧版布局
            const rows = comparison.rows
            const laneWidth = branches.length * nodeW + Math.max(0, branches.length - 1) * colGap
            canvasW = Math.max(760, laneWidth + 220)
            const laneStartX = Math.round((canvasW - laneWidth) / 2)
            const rootX = Math.round((canvasW - rootW) / 2)
            canvasH = Math.max(520, firstRowY + rows.length * nodeH + Math.max(0, rows.length - 1) * rowGap + 44)
            nodePos.set('root', { x: rootX, y: rootY, w: rootW, h: 84 })
            nodeHtml.push('<article class="fl-map-node fl-map-root" data-map-node="root" data-map-default-x="' + rootX + '" data-map-default-y="' + rootY + '" style="left:' + rootX + 'px;top:' + rootY + 'px;width:' + rootW + 'px"><button type="button" class="fl-map-select" data-map-select aria-pressed="false" aria-label="' + i18nText('ui.selectConcurrencyTask') + '">' + esc(oneLine((activeRun && activeRun.prompt) || i18nText('ui.currentConcurrency'), 28)) + '</button><span>' + esc(zoomTopology(activeRun)) + ' · ' + i18nText('ui.sessionS3', { length: branches.length }) + '</span></article>')
            for (let r = 0; r < rows.length; r++) {
              const row = rows[r]
              const displayTurn = row.turn === 0 ? 1 : row.turn
              const rowY = firstRowY + r * (nodeH + rowGap)
              turnHtml.push('<div class="fl-map-turn-label" style="left:' + Math.max(12, laneStartX - 86) + 'px;top:' + (rowY + Math.round(nodeH / 2) - 15) + 'px"><span>' + displayTurn + '</span><strong>' + i18nText('ui.round2', { displayTurn: displayTurn }) + '</strong></div>')
              for (let i = 0; i < branches.length; i++) {
                const value = row.values[i]
                if (!value) continue
                const nodeId = 't' + row.turn + '-s' + i
                const x = laneStartX + i * (nodeW + colGap)
                const y = rowY
                nodePos.set(nodeId, { x, y, w: nodeW, h: nodeH })
                const previous = r > 0 ? 't' + rows[r - 1].turn + '-s' + i : 'root'
                if (nodePos.has(previous)) edges.push({ from: previous, to: nodeId })
                const lastAi = value.items.filter((it) => it.kind === 'msg' && it.role === 'ai' && !it.streaming).slice(-1)[0]
                const branchSeq = lastAi ? (lastAi.finalSeq != null ? lastAi.finalSeq : lastAi.seq) : null
                const result = oneLine(value.result || i18nText('ui.noFullAnswerThisRoundYet'), 92)
                nodeHtml.push('<article class="fl-map-node" data-map-node="' + nodeId + '" data-map-default-x="' + x + '" data-map-default-y="' + y + '" data-flow-detail-session="' + esc(branches[i].rec.sid) + '" style="left:' + x + 'px;top:' + y + 'px;width:' + nodeW + 'px">' +
                  '<header><button type="button" class="fl-map-select" data-map-select aria-pressed="false" aria-label="' + i18nText('ui.selectBranchRound', { value: i + 1, displayTurn: displayTurn }) + '">' + i18nText('ui.branch5', { value: i + 1 }) + '</button><span>' + i18nText('ui.round2', { displayTurn: displayTurn }) + '</span></header>' +
                  '<p>' + esc(result) + '</p>' +
                  (branchSeq == null || !activeRun || !activeRound ? '' : '<button type="button" class="fl-map-branch" data-flow-branch data-history="' + esc(activeRun.id) + '" data-round="' + esc(activeRound.id) + '" data-turn="' + displayTurn + '" data-seq="' + branchSeq + '" title="' + i18nText('ui.createNewSessionSUsingTheRoundAnswerOfSession', { value: i + 1, displayTurn: displayTurn, targetBranchCount: targetBranchCount }) + '">' + i18nText('ui.fanOut1FromHere', { targetBranchCount: targetBranchCount }) + '</button>') +
                '</article>')
              }
            }
            }
            const connectorPath = (a, b, fromId, toId) => {
              const acx = a.x + a.w / 2, acy = a.y + a.h / 2
              const bcx = b.x + b.w / 2, bcy = b.y + b.h / 2
              const dx = bcx - acx, dy = bcy - acy
              const vertical = b.y >= a.y + a.h + 12 || a.y >= b.y + b.h + 12
              const x1 = vertical ? acx : (dx >= 0 ? a.x + a.w : a.x)
              const y1 = vertical ? (dy >= 0 ? a.y + a.h : a.y) : acy
              const x2 = vertical ? bcx : (dx >= 0 ? b.x : b.x + b.w)
              const y2 = vertical ? (dy >= 0 ? b.y : b.y + b.h) : bcy
              let blocked = false
              for (const [id, rect] of nodePos) {
                if (id === fromId || id === toId) continue
                const left = rect.x - 8, right = rect.x + rect.w + 8, top = rect.y - 8, bottom = rect.y + rect.h + 8
                for (let step = 1; step < 24; step++) {
                  const t = step / 24
                  const px = x1 + (x2 - x1) * t, py = y1 + (y2 - y1) * t
                  if (px >= left && px <= right && py >= top && py <= bottom) { blocked = true; break }
                }
                if (blocked) break
              }
              if (!blocked) return 'M ' + x1 + ' ' + y1 + ' L ' + x2 + ' ' + y2
              if (!vertical) {
                const mid = (x1 + x2) / 2
                return 'M ' + x1 + ' ' + y1 + ' H ' + mid + ' V ' + y2 + ' H ' + x2
              }
              const mid = (y1 + y2) / 2
              return 'M ' + x1 + ' ' + y1 + ' V ' + mid + ' H ' + x2 + ' V ' + y2
            }
            const lineHtml = edges.map((edge) => {
              const a = nodePos.get(edge.from), b = nodePos.get(edge.to)
              return '<path data-map-from="' + edge.from + '" data-map-to="' + edge.to + '" d="' + connectorPath(a, b, edge.from, edge.to) + '" />'
            }).join('')
            parts.push('<div class="fl-mindmap-wrap"><div class="fl-mindmap-help"><strong>' + i18nText('ui.graph') + '</strong><span>' + i18nText('ui.selectANodeToFocusItArrowKeysMoveBetween') + '</span>' +
              '<div class="fl-map-controls" role="toolbar" aria-label="' + i18nText('ui.graphViewport') + '">' +
                '<button type="button" data-map-fit="1">' + i18nText('ui.fitCanvas') + '</button><button type="button" data-map-center="1">' + i18nText('ui.focusSelection') + '</button><button type="button" data-map-reset="1">' + i18nText('ui.resetLayout') + '</button>' +
                '<span class="fl-map-zoom-controls"><button type="button" data-map-zoom="out" aria-label="' + i18nText('ui.zoomOutGraph') + '">−</button><button type="button" data-map-zoom="reset" title="' + i18nText('ui.resetTo100') + '"><output data-map-zoom-value aria-live="polite">100%</output></button><button type="button" data-map-zoom="in" aria-label="' + i18nText('ui.zoomInGraph') + '">+</button></span>' +
                '<span class="fl-map-pan-controls"><button type="button" data-map-pan="left" aria-label="' + i18nText('ui.panCanvasLeft') + '">←</button><button type="button" data-map-pan="up" aria-label="' + i18nText('ui.panCanvasUp') + '">↑</button><button type="button" data-map-pan="down" aria-label="' + i18nText('ui.panCanvasDown') + '">↓</button><button type="button" data-map-pan="right" aria-label="' + i18nText('ui.panCanvasRight') + '">→</button></span>' +
              '</div></div>' +
              '<div class="fl-mindmap-viewport" data-flow-mindmap="1" tabindex="0" role="region" aria-label="' + i18nText('ui.graphCanvasArrowKeysPan') + '" data-map-scope="' + esc((activeRun && activeRun.id) || 'current') + '"><div class="fl-mindmap-canvas" style="width:' + canvasW + 'px;height:' + canvasH + 'px"><svg class="fl-mindmap-edges" aria-hidden="true" width="' + canvasW + '" height="' + canvasH + '">' + lineHtml + '</svg>' + turnHtml.join('') + nodeHtml.join('') + '</div></div></div>')
          } else {
          parts.push('<div class="fl-zoom-diff-scroll"><div class="fl-zoom-diff-board" style="grid-template-columns:92px ' + widths.join(' ') + '">')
          parts.push('<div class="fl-diff-corner">' + i18nText('ui.rounds') + '</div>')
          for (const c of branches) {
            const branchIndex = branches.indexOf(c) + 1
            parts.push('<div class="fl-diff-session-head" data-action="fzoom-open" data-sid="' + esc(c.rec.sid) + '" role="button" tabindex="0" title="' + openTip + '"><div class="fl-diff-session-label">' + i18nText('ui.session2', { branchIndex: branchIndex }) + '</div>' + headOf(c, false) + '</div>')
          }
          if (st.flowDifferences && comparison.rows.every((row) => row.identical)) parts.push('<div class="tb-notice" style="grid-column:1 / -1">' + i18nText('ui.alignedRoundsHaveNoDifferencesSwitchToShowAllTo') + '</div>')
          for (const row of comparison.rows) {
            if (st.flowDifferences && row.identical) continue
            const displayTurn = row.turn === 0 ? 1 : row.turn
            const label = !row.aligned ? i18nText('ui.unalignedMissingSharedInputEvidence') : row.same ? i18nText('ui.flowIdentical') : row.values.some((v) => !v) ? i18nText('ui.flowMissing') : i18nText('ui.flowDiffers')
            const gutterCls = !row.aligned ? ' fl-diff-unaligned' : row.same ? ' fl-diff-same' : row.values.some((v) => !v) ? ' fl-diff-missing' : ' fl-diff-change'
            const dim = (name, value) => '<span class="fl-diff-dim fl-diff-dim-' + (value === '同' ? 'same' : value === '异' ? 'change' : 'missing') + '">' + name + ' ' + (diffLabels[value] || value) + '</span>'
            const roundFork = []
            for (let i = 0; i < branches.length; i++) {
              const value = row.values[i]
              const lastAi = value && value.items.filter((it) => it.kind === 'msg' && it.role === 'ai' && !it.streaming).slice(-1)[0]
              if (lastAi) roundFork.push({ sid: branches[i].rec.sid, seq: lastAi.finalSeq != null ? lastAi.finalSeq : lastAi.seq })
            }
            if (row.sharedInput) parts.push('<div class="fl-diff-shared-input" style="grid-column:1 / -1"><span class="tb-sec-label">' + i18nText('ui.sharedInputAligned') + '</span><p>' + esc(oneLine(row.sharedInput, 400)) + '</p></div>')
            parts.push('<div class="fl-diff-gutter' + gutterCls + '"><strong>' + i18nText('ui.round2', { displayTurn: displayTurn }) + '</strong><span>' + label + '</span>' +
              (row.aligned ? '<small>' + dim(i18nText('ui.input'), row.dims.input) + dim(i18nText('ui.flow2'), row.dims.flow) + dim(i18nText('ui.files'), row.dims.files) + dim(i18nText('ui.result'), row.dims.result) + '</small>' : '') +
              (roundFork.length < 2 || !activeRun || !activeRound ? '' : '<button type="button" class="fl-diff-round-fork" data-zoom-round-fork="1" data-history="' + esc(activeRun.id) + '" data-round="' + esc(activeRound.id) + '" data-turn="' + displayTurn + '" data-spec="' + esc(JSON.stringify(roundFork)) + '" title="' + i18nText('ui.createNewSessionSFromAllSessionsOfThisRound', { length: roundFork.length, targetBranchCount: targetBranchCount }) + '">' + i18nText('ui.wholeRound', { length: roundFork.length, targetBranchCount: targetBranchCount }) + '</button>') +
              '</div>')
            const baseline = row.values.find((v) => v) || null
            const baselineSig = baseline ? baseline.input + '\n' + baseline.tools + '\n' + baseline.files : ''
            for (let i = 0; i < branches.length; i++) {
              const c = branches[i]
              const value = row.values[i]
              const branchLabel = i18nText('ui.branch4', { value: i + 1 }) + oneLine((c.sum && c.sum.title) || c.rec.sid, 42)
              if (!value) {
                parts.push('<div class="fl-diff-cell fl-diff-cell-missing" data-branch-label="' + esc(branchLabel) + '"><span>− ' + i18nText('ui.thisConversationLacksThisRound') + '</span></div>')
                continue
              }
              const sig = value.input + '\n' + value.tools + '\n' + value.files
              const changed = row.aligned && !row.same && sig !== baselineSig
              const hasSubagent = value.items.some((it) => it.kind === 'call' && it.cat === 'subagent')
              const lastAi = value.items.filter((it) => it.kind === 'msg' && it.role === 'ai' && !it.streaming).slice(-1)[0]
              const branchSeq = lastAi ? (lastAi.finalSeq != null ? lastAi.finalSeq : lastAi.seq) : null
              let flowHtml
              if (zoomView === 'detail') {
                const detailState = { ...st, __flowBookmarks: st.__flowBookmarks, zoom: false, sid: c.rec.sid, home: c.rec.sid, crumbs: [], settings: false, expanded: null }
                const nodeRows = await renderFlowNodeRows(buildNodes(row.sharedInput ? value.items.filter((it) => it.role !== 'user') : value.items), detailState, null)
                flowHtml = '<div class="fl-turn-cell-flow ' + (hasSubagent ? 'fl-flow-three' : 'fl-flow-two') + '">' + nodeRows.join('') + '</div>'
              } else {
                const user = value.items.filter((it) => it.kind === 'msg' && it.role === 'user').slice(-1)[0]
                const aiLast = value.items.filter((it) => it.kind === 'msg' && it.role === 'ai').slice(-1)[0]
                const tools = value.items.filter((it) => it.kind === 'call').map((it) => it.name)
                flowHtml = '<div class="fl-compact-diff">' +
                  (user ? '<div><b>▲</b><span>' + esc(oneLine(user.preview || user.full || '', 72)) + '</span></div>' : '') +
                  (tools.length ? '<div><b>◇</b><span>' + esc([...new Set(tools)].join(' → ')) + '</span></div>' : '<div><b>◇</b><span>' + i18nText('ui.noToolCalls') + '</span></div>') +
                  (aiLast ? '<div><b>◆</b><span>' + esc(oneLine(aiLast.preview || aiLast.full || '', 82)) + '</span></div>' : '') +
                '</div>'
              }
              parts.push('<div class="fl-diff-cell' + (!row.aligned ? ' fl-diff-cell-unaligned' : row.same ? ' fl-diff-cell-same' : changed ? ' fl-diff-cell-change' : ' fl-diff-cell-base') + '" data-branch-label="' + esc(branchLabel) + '" data-flow-detail-session="' + esc(c.rec.sid) + '">' +
                '<div class="fl-diff-cell-head"><span class="fl-diff-mark">' + (row.same ? ' ' : changed ? '+' : '±') + '</span>' +
                  '<span>' + (!row.aligned ? i18nText('ui.unaligned') : row.same ? i18nText('ui.identicalThisRound') : changed ? i18nText('ui.differsFromBaseline') : i18nText('ui.baseline')) + '</span>' +
                  '<span class="fl-comparison-status">' + (value.items.some((it) => it.kind === 'call' ? it.status === 'error' : it.failed || it.interrupted) ? i18nText('ui.hasFailuresOrInterruptions') : value.items.some((it) => it.kind === 'call' ? it.status === 'pending' : it.streaming) ? i18nText('ui.stillRunning') : i18nText('ui.resultRecorded')) + '</span>' +
                  (lastAi && !lastAi.failed && !lastAi.interrupted ? conclusionSelector(c.rec.sid, lastAi.seq, activeRound && activeRound.id) : '') +
                  (branchSeq == null || !activeRun || !activeRound ? '' : '<button type="button" class="fl-diff-branch" data-flow-branch data-history="' + esc(activeRun.id) + '" data-round="' + esc(activeRound.id) + '" data-turn="' + displayTurn + '" data-seq="' + branchSeq + '" title="' + i18nText('ui.createNewSessionSUsingTheRoundAnswerOfSession', { value: i + 1, displayTurn: displayTurn, targetBranchCount: targetBranchCount }) + '">' + i18nText('ui.sessionFanOut1FromRound', { value: i + 1, displayTurn: displayTurn, targetBranchCount: targetBranchCount }) + '</button>') +
                '</div>' + flowHtml + '</div>')
            }
          }
          parts.push('</div></div>')
          }
        } else {
        parts.push('<div class="fl-zoom-tree">')
        // 根节点：tree=面板所属会话卡（可进入/可带入）；live=虚拟并发根（纯标识，不可点）
        if (rootC) {
          parts.push('<div class="fl-zoom-card fl-zoom-rootcard' + (rootC.running ? ' fl-live' : '') + '" data-action="fzoom-open" data-sid="' + esc(rootC.rec.sid) + '" role="button" tabindex="0" title="' + openTip + '">' + headOf(rootC, true) + '</div>')
        } else {
          parts.push('<div class="fl-zoom-rootcard fl-zoom-rootcard-virtual"><span class="fl-zoom-title">⚡ ' + esc(activeRun && activeRun.prompt ? oneLine(activeRun.prompt, 54) : inferredFleetPrompt ? oneLine(inferredFleetPrompt, 54) : i18nText('ui.thisConcurrency')) + ' · ' + i18nText('ui.sessionS2', { total: total }) + '</span></div>')
        }
        if (!branches.length) {
          parts.push('<div class="tb-notice">' + i18nText('ui.noBranchSessionsYetStartTogetherWithStartTogetherIn') + '</div>')
        } else {
          parts.push('<div class="fl-zoom-trunk"></div>')
          parts.push('<div class="fl-zoom-branches">' + branches.map((c) => {
            const flowHtml = c.sum && c.sum.strip.length
              ? zoomFlowHtml(c.sum)
              : '<div class="fl-zoom-flow"><div class="fl-zoom-step"><span class="fl-zoom-more">' + i18nText('ui.noEventsYet') + '</span></div></div>'
            return '<div class="fl-zoom-branch" data-action="fzoom-open" data-sid="' + esc(c.rec.sid) + '" role="button" tabindex="0" title="' + openTip + '">' +
              '<div class="fl-zoom-card fl-zoom-branch-head' + (c.running ? ' fl-live' : '') + '">' + headOf(c, false) + '</div>' +
              flowHtml +
            '</div>'
          }).join('') + '</div>')
          if (total > shownCards.length) parts.push('<div class="tb-notice">' + i18nText('ui.showingFirstBranchesSessionSInTotal', { length: shownCards.length, total: total }) + '</div>')
        }
        parts.push('</div>')
        }
      }
      parts.push('</div>')
      if (nearFlow && st.expanded != null) {
        const target = nearFlow.items.find((it) => it.seq === st.expanded && (it.kind === 'call' || it.kind === 'msg'))
        if (target) parts.push(target.kind === 'call' ? detailRail(target, st.freshSeq === target.seq, st.presentationRules, st) : msgRail(target, st.freshSeq === target.seq, st))
      }
      delete st.freshSeq
      delete st.freshSettings
      parts.push('</div>')
      return parts.join('')
    }

    const render = async (st, sid, live) => {
      if (st.replaySeq != null && st.replaySessionId && st.replaySessionId !== sid) { st.replaySeq = null; st.replaySessionId = '' }
      if (st.zoom && st.replaySeq == null) return renderZoom(st, sid, live)
      if (st.replaySeq != null) st.zoom = false
      const r = await readLog(sid)
      const replaying = st.replaySeq != null
      const events = replayEventsOf(r.events || [], st)
      if (replaying) live = null
      // 活跃度：日志条数较上轮渲染增长 = 会话正在工作（用于助手卡流光；静止会话/他人会话不误亮）
      const prevCount = growth[sid]
      const active = prevCount != null && (r.count || 0) > prevCount
      growth[sid] = r.count || 0
      await loadManifestTools()
      // 事件窗在途 attempt（live 叠加层）= 会话正在生成的最直接信号
      const overlayLive = Boolean(live && Array.isArray(live.attempts) && live.attempts.some((a) => a && a.attemptId != null))
      const items = projectFlowItems(sid, r, live, st.replaySeq)
      indexAuditHistory(items)
      const nodes = buildNodes(items)
      // 会话仍在运行且最新事件是一条助手消息 → 该助手卡持续流光；日志增长作为 sessions 服务缺失时的兜底。
      const lastIt = items.length ? items[items.length - 1] : null
      let sessionLive = false
      let hasAgentStatus = false
      try {
        const agentsSvc = ctx.get('agents')
        if (agentsSvc && !replaying) {
          hasAgentStatus = true
          const agent = agentsSvc.get(sid)
          sessionLive = !!(agent && agent.status === 'running')
        }
      } catch (e) {}
      // provider/配额等请求错误有时先把 agent 置 idle，step/end / turn/end 尚未进入本次日志快照。
      // agent 状态是权威终态：强制结算残留流式草稿，避免“正在生成”和客户端计时无限增长。
      // 例外：事件窗在途 attempt（live 叠加层）就是当前进行中的最直接证据——窗口说在生成，
      // 就不按 agent idle 强制结算（跨会话查看/agents 不认识该会话时尤为重要）。
      if (hasAgentStatus && !sessionLive && !overlayLive) {
        const tail = r.events && r.events.length ? r.events[r.events.length - 1] : null
        const settledAt = tail && Number.isFinite(Number(tail.time)) ? Number(tail.time) : null
        for (const it of items) {
          if (it.kind !== 'msg' || it.role !== 'ai' || !it.streaming) continue
          it.streaming = false
          it.interrupted = true
          it.runDur = Math.max(0, (settledAt != null ? settledAt : it.runStart) - it.runStart)
          it.preview = (it.full ? oneLine(it.full, 100) + ' ' : '') + i18nText('ui.generationFailedOrWasInterrupted')
        }
      }
      const liveAiSeq = !replaying && (overlayLive || (hasAgentStatus ? sessionLive : active)) && lastIt && lastIt.kind === 'msg' && lastIt.role === 'ai' && !lastIt.interrupted ? lastIt.seq : null
      const PAGE = 60
      const limit = Number.isFinite(Number(st.limit)) ? Math.max(PAGE, Math.floor(Number(st.limit) / PAGE) * PAGE) : PAGE
      st.limit = limit
      const selection = selectFlowNodes(nodes, st, limit)
      const shown = selection.shown
      const hasOlder = selection.hasOlder
      const parts = []
      parts.push('<div class="jr-tabpanel tb-root tb-pane" data-flow data-flow-replay-active="' + (replaying ? '1' : '0') + '" data-flow-scope="' + esc(sid) + '" data-flow-has-older="' + (hasOlder ? '1' : '0') + '" data-flow-visible="' + shown.length + '" data-flow-total="' + nodes.length + '" data-autorefresh="' + (replaying ? '0' : flowAutorefreshOf(st)) + '" data-tab-badge="' + (st.live && !replaying ? String(nodes.length) : '') + '">')
      // 固定头
      parts.push('<div class="tb-pane-head">')
      // 钻取态：查看的不是面板所属会话 → 头部给「← 返回」+ 层级标注（crumbs 栈深度）
      const drilled = !!((st.home && sid !== st.home) || (Array.isArray(st.crumbs) && st.crumbs.length))
      const breadcrumbs = st.crumbs.length ? st.crumbs : drilled && st.home ? [{ sid: st.home, label: i18nText('ui.currentSession') }] : []
      const firstUser = items.find((it) => it.kind === 'msg' && it.role === 'user')
      const sessionTitle = oneLine((!replaying && r.header && (r.header.title || r.header.name)) || (firstUser && firstUser.preview) || (drilled ? i18nText('ui.subagentHistory') : i18nText('ui.sessionHistory')), 64)
      const pendingTools = items.filter((it) => it.kind === 'call' && it.status === 'pending').length
      const errors = items.filter((it) => it.kind === 'call' ? it.status === 'error' : it.failed || (it.interrupted && it.failCode)).length
      const running = overlayLive || sessionLive || pendingTools > 0
      const executionStatus = (replaying ? i18nText('ui.readOnlyReplaySeq', { replaySeq: st.replaySeq }) : running ? i18nText('ui.running2') + (pendingTools ? i18nText('ui.toolS', { pendingTools: pendingTools }) : '') : i18nText('ui.noRunningTask')) + (errors ? i18nText('ui.failed7', { errors: errors }) : '')
      const help = [
        i18nText('ui.theMiddleColumnIsTheUserAssistantMainLineThe'),
        i18nText('ui.clickACardToSeeItsFullContent'),
        i18nText('ui.hoverAnAssistantCardToCreateAHarnessBranchFrom'),
        i18nText('ui.theCanvasSupportsDragSelectionByDefaultClickingBlankSpace'),
        i18nText('ui.panelSizeAndFullscreenAreControlledByTheHarnessSidebar'),
        i18nText('ui.clickASubagentCardToViewItsHistoryWhenSwitch'),
        i18nText('ui.scrollingToTheTopAutoLoads60EarlierNodesEach'),
      ].join('\n')
      parts.push('<div class="tb-row fl-context-bar"><nav class="fl-breadcrumbs" aria-label="' + i18nText('ui.observationScope') + '">' +
        (replaying ? '' : breadcrumbs.map((crumb, index) => '<button type="button" class="tb-chip" data-action="fback" data-depth="' + index + '" title="' + i18nText('ui.backTo') + esc(crumb.label || i18nText('ui.parentSession2')) + '">' + esc(index === 0 ? (crumb.zoom ? i18nText('ui.concurrencyTask') : i18nText('ui.currentSession')) : (crumb.label || i18nText('ui.parentSubagent'))) + '</button><span aria-hidden="true">/</span>').join('')) +
        '<span aria-current="page">' + (drilled ? i18nText('ui.subagent') : i18nText('ui.currentSession')) + '</span></nav>' +
        '<span class="fl-execution-status' + (errors ? ' has-errors' : '') + '">' + executionStatus + '</span>' + (replaying ? '' : syncStatusHtml(st)) + '</div>')
      parts.push('<div class="tb-row fl-toolbar"><span class="fl-session-title">' + esc(sessionTitle) + '</span>' +
        (flowPreferencesOf(st).zoomEnabled && !replaying ? '<button type="button" class="tb-btn tb-btn-sm" data-action="fzoom">' + i18nText('ui.concurrencyTask') + '</button>' : '') +
        '<button type="button" class="tb-btn tb-btn-sm" data-flow-bookmarks="1">' + i18nText('ui.bookmark') + '</button><button type="button" class="tb-btn tb-btn-sm" data-flow-export="1">' + i18nText('ui.export') + '</button>' +
        toolbarMoreHtml(st, help, 'Session ' + sid + ' · ' + i18nText('ui.eventsNodes', { length: items.length, length2: nodes.length })) + '</div>')
      parts.push(queryToolbarHtml(st, selection, r.events || []))
      if (errors) parts.push('<button type="button" class="fl-attention tb-chip" data-action="ffilter" data-status="failed">' + i18nText('ui.needsAttentionFailed', { errors: errors }) + '</button>')
      if (st.flowNotice) parts.push('<div class="tb-notice fl-unavailable" role="status">' + esc(st.flowNotice) + '</div>')
      parts.push('</div>')
      // 流程体：tb-pane-body 为 column-reverse——这里以「视觉最新在底」渲染：DOM 先放最新节点，滚动条默认贴底
      parts.push('<div class="tb-pane-body">')
      if (!shown.length) {
        parts.push('<div class="tb-notice">' + (r.unavailable ? i18nText('ui.sessionLogUnavailable') + '<button type="button" class="tb-btn tb-btn-sm" data-action="refresh">' + i18nText('ui.retry') + '</button>' : selection.filtered ? i18nText('ui.noMatchingNodesClearFiltersOrSwitchToSearchingThe') : replaying ? i18nText('ui.noNodesToDisplayAtThisPointInTime') : i18nText('ui.thisSessionHasNoEventsYet')) + '</div>')
      } else {
        const rows = await renderFlowNodeRows(shown, st, liveAiSeq)
        parts.push(rows.reverse().join(''))
        if (hasOlder) parts.push('<div class="tb-notice fl-older" data-flow-older-hint>' +
          i18nText('ui.showingTheLatestNodesScrollUpToLoadEarlierEvent', { length: shown.length, value: Math.min(PAGE, nodes.length - shown.length) }) +
        '</div>')
      }
      parts.push('</div>')
      // 详情右侧浮层：展开状态且目标仍在可视事件集内时渲染（工具调用→传入/返回；消息→完整内容）
      if (st.expanded != null) {
        const target = items.find((it) => it.seq === st.expanded && (it.kind === 'call' || it.kind === 'msg'))
        if (target) parts.push(target.kind === 'call' ? detailRail(target, st.freshSeq === target.seq, st.presentationRules, st) : msgRail(target, st.freshSeq === target.seq, st))
      }
      delete st.freshSeq // 一次性动画标记，不残留进 state
      delete st.freshSettings
      parts.push('</div>')
      return parts.join('')
    }

    const handler = async ({ action, fields, state, session, live }) => {
      if (!sq) return { ok: false, error: i18nText('ui.sessionqueryServiceUnavailable'), html: '' }
      const st = (state && typeof state === 'object' && state) ? state : { live: true, follow: true, limit: 60, sid: null, home: null, expanded: null, crumbs: [] }
      const wireState = () => {
        for (const key of ['__flowPreferences', '__flowBookmarks', '__flowAuditRules', '__zoomSessionIndex', '__archivedSessionIds']) {
          try { delete st[key] } catch (e) {}
        }
        return st
      }
      const flowPreferences = normalizeFlowPreferences(fields && fields.__flowPreferences)
      try { Object.defineProperty(st, '__flowPreferences', { value: flowPreferences, configurable: true }) } catch (e) {}
      st.flowSearch = typeof st.flowSearch === 'string' ? st.flowSearch.slice(0, 500) : ''
      st.flowSearchScope = st.flowSearchScope === 'all' ? 'all' : 'loaded'
      st.flowRole = ['all', 'user', 'ai', 'inject', 'call'].includes(st.flowRole) ? st.flowRole : 'all'
      st.flowStatus = ['all', 'running', 'failed', 'audit'].includes(st.flowStatus) ? st.flowStatus : 'all'
      st.flowDifferences = st.flowDifferences === true
      st.replaySeq = st.replaySeq != null && Number.isFinite(Number(st.replaySeq)) && Number(st.replaySeq) >= 0 ? Number(st.replaySeq) : null
      let auditRules
      try { auditRules = TOOLBOX_RUNTIME.flowAuditRules(fields && fields.__flowAuditRules) }
      catch (e) { auditRules = TOOLBOX_RUNTIME.flowAuditRules() }
      Object.defineProperty(st, '__flowAuditRules', { value: auditRules.filter(rule => rule.enabled), configurable: true })
      let bookmarks = []
      try { const parsed = JSON.parse(fields && fields.__flowBookmarks || '[]'); if (Array.isArray(parsed)) bookmarks = parsed.slice(0, 1000) } catch (e) {}
      try { Object.defineProperty(st, '__flowBookmarks', { value: bookmarks, configurable: true }) } catch (e) {}
      // 显示规则设置已迁到官方插件详情页；旧版本遗留的侧栏打开态在升级后直接收起。
      st.settings = false
      if (typeof st.follow !== 'boolean') st.follow = true
      if (!Number.isFinite(Number(st.limit)) || Number(st.limit) < 60) st.limit = 60
      if (typeof st.expanded !== 'number' && st.expanded != null) st.expanded = null
      if (!Array.isArray(st.crumbs)) st.crumbs = []
      if (typeof st.zoom !== 'boolean') st.zoom = false
      if (st.zoomScope !== 'tree' && st.zoomScope !== 'run') st.zoomScope = 'tree'
      if (st.zoomView !== 'compact' && st.zoomView !== 'detail' && st.zoomView !== 'map') st.zoomView = flowPreferences.defaultZoomView
      if (typeof st.zoomFocusSid !== 'string') st.zoomFocusSid = ''
      if (typeof st.zoomLastFocusSid !== 'string') st.zoomLastFocusSid = ''
      if (st.zoomMode !== 'panorama' && st.zoomMode !== 'near') st.zoomMode = st.zoomFocusSid ? 'near' : 'panorama'
      if (typeof st.zoomComposerOpen !== 'boolean') st.zoomComposerOpen = false
      // 近观开工台「沿用当前会话」：开启后 1→N 时当前会话作为分支 1 直接继续，只新建 N−1 个分支
      if (typeof st.zoomReuse !== 'boolean') st.zoomReuse = false
      if (typeof st.zoomHistoryOpen !== 'boolean') st.zoomHistoryOpen = false
      if (!Array.isArray(st.zoomExpandedHistories)) st.zoomExpandedHistories = []
      if (!Array.isArray(st.zoomRuns)) st.zoomRuns = []
      st.zoomRuns = normalizeZoomRuns(st.zoomRuns)
      let archivedSessionIds = []
      if (fields && typeof fields.__flowArchivedSessionIds === 'string' && fields.__flowArchivedSessionIds) {
        try {
          const rawArchived = JSON.parse(fields.__flowArchivedSessionIds)
          if (Array.isArray(rawArchived)) archivedSessionIds = rawArchived.slice(0, 1000).filter((id) => typeof id === 'string' && /^[\w-]{1,100}$/.test(id))
        } catch (e) {}
      }
      const archivedSessionSet = new Set(archivedSessionIds)
      try { Object.defineProperty(st, '__archivedSessionIds', { value: archivedSessionSet, configurable: true }) } catch (e) {}
      if (archivedSessionSet.size) {
        st.zoomRuns = st.zoomRuns.map((run) => {
          const rounds = run.rounds.map((round) => {
            const keep = round.sids.map((sid, i) => ({ sid, i })).filter((item) => !archivedSessionSet.has(item.sid))
            return {
              ...round,
              sourceSids: round.sourceSids.filter((sid) => !archivedSessionSet.has(sid)),
              sids: keep.map((item) => item.sid),
              routes: keep.map((item) => round.routes[item.i] || ''),
              efforts: keep.map((item) => round.efforts[item.i] || ''),
            }
          }).filter((round) => round.sids.length)
          const latest = rounds[rounds.length - 1]
          return latest ? { ...run, rounds, sids: latest.sids, routes: latest.routes, efforts: latest.efforts } : null
        }).filter(Boolean)
      }
      // Client 会话索引只服务本次渲染，不进入返回 state / localStorage。严格裁剪字段与长度。
      let zoomSessionIndex = []
      if (fields && typeof fields.__flowSessionIndex === 'string' && fields.__flowSessionIndex) {
        try {
          const rawIndex = JSON.parse(fields.__flowSessionIndex)
          if (Array.isArray(rawIndex)) zoomSessionIndex = rawIndex.slice(0, 200).map((x) => ({
            id: x && typeof x.id === 'string' && /^[\w-]{1,100}$/.test(x.id) ? x.id : '',
            title: x && typeof x.title === 'string' ? x.title.slice(0, 160) : '',
            cwd: x && typeof x.cwd === 'string' ? x.cwd.slice(0, 260) : '',
          })).filter((x) => x.id && x.title && !archivedSessionSet.has(x.id))
        } catch (e) {}
      }
      try { Object.defineProperty(st, '__zoomSessionIndex', { value: zoomSessionIndex, configurable: true }) } catch (e) {}
      if (typeof st.zoomRunId !== 'string') st.zoomRunId = ''
      if (typeof st.zoomRoundId !== 'string') st.zoomRoundId = ''
      // Client localStorage 是跨 Session/Tab 重挂的批次日志来源；每次请求注入，Host 只消费校验后的紧凑副本。
      if (fields && typeof fields.__flowZoomLog === 'string' && fields.__flowZoomLog) {
        try {
          const saved = JSON.parse(fields.__flowZoomLog)
          st.zoomRuns = normalizeZoomRuns(saved && saved.runs)
          st.zoomRunId = saved && typeof saved.activeId === 'string' ? saved.activeId : st.zoomRunId
          st.zoomRoundId = saved && typeof saved.roundId === 'string' ? saved.roundId : st.zoomRoundId
          if (saved && typeof saved.open === 'boolean') st.zoom = saved.open
          if (saved && (saved.scope === 'run' || saved.scope === 'tree')) st.zoomScope = saved.scope
          if (saved && (saved.view === 'compact' || saved.view === 'detail' || saved.view === 'map')) st.zoomView = saved.view
          if (saved && typeof saved.focusSid === 'string') st.zoomFocusSid = saved.focusSid
          if (saved && typeof saved.lastFocusSid === 'string') st.zoomLastFocusSid = saved.lastFocusSid
          if (saved && (saved.mode === 'panorama' || saved.mode === 'near')) st.zoomMode = saved.mode
        } catch (e) {}
      }
      if (!flowPreferences.zoomEnabled) {
        st.zoom = false
        st.zoomComposerOpen = false
        if (typeof action === 'string' && action.indexOf('fzoom') === 0) action = ''
      }
      if (!st.zoomRuns.some((x) => x.id === st.zoomRunId)) st.zoomRunId = st.zoomRuns.length ? st.zoomRuns[st.zoomRuns.length - 1].id : ''
      if (st.zoomScope === 'run' && session && st.zoomBoundSessionId !== session) {
        const selected = st.zoomRuns.find((x) => x.id === st.zoomRunId)
        const selectedRound = selected && (selected.rounds.find((x) => x.id === st.zoomRoundId) || selected.rounds[selected.rounds.length - 1])
        // 大流镜主动近观分支并跟随 Harness 时，只是镜头移到了该分支；不能因为 Session
        // 随之变化就重新绑定到另一条（可能只有一个成员的）较新历史，否则切回全景只剩一张卡。
        const internalFocusNavigation = st.zoomFocusSid === session && selectedRound
          && (selectedRound.sids.includes(session) || selectedRound.sourceSids.includes(session))
        if (!internalFocusNavigation) {
          const latest = latestZoomRunForSession(st.zoomRuns, session)
          if (latest) { st.zoomRunId = latest.run.id; st.zoomRoundId = latest.round.id }
          // Harness 手动切换/面板重挂时，近观继续保持该模式，但目标必须换成当前 Session；
          // 不允许 localStorage 中旧批次的 focusSid 把视图带到另一个空白输出会话。
          st.sid = session
          st.zoomFocusSid = session
          st.zoomLastFocusSid = session
        }
        st.zoomBoundSessionId = session
      }
      const selectedHistory = st.zoomRuns.find((x) => x.id === st.zoomRunId)
      if (selectedHistory && !selectedHistory.rounds.some((x) => x.id === st.zoomRoundId)) st.zoomRoundId = selectedHistory.rounds[selectedHistory.rounds.length - 1].id
      st.zoomExpandedHistories = st.zoomExpandedHistories.filter((id) => typeof id === 'string' && st.zoomRuns.some((run) => run.id === id))
      // 模型分支（路由 + 思考强度；空值跟随当前/模型默认；2–4 条，左→右对应看板分支列）
      if (!Array.isArray(st.zoomLanes) || st.zoomLanes.length < 2) st.zoomLanes = Array(flowPreferences.defaultBranchCount).fill('')
      st.zoomLanes = st.zoomLanes.slice(0, 4).map((v) => (typeof v === 'string' ? v : ''))
      if (!Array.isArray(st.zoomEfforts)) st.zoomEfforts = []
      st.zoomEfforts = st.zoomLanes.map((_, i) => (typeof st.zoomEfforts[i] === 'string' ? st.zoomEfforts[i] : ''))
      if (fields && Object.prototype.hasOwnProperty.call(fields, '__flowPresentationRules')) {
        st.presentationRules = normalizePresentationRules(fields.__flowPresentationRules)
      } else if (!Array.isArray(st.presentationRules)) st.presentationRules = normalizePresentationRules(DEFAULT_PRESENTATION_RULES)
      const el = fields && fields.__el ? fields.__el : {}
      // home=面板所属会话（钻取不改变归属）；sid=当前查看的会话（默认=home）。
      // 跟随模式下 Harness 已经把当前 session 切到 st.sid，但 crumbs 表明这仍是
      // 从父流镜钻取进来的链；此时必须保留原 home，才能继续渲染“← 返回”。
      const carriedFollow = st.follow === true && st.home && session && st.sid === session
        && (st.crumbs.length > 0 || (st.zoom && st.zoomFocusSid === session))
      const home = carriedFollow ? st.home : (session || st.home || st.sid)
      if (!home) return { ok: true, html: '<div class="jr-tabpanel tb-root"><div class="tb-notice">' + i18nText('ui.currentSessionNotFound') + '</div></div>', state: wireState() }
      st.home = home
      if (!st.sid) st.sid = home
      let navigateSession = null
      let flowContext = null
      let zoomRelay = null
      // live 叠加层归一：只接受属于当前查看会话的窗快照（钻取到子会话时忽略）；
      // attempts = 在途 attempt；settled = 最近结算 attempt 的 firstSeq（UI 连续性）。
      const liveOverlay = live && typeof live === 'object' && typeof live.sessionId === 'string' && live.sessionId === st.sid
        ? {
          sessionId: live.sessionId,
          revision: typeof live.revision === 'number' ? live.revision : 0,
          attempts: Array.isArray(live.attempts) ? live.attempts.slice(-8) : [],
          settled: Array.isArray(live.settled) ? live.settled.slice(-8) : [],
        }
        : null
      if (action === 'fsearch' || action === 'ffilter') {
        st.flowSearch = typeof fields.flowSearch === 'string' ? fields.flowSearch.slice(0, 500) : st.flowSearch
        st.flowSearchScope = fields.flowSearchScope === 'all' ? 'all' : fields.flowSearchScope === 'loaded' ? 'loaded' : st.flowSearchScope
        if (['all', 'user', 'ai', 'inject', 'call'].includes(fields.flowRole)) st.flowRole = fields.flowRole
        if (['all', 'running', 'failed', 'audit'].includes(fields.flowStatus)) st.flowStatus = fields.flowStatus
        if (el.status === 'failed') { st.flowStatus = 'failed'; st.flowSearchScope = 'all' }
        st.expanded = null
      } else if (action === 'fsearch-clear') {
        st.flowSearch = ''; st.flowRole = 'all'; st.flowStatus = 'all'; st.expanded = null
      } else if (action === 'fdifferences') st.flowDifferences = !st.flowDifferences
      else if (action === 'freplay' || action === 'freplay-live') {
        if (action === 'freplay-live') { st.replaySeq = null; st.replaySessionId = '' }
        else {
          const log = await readLog(st.sid)
          const seqs = (log.events || []).map((e) => Number(e.seq)).filter(Number.isFinite).sort((a, b) => a - b)
          const max = seqs.length ? seqs[seqs.length - 1] : 0
          const value = Number(fields.flowReplaySeq)
          let target = Number.isFinite(value) ? value : st.replaySeq == null ? max : st.replaySeq
          if (Number(el.step) < 0) target = seqs.filter((seq) => seq < target).pop() || 0
          if (Number(el.step) > 0) target = seqs.find((seq) => seq > target) || max
          st.replaySeq = Math.max(0, Math.min(max, target)); st.replaySessionId = st.sid; st.zoom = false
        }
        st.expanded = null
      } else if (action === 'fbookmark-jump') {
        const targetSid = typeof el.sid === 'string' && /^[\w-]{1,100}$/.test(el.sid) ? el.sid : ''
        const seq = Number(el.seq)
        let log = { events: [] }
        try { if (targetSid && !st.__archivedSessionIds.has(targetSid)) log = await readLog(targetSid) } catch (e) {}
        const target = parseItems(log.events || []).find((it) => it.seq === seq && it.kind === el.kind)
        if (!target) st.flowNotice = i18nText('ui.thisBookmarkedNodeIsNoLongerAvailableTheSessionMay')
        else {
          st.sid = targetSid; st.zoom = false; st.replaySeq = null; st.expanded = seq; st.freshSeq = seq
          st.flowSearch = ''; st.flowRole = 'all'; st.flowStatus = 'all'; st.flowNotice = ''
          const nodes = buildNodes(parseItems(log.events || []))
          const at = nodes.findIndex((n) => n.t === 'msg' ? n.it === target || n.it.seq === seq : n.calls.some((c) => c.seq === seq))
          st.limit = Math.max(60, Math.ceil((nodes.length - at) / 60) * 60)
        }
      } else if (action === 'toggle-live') st.live = !st.live
      else if (action === 'toggle-follow') st.follow = !st.follow
      else if (action === 'fzoom') {
        st.zoom = !st.zoom
        if (st.zoom) {
          const latest = latestZoomRunForSession(st.zoomRuns, session || st.sid)
          if (latest) {
            st.zoomScope = 'run'; st.zoomRunId = latest.run.id; st.zoomRoundId = latest.round.id; st.zoomFocusSid = ''
          } else st.zoomScope = 'tree'
          st.zoomBoundSessionId = session || st.sid || ''
          // 进入大流镜时的默认观察尺度交由 renderZoom 按全景卡数选择（多卡→全景；单卡→近观），消费即删。
          st.zoomAutoMode = true
        }
        st.expanded = null
        st.settings = false
      }
      else if (action === 'fzoom-scope') {
        st.zoomScope = el.scope === 'run' ? 'run' : 'tree'
        if (st.zoomScope === 'run') {
          const latest = latestZoomRunForSession(st.zoomRuns, session || st.sid)
          if (latest) { st.zoomRunId = latest.run.id; st.zoomRoundId = latest.round.id; st.zoomFocusSid = '' }
          st.zoomBoundSessionId = session || st.sid || ''
        }
      }
      else if (action === 'fzoom-view') {
        st.zoomView = el.view === 'detail' ? 'detail' : el.view === 'map' ? 'map' : 'compact'
      }
      else if (action === 'fzoom-composer-close') st.zoomComposerOpen = false
      else if (action === 'fzoom-composer') st.zoomComposerOpen = !st.zoomComposerOpen
      else if (action === 'fzoom-reuse') st.zoomReuse = !st.zoomReuse
      else if (action === 'fzoom-history') st.zoomHistoryOpen = !st.zoomHistoryOpen
      else if (action === 'fzoom-history-toggle' && typeof el.run === 'string' && st.zoomRuns.some((run) => run.id === el.run)) {
        st.zoomExpandedHistories = st.zoomExpandedHistories.includes(el.run)
          ? st.zoomExpandedHistories.filter((id) => id !== el.run)
          : [...st.zoomExpandedHistories, el.run]
      }
      else if (action === 'fzoom-focus-back') { st.zoomMode = 'panorama'; st.zoomMotion = 'overview' }
      else if (action === 'fzoom-focus-current') {
        const run = st.zoomRuns.find((x) => x.id === st.zoomRunId) || st.zoomRuns[st.zoomRuns.length - 1]
        const round = run && (run.rounds.find((x) => x.id === st.zoomRoundId) || run.rounds[run.rounds.length - 1])
        const remembered = typeof st.zoomLastFocusSid === 'string' ? st.zoomLastFocusSid : ''
        const selected = typeof st.zoomFocusSid === 'string' ? st.zoomFocusSid : ''
        const target = selected || remembered || (round && (round.sids.includes(st.sid) ? st.sid : round.sids[0])) || st.sid
        if (target) { st.zoom = true; st.zoomMode = 'near'; st.zoomFocusSid = target; st.zoomLastFocusSid = target; st.sid = target; st.expanded = null; st.zoomMotion = 'focus' }
      }
      else if (action === 'fzoom-lane') {
        // 模型分支选择回写：值必须是已加载路由或 ''（默认）；未知值一律忽略
        const idx = Number(el.lane)
        const value = typeof fields['zoomLane.' + idx] === 'string' ? fields['zoomLane.' + idx] : ''
        const routes = await buildZoomRoutes()
        if (Number.isInteger(idx) && idx >= 0 && idx < st.zoomLanes.length && (value === '' || routes.some((r) => r.value === value))) {
          st.zoomLanes = st.zoomLanes.map((v, i) => (i === idx ? value : v))
          const meta = routes.find((r) => r.value === value)
          const prior = st.zoomEfforts[idx] || ''
          st.zoomEfforts = st.zoomEfforts.map((v, i) => (i === idx && (!meta || !meta.efforts.some((e) => e.id === prior)) ? '' : v))
        }
      }
      else if (action === 'fzoom-effort') {
        const idx = Number(el.lane)
        const value = typeof fields['zoomEffort.' + idx] === 'string' ? fields['zoomEffort.' + idx] : ''
        const routes = await buildZoomRoutes()
        const meta = routes.find((r) => r.value === st.zoomLanes[idx])
        if (Number.isInteger(idx) && idx >= 0 && idx < st.zoomEfforts.length && (value === '' || (meta && meta.efforts.some((e) => e.id === value)))) {
          st.zoomEfforts = st.zoomEfforts.map((v, i) => (i === idx ? value : v))
        }
      }
      else if (action === 'fzoom-lane-add' && st.zoomLanes.length < 4) {
        st.zoomLanes = [...st.zoomLanes, '']
        st.zoomEfforts = [...st.zoomEfforts, '']
      }
      else if (action === 'fzoom-lane-del' && st.zoomLanes.length > 2) {
        st.zoomLanes = st.zoomLanes.slice(0, -1)
        st.zoomEfforts = st.zoomEfforts.slice(0, -1)
      }
      else if (action === 'fzoom-lanes') {
        const count = Math.max(2, Math.min(4, Number(el.count) || 2))
        while (st.zoomLanes.length < count) { st.zoomLanes.push(''); st.zoomEfforts.push('') }
        st.zoomLanes = st.zoomLanes.slice(0, count)
        st.zoomEfforts = st.zoomEfforts.slice(0, count)
      }
      else if (action === 'fzoom-joined' && typeof el.sids === 'string') {
        // 新开工创建根历史；从历史轮次派生则复制此前轮次前缀并追加一轮，原历史保持不变。
        const sids = el.sids.split(',').map((s) => s.trim()).filter((s) => /^[\w-]{1,80}$/.test(s))
        if (sids.length) {
          let meta = {}
          try { meta = el.meta ? JSON.parse(el.meta) : {} } catch (e) {}
          const now = Date.now()
          let base = typeof meta.baseHistoryId === 'string' ? st.zoomRuns.find((x) => x.id === meta.baseHistoryId) : null
          let baseAt = base && typeof meta.baseRoundId === 'string' ? base.rounds.findIndex((x) => x.id === meta.baseRoundId) : -1
          // 近观 1→N 的历史归属：Client 只带来源会话（linkSource），由 Host 解析它所属历史的
          // 最近成员/来源轮作为基线——命中最新轮且无子历史时延长同一历史，否则开派生分支，原历史不覆盖。
          if (!base && typeof meta.linkSource === 'string' && /^[\w-]{1,80}$/.test(meta.linkSource)) {
            const hit = latestZoomRunForSession(st.zoomRuns, meta.linkSource)
            if (hit) { base = hit.run; baseAt = hit.run.rounds.findIndex((x) => x.id === hit.round.id) }
          }
          const appendExisting = !!(base && baseAt === base.rounds.length - 1 && !st.zoomRuns.some((x) => x.parentId === base.id))
          const prefix = base ? base.rounds.slice(0, baseAt >= 0 ? baseAt + 1 : base.rounds.length).map((x) => ({ ...x, sids: x.sids.slice(), sourceSids: x.sourceSids.slice(), routes: x.routes.slice(), efforts: x.efforts.slice() })) : []
          const sourceSids = Array.isArray(meta.sourceSids) ? [...new Set(meta.sourceSids.map(String).filter((s) => /^[\w-]{1,80}$/.test(s)))].slice(0, 4) : []
          if (!base && sourceSids.length) prefix.push({ id: 'round-' + now.toString(36) + '-0-initial', kind: 'initial', at: now, prompt: i18nText('ui.initial'), sourceSids: [], sids: sourceSids, routes: sourceSids.map(() => ''), efforts: sourceSids.map(() => '') })
          const round = {
            id: 'round-' + now.toString(36) + '-' + prefix.length + '-' + hashText(sids.join(',')), kind: prefix.length ? 'round' : 'initial', at: now,
            prompt: typeof meta.prompt === 'string' ? meta.prompt.slice(0, 240) : '',
            sourceSids: sourceSids.length ? sourceSids : (prefix.length ? prefix[prefix.length - 1].sids.slice() : []),
            sids: [...new Set(sids)].slice(0, 4),
            routes: Array.isArray(meta.routes) ? meta.routes.map(String).slice(0, sids.length) : [],
            efforts: Array.isArray(meta.efforts) ? meta.efforts.map(String).slice(0, sids.length) : [],
          }
          prefix.push(round)
          const run = appendExisting ? base : {
            id: 'run-' + now.toString(36) + '-' + st.zoomRuns.length + '-' + hashText(sids.join(',')), at: now,
            prompt: typeof meta.prompt === 'string' ? meta.prompt.slice(0, 240) : '',
            name: i18nText('ui.zoom') + String.fromCharCode(65 + (st.zoomRuns.length % 26)),
            parentId: base ? base.id : '', forkRoundId: base && baseAt >= 0 ? base.rounds[baseAt].id : '', rounds: [],
            sids: [], routes: [], efforts: [],
          }
          run.rounds = prefix
          run.prompt = typeof meta.prompt === 'string' ? meta.prompt.slice(0, 240) : run.prompt
          run.sids = round.sids; run.routes = round.routes; run.efforts = round.efforts
          if (!appendExisting) st.zoomRuns = [...st.zoomRuns, run].slice(-20)
          st.zoomRunId = run.id
          st.zoomRoundId = round.id
          st.zoomScope = 'run'
          st.zoom = true
          st.zoomFocusSid = ''
        }
      }
      else if (action === 'fzoom-run') {
        const id = typeof el.run === 'string' ? el.run : (typeof fields.zoomRunId === 'string' ? fields.zoomRunId : '')
        if (st.zoomRuns.some((x) => x.id === id)) {
          st.zoomRunId = id
          const run = st.zoomRuns.find((x) => x.id === id)
          st.zoomRoundId = run.rounds[run.rounds.length - 1].id
          st.zoomScope = 'run'
          st.zoom = true
          st.zoomFocusSid = ''
          st.zoomHistoryOpen = false
        }
      }
      else if (action === 'fzoom-round') {
        const run = st.zoomRuns.find((x) => x.id === el.run)
        if (run && run.rounds.some((x) => x.id === el.round)) {
          st.zoomRunId = run.id; st.zoomRoundId = el.round; st.zoomScope = 'run'; st.zoom = true; st.zoomFocusSid = ''; st.zoomHistoryOpen = false
        }
      }
      else if (action === 'fzoom-run-add' && typeof el.sid === 'string' && /^[\w-]{1,100}$/.test(el.sid)) {
        const run = st.zoomRuns.find((x) => x.id === (el.run || st.zoomRunId))
        const round = run && (el.round ? run.rounds.find((x) => x.id === el.round) : run.rounds.find((x) => x.id === st.zoomRoundId) || run.rounds[run.rounds.length - 1])
        if ((el.run || el.round) && (!run || !round)) return { ok: false, error: i18nText('ui.theTargetRoundToRestoreIsNoLongerAvailableCheck'), html: '', state: wireState() }
        if (run && round && !round.sids.includes(el.sid) && round.sids.length < 4) {
          round.sids.push(el.sid); round.routes.push(typeof el.route === 'string' ? el.route : ''); round.efforts.push(typeof el.effort === 'string' ? el.effort : '')
          if (round === run.rounds[run.rounds.length - 1]) { run.sids = round.sids; run.routes = round.routes; run.efforts = round.efforts }
        }
      }
      else if (action === 'fzoom-run-remove' && typeof el.sid === 'string') {
        const run = st.zoomRuns.find((x) => x.id === st.zoomRunId)
        const round = run && (run.rounds.find((x) => x.id === st.zoomRoundId) || run.rounds[run.rounds.length - 1])
        if (run && round && round.sids.length > 1) {
          const at = round.sids.indexOf(el.sid)
          if (at >= 0) {
            round.sids.splice(at, 1); round.routes.splice(at, 1); round.efforts.splice(at, 1)
            run.sids = round.sids; run.routes = round.routes; run.efforts = round.efforts
            if (st.zoomFocusSid === el.sid) st.zoomFocusSid = ''
          }
        }
      }
      else if (action === 'fzoom-relay' && typeof el.sid === 'string' && el.sid) {
        if (st.replaySeq != null) return { ok: false, error: i18nText('ui.cannotRelayLiveConclusionsDuringReadOnlyReplayReturnTo'), html: '', state: wireState() }
        // 会话互通：取源会话最近一条助手结论全文，交 Client 带入/发送到目标会话（沿用「带入会话」机制）
        const r = await readLog(el.sid)
        const items = parseItems(r.events || [])
        let lastAi = null
        for (let i = items.length - 1; i >= 0; i--) {
          const it = items[i]
          if (it.kind === 'msg' && it.role === 'ai' && it.full && !it.streaming) { lastAi = it; break }
        }
        if (!lastAi) return { ok: false, error: i18nText('ui.thisSessionHasNoAssistantConclusionToRelayYet'), html: '', state: wireState() }
        const text = String(lastAi.full)
        zoomRelay = {
          sourceSessionId: el.sid,
          text: i18nText('ui.latestConclusionFromSession', { value: el.sid.replace(/^session-/, '').slice(0, 8) }) + (text.length > 12000 ? text.slice(0, 12000) + '\n' + i18nText('ui.truncatedCharactersInTotal', { length: text.length }) : text),
        }
      }
      else if (action === 'fzoom-open' && typeof el.sid === 'string' && el.sid) {
        // 从全景点入某个分支就是一次镜头放大，进入近观；已在近观时切换分支仍保持近观。
        // Harness 自己切换 Session 不走此动作，观察模式仍由 zoomMode 独立保持。
        const target = el.sid
        if (typeof el.run === 'string' && st.zoomRuns.some((x) => x.id === el.run)) {
          st.zoomRunId = el.run
          const run = st.zoomRuns.find((x) => x.id === el.run)
          if (run && typeof el.round === 'string' && run.rounds.some((x) => x.id === el.round)) st.zoomRoundId = el.round
          st.zoomScope = 'run'
        }
        st.zoom = true
        st.zoomMode = 'near'
        st.zoomFocusSid = target
        st.zoomLastFocusSid = target
        st.zoomMotion = 'focus'
        st.expanded = null
        if (target !== st.sid) {
          st.sid = target
          if (st.follow) {
            let hdr = null
            try { const ss = ctx.get('sessions'); const liveS = ss && typeof ss.get === 'function' ? ss.get(target) : null; if (liveS) hdr = liveS.header } catch (e) {}
            if (!hdr) { try { const rr = await readLog(target); hdr = rr.header || null } catch (e) {} }
            const parent = hdr && typeof hdr.parentSession === 'string' ? hdr.parentSession : ''
            navigateSession = hdr && hdr.origin === 'subagent' && parent
              ? { sessionId: target, parentSessionId: parent, kind: 'subagent' }
              : { sessionId: target, kind: 'session' }
          }
        }
      }
      else if (action === 'fsettings') {
        const opening = !st.settings
        st.settings = opening
        if (opening) st.freshSettings = true
        st.expanded = null
        st.ruleNotice = ''
      }
      else if (action === 'fsave-rule') {
        const index = Number(el.index)
        if (!Number.isInteger(index) || index < 0 || index >= st.presentationRules.length) throw new Error(i18nText('ui.theDisplayRuleToSaveDoesNotExist'))
        const next = normalizePresentationRules([ruleFromFields(fields, 'flowRule.' + index)])[0]
        st.presentationRules = st.presentationRules.map((rule, at) => at === index ? next : rule)
        st.settings = true
        st.ruleNotice = i18nText('ui.savedRule', { value: index + 1 })
      }
      else if (action === 'fcreate-rule') {
        if (st.presentationRules.length >= MAX_PRESENTATION_RULES) throw new Error(i18nText('ui.atMostDisplayRules', { MAX_PRESENTATION_RULES: MAX_PRESENTATION_RULES }))
        const next = normalizePresentationRules([ruleFromFields(fields, 'flowRule.new')])[0]
        st.presentationRules = [...st.presentationRules, next]
        st.settings = true
        st.ruleNotice = i18nText('ui.addedRule', { length: st.presentationRules.length })
      }
      else if (action === 'fapply-rule-json') {
        st.presentationRules = normalizePresentationRules(fields.flowPresentationRules || '[]')
        st.settings = true
        st.ruleNotice = i18nText('ui.appliedRuleSFromJson', { length: st.presentationRules.length })
      }
      else if (action === 'ftoggle-rule') {
        const index = Number(el.index)
        if (!Number.isInteger(index) || index < 0 || index >= st.presentationRules.length) throw new Error(i18nText('ui.theDisplayRuleToToggleDoesNotExist'))
        st.presentationRules = st.presentationRules.map((rule, at) => at === index ? { ...rule, enabled: !rule.enabled } : rule)
        st.settings = true
        st.ruleNotice = st.presentationRules[index].enabled ? i18nText('ui.enabledRule', { value: index + 1 }) : i18nText('ui.disabledRule', { value: index + 1 })
      }
      else if (action === 'fdelete-rule') {
        const index = Number(el.index)
        if (!Number.isInteger(index) || index < 0 || index >= st.presentationRules.length) throw new Error(i18nText('ui.theDisplayRuleToDeleteDoesNotExist'))
        st.presentationRules = st.presentationRules.filter((_rule, at) => at !== index)
        st.settings = true
        st.ruleNotice = i18nText('ui.deletedRule', { value: index + 1 })
      }
      else if (action === 'freset-rules') {
        st.presentationRules = []
        st.settings = true
        st.ruleNotice = i18nText('ui.clearedAllDisplayRules')
      }
      else if (action === 'fmore') st.limit = Math.min(100000, Number(st.limit) + 60)
      else if (action === 'fcontext' && typeof el.seqs === 'string') {
        const seqs = el.seqs.split(',').map((v) => Number(v)).filter((v) => Number.isFinite(v))
        const r = await readLog(st.sid)
        const items = parseItems(replayEventsOf(r.events || [], st), st.replaySeq == null ? liveOverlay : null)
        if (el.requireCompleted === '1' && (seqs.length !== 1 || !items.some((it) => it.seq === seqs[0] && it.kind === 'msg' && it.role === 'ai' && !it.streaming && !it.failed && !it.interrupted && !it.abandoned))) {
          return { ok: false, error: i18nText('ui.theSelectedConclusionIsNoLongerAvailableOrNotYet'), html: '', state: wireState() }
        }
        flowContext = flowContextOf(items, seqs, st.sid)
      }
      else if (action === 'fdetail' && el.seq != null) {
        const seq = Number(el.seq)
        st.expanded = st.expanded === seq ? null : seq
        st.freshSeq = st.expanded // 仅新展开的那次渲染播放滑入动画（null=收起不播；轮询不重播）
      } else if (action === 'fenter' && el.seq != null && st.replaySeq == null) {
        // 钻取：解析当前查看会话的日志，找到该子代理调用的子会话 id 后切入（当前会话压栈）
        const seq = Number(el.seq)
        const r = await readLog(st.sid)
        const call = parseItems(r.events || []).find((it) => it.kind === 'call' && it.seq === seq && it.cat === 'subagent')
        const cid = call ? childIdOf(call) : null
        if (cid && cid !== st.sid) {
          const parentSid = st.sid
          const firstUser = parseItems(r.events || []).find((it) => it.kind === 'msg' && it.role === 'user')
          st.crumbs.push({ sid: st.sid, label: oneLine((r.header && (r.header.title || r.header.name)) || (firstUser && firstUser.preview) || i18nText('ui.parentSession'), 32) })
          st.sid = cid
          st.expanded = null
          if (st.follow) navigateSession = { sessionId: cid, parentSessionId: parentSid, kind: 'subagent' }
        }
      } else if (action === 'fback' && st.replaySeq == null) {
        const depth = el.depth == null ? st.crumbs.length - 1 : Number(el.depth)
        const prev = Number.isInteger(depth) && depth >= 0 && depth < st.crumbs.length ? st.crumbs[depth] : !st.crumbs.length && st.home && st.home !== st.sid ? { sid: st.home } : null
        if (prev) st.crumbs = st.crumbs.slice(0, depth)
        if (prev && prev.sid) {
          st.sid = prev.sid
          st.expanded = null
          if (prev.zoom === true) st.zoom = true // 从总览点进来的：返回即回到大流镜总览
          if (st.follow) navigateSession = { sessionId: prev.sid, kind: 'session' }
        }
      }
      const sid = st.sid
      try {
        const html = await render(st, sid, liveOverlay)
        if (st.replaySeq != null) navigateSession = undefined
        return { ok: true, html, state: wireState(), navigateSession, flowContext, zoomRelay }
      } catch (e) {
        return { ok: false, error: String((e && e.message) || e), html: '', state: wireState() }
      }
    }

    return handler
    }
    const localizedHandlers = { zh: createLocalizedHandler('zh'), en: createLocalizedHandler('en') }
    const handler = (request) => localizedHandlers[TOOLBOX_I18N.resolveLanguage(request.lang)](request)
    tryRegisterTool(ctx, { id: 'flow', label: TOOLBOX_I18N.translator('zh')('ui.flow'), order: 2, icon: '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="3" r="1.5"/><circle cx="4" cy="12.5" r="1.5"/><circle cx="12" cy="12.5" r="1.5"/><path d="M8 4.5v2.2M8 6.7L4 11M8 6.7l4 4.3"/></svg>' }, handler)
  },
}

}

// Remote 使用标准装饰器的运行时标记；生成代码是普通 JS，因此显式执行 decorator initializer。
const exposeRemote = (klass, method, exportName) => {
  const initializers = []
  Remote(exportName || method)(klass.prototype[method], {
    private: false, static: false, name: method,
    addInitializer(fn) { initializers.push(fn) },
  })
  const marker = Object.create(klass.prototype)
  for (const init of initializers) init.call(marker)
}

class NativeToolboxRemote extends TypertRemoteService {
  constructor(ctx, registry) {
    super(ctx, "toolboxNativeFlow", { namespace: "toolboxNativeFlow" })
    this.registry = registry
  }
  tools(request) {
    const root = request && typeof request.root === 'string' ? request.root : undefined
    return { ok: true, root: root || null, tools: this.registry.tools() }
  }
  panel(request) {
    const root = request && typeof request.root === 'string' ? request.root : undefined
    return this.registry.panel(root, request || {})
  }
  plugins(request) {
    void request
    return { ok: true, plugins: [], capabilities: TOOLBOX_RUNTIME.capabilities }
  }
  async sessionInfo(request) {
    const sid = request && typeof request.session === 'string' ? request.session : ''
    if (!sid) return { ok: false, error: '缺少会话 id' }
    const sessions = this.ctx.get('sessions')
    if (sessions && typeof sessions.get === 'function') {
      try {
        const session = sessions.get(sid)
        const cwd = session && session.header && session.header.cwd
        if (typeof cwd === 'string' && cwd) return { ok: true, cwd }
      } catch (error) {}
    }
    const query = this.ctx.get('sessionQuery')
    if (query && typeof query.listSessions === 'function') {
      try {
        const rows = await query.listSessions()
        const hit = (rows || []).find((row) => row && (row.id === sid || (row.header && row.header.id === sid)))
        const cwd = hit && hit.header && hit.header.cwd
        if (typeof cwd === 'string' && cwd) return { ok: true, cwd }
      } catch (error) {}
    }
    return { ok: false, error: '会话不存在或不可读: ' + sid }
  }
}
for (const method of ["tools","panel","plugins","sessionInfo"]) exposeRemote(NativeToolboxRemote, method)

export async function apply(ctx) {
  const registry = makeStaticRegistry()
  ctx.provide(TOOLBOX_RUNTIME.registryService, registry)
  const features = [create_flow()]
  for (const feature of features) {
    if (!feature || typeof feature.apply !== 'function') throw new Error('静态 feature 未返回有效插件对象')
    const disposer = await feature.apply(ctx)
    if (typeof disposer === 'function') ctx.effect(() => disposer)
  }
  new NativeToolboxRemote(ctx, registry)
  console.log(TOOLBOX_RUNTIME.logTag() + ' 原生静态 Host 已加载（功能: ' + registry.tools().map((x) => x.id).join(', ') + '）')
}
