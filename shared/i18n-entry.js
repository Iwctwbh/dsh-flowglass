// Bundled into shared/i18n.js for native and sandboxed plain-script runtimes.
import i18next from 'i18next'
import zh from '../locales/zh.json'
import en from '../locales/en.json'

export const resolveLanguage = (language) => /^en(?:-|_|$)/i.test(String(language || '')) ? 'en' : 'zh'

export const browserLanguage = (navigatorObject) => {
  try { return resolveLanguage(navigatorObject && navigatorObject.language) } catch { return 'zh' }
}

const instance = i18next.createInstance()
instance.init({
  lng: 'zh',
  fallbackLng: 'zh',
  supportedLngs: ['zh', 'en'],
  resources: { zh: { translation: zh }, en: { translation: en } },
  initAsync: false,
  keySeparator: false,
  nsSeparator: false,
  // React and the Host's esc() own output escaping. Never interpolate raw HTML
  // from user input without esc() at the rendering boundary.
  interpolation: { escapeValue: false },
})

// Fixed translators never mutate instance.language: concurrent Host requests
// and independent Client instances can safely use different languages.
const translators = Object.freeze({ zh: instance.getFixedT('zh'), en: instance.getFixedT('en') })
export const translator = (language) => translators[resolveLanguage(language)]

// Harness language preferences are independent of navigator.language (Electron
// keeps the OS language there). Follow the public locale external-store API.
export const createClientLanguage = (ctx, navigatorObject, documentObject) => {
  let source = null
  let unsubscribe = () => {}
  let closed = false
  const listeners = new Set()
  const read = () => {
    try {
      const active = source && source.getSnapshot().active
      if (typeof active === 'string' && active) return resolveLanguage(active)
    } catch {}
    const documentLanguage = documentObject && documentObject.documentElement && documentObject.documentElement.lang
    return documentLanguage ? resolveLanguage(documentLanguage) : browserLanguage(navigatorObject)
  }
  let language = read()
  const sync = () => {
    if (closed) return
    const next = read()
    if (language === next) return
    language = next
    for (const listener of listeners) listener()
  }
  const bind = (next) => {
    if (closed) return () => {}
    unsubscribe()
    source = next && typeof next.getSnapshot === 'function' ? next : null
    const bound = source
    unsubscribe = source && typeof source.subscribe === 'function' ? source.subscribe(sync) : () => {}
    sync()
    return () => {
      if (source !== bound) return
      unsubscribe(); unsubscribe = () => {}; source = null; sync()
    }
  }
  try { bind(ctx.get('locale')) } catch {}
  if (typeof ctx.inject === 'function') ctx.inject(['locale'], scoped => {
    const dispose = bind(scoped.get('locale'))
    scoped.effect(() => dispose)
  })
  let observer
  if (documentObject && documentObject.documentElement && typeof MutationObserver !== 'undefined') {
    observer = new MutationObserver(sync)
    observer.observe(documentObject.documentElement, { attributes: true, attributeFilter: ['lang'] })
  }
  return {
    getSnapshot: () => language,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener) },
    dispose() { closed = true; unsubscribe(); if (observer) observer.disconnect(); listeners.clear() },
  }
}
