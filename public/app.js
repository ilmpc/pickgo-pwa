'use strict'
const $ = (q, root = document) => root.querySelector(q)
const toastBox = () => $('#toast')
let toastTimer
function toast(text) {
  const box = toastBox()
  box.textContent = text; box.hidden = false
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { box.hidden = true }, 4000)
}
const post = (url, body) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) }).then(r => r.ok ? r.json() : Promise.reject(Error('HTTP ' + r.status)))

// ---- Обновление открытого экрана ----
const REFRESH = 20000
let refreshedAt = Date.now()
function refresh() {
  const app = $('#app')
  if ($('[data-card-refresh]')) return refreshCard($('[data-card-refresh]'))
  if (!loading && !document.hidden && app?.hasAttribute('data-lock') && $('.slide [data-edited],dialog[open]', app) && !app.hasAttribute('data-sending')) return verifyOpenForm(app)
  if (loading || gesture || !app?.dataset.live || occupied() || $('details[open]')) return
  refreshedAt = Date.now()
  if ($('.track,.departure,[data-cell]')) return reloadScreen(true)
  htmx.ajax('GET', location.pathname + location.search, { target: '#app', select: '#app', swap: 'outerHTML show:none' })
}
setInterval(refresh, REFRESH)
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { cancelPull(); return stopScan() }
  if (Date.now() - refreshedAt > 3000) refresh()
  locate()
})

// ---- Геопозиция: при открытии и возвращении на экран ----
let here = null, geoText = '', locating = false, sentAt = 0
const metres = (a, b) => {
  const r = Math.PI / 180, x = (b.lon - a.lon) * r * Math.cos((a.lat + b.lat) / 2 * r), y = (b.lat - a.lat) * r
  return Math.round(Math.hypot(x, y) * 6371000)
}
function showGeo() {
  for (const el of document.querySelectorAll('[data-geo]')) if (geoText) el.textContent = geoText
  const far = $('.slide:not([inert]) [data-far-lat]')
  if (!far || !here) return
  const d = metres(here, { lat: +far.dataset.farLat, lon: +far.dataset.farLon })
  far.hidden = d <= +far.dataset.farMax + here.accuracy
  far.textContent = `Вы далеко от ${far.dataset.farWho}: примерно ${d > 2000 ? (d / 1000).toFixed(1).replace('.', ',') + ' км' : d + ' м'}`
}
function locate() {
  if (locating || !$('#app')?.dataset.session || !navigator.geolocation) return
  locating = true
  navigator.geolocation.getCurrentPosition(async ({ coords, timestamp }) => {
    locating = false
    here = { lat: coords.latitude, lon: coords.longitude, accuracy: coords.accuracy }
    geoText = `Геопозиция на ${new Date(timestamp).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}, точность ${Math.round(coords.accuracy)} м`
    showGeo()
    if (Date.now() - sentAt < 60000) return
    sentAt = Date.now()
    const { sent } = await post('/geo', { lat: here.lat, lon: here.lon, speed: coords.speed, direction: coords.heading }).catch(() => ({}))
    if (!sent) { geoText += ', в Ленту не отправлена'; showGeo() }
  }, () => { locating = false; geoText = 'Геопозиция недоступна. Разрешите её в настройках Safari'; showGeo() }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 10000 })
}

// ---- Сканер QR ----
let stream = null, scanLoop = 0
function stopScan() {
  clearTimeout(scanLoop)
  stream?.getTracks().forEach(t => t.stop()); stream = null
  const box = $('[data-scan]')
  if (box) { box.hidden = true; $('[data-scan-start]').hidden = false }
}
const loadScript = src => new Promise((ok, fail) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = fail; document.head.append(s) })
async function startScan() {
  const box = $('[data-scan]'), video = $('video', box)
  try {
    if (!window.jsQR) await loadScript('/jsqr.js')
    const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } })
    if (!box.isConnected) return s.getTracks().forEach(t => t.stop())
    stream = s
  } catch (e) { return toast(e?.name === 'NotAllowedError' ? 'Нет доступа к камере. Введите код вручную' : 'Камера не включилась. Введите код вручную') }
  box.hidden = false; $('[data-scan-start]').hidden = true
  video.srcObject = stream
  await video.play().catch(() => {})
  const canvas = document.createElement('canvas'), g = canvas.getContext('2d', { willReadFrequently: true })
  const step = () => {
    if (!stream) return
    const w = video.videoWidth, h = video.videoHeight
    if (w) {
      const k = Math.min(1, 640 / Math.max(w, h))
      canvas.width = w * k; canvas.height = h * k
      g.drawImage(video, 0, 0, canvas.width, canvas.height)
      const found = window.jsQR(g.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height)
      if (found?.data && found.data !== lastCode) {
        lastCode = found.data
        // Один код — одна отправка. Камера выключается до ответа.
        resumeScan = true; stopScan(); navigator.vibrate?.(60)
        const form = $('#code'); form.code.value = found.data; form.requestSubmit(); return
      }
    }
    scanLoop = setTimeout(step, 150)
  }
  step()
}
let resumeScan = false, lastCode = ''

// ---- Уведомления ----
const b64 = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0))
async function pushView() {
  const box = $('[data-push]')
  if (!box) return
  const say = t => { $('[data-push-status]', box).textContent = t }
  const show = (on, off) => { $('[data-push-on]', box).hidden = !on; $('[data-push-off]', box).hidden = !off; $('[data-push-test]', box).hidden = !off }
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
    show(false, false)
    return say(/iPhone|iPad/.test(navigator.userAgent) ? 'Сначала добавьте приложение на экран «Домой»: «Поделиться» → «На экран Домой». Нужна iOS 16.4 или новее' : 'Этот браузер не умеет показывать уведомления')
  }
  if (Notification.permission === 'denied') { show(false, false); return say('Уведомления запрещены. Разрешите их в настройках телефона') }
  const reg = await navigator.serviceWorker.ready, sub = await reg.pushManager.getSubscription()
  // Подписка может принадлежать прежней сессии, поэтому каждый раз привязываем её к текущей.
  if (sub) try { await post('/push', sub) } catch { show(true, false); return say('Подписка не сохранилась. Включите ещё раз') }
  show(!sub, !!sub); say(sub ? 'Включены на этом телефоне' : 'Выключены')
}
async function pushOn() {
  // На iOS разрешение можно запросить только сразу после нажатия.
  if (await Notification.requestPermission() !== 'granted') return pushView()
  const reg = await navigator.serviceWorker.ready
  await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64($('[data-push]').dataset.push) })
  await pushView()
}
async function pushOff() {
  const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription()
  if (sub) { await post('/push/off', { endpoint: sub.endpoint }).catch(() => {}); await sub.unsubscribe() }
  await pushView()
}

// ---- Экран ----
let photo = null
// Обработчик на document переживает замену #app. В Safari отменяем только
// вертикальное движение вниз, которое взяли на себя, до нативного обновления.
const pull = $('#pull')
let gesture = null, loading = false, hidePull
const threshold = 94
function occupied() {
  return document.hidden || $('[data-lock],[data-moving],[data-sending]') || stream || photo || $('dialog[open], [data-cell][aria-busy], .htmx-request, [data-edited], [data-scan]:not([hidden])')
    || document.activeElement?.matches('input,textarea,select,[contenteditable]')
}
function indicator(state, text, distance = 0) {
  clearTimeout(hidePull)
  pull.hidden = !state
  pull.dataset.state = state
  pull.style.setProperty('--pull', Math.min(72, distance * .6) + 'px')
  if ($('b', pull).textContent !== text) $('b', pull).textContent = text
}
function cancelPull() {
  if (gesture?.dragging) indicator('', '')
  gesture = null
}
document.addEventListener('input', e => {
  const form = e.target.form
  if (!form) return
  const edited = [...form.elements].some(x => {
    if (!x.matches('input:not([type=hidden]),textarea')) return false
    return x.type === 'radio' || x.type === 'checkbox' ? x.checked !== x.defaultChecked : x.value !== x.defaultValue
  })
  form.toggleAttribute('data-edited', edited)
  $('#app').updateControls?.()
})
document.addEventListener('touchstart', e => {
  cancelPull()
  const slide = e.target.closest('.slide')
  if ($('.track') && (!slide || slide.inert || slide.scrollTop > 0)) return
  if (loading || scrollY > 0 || e.touches.length !== 1 || occupied() ||
      e.target.closest('a,summary,button,input,textarea,select,label,form,dialog,video,nav,[contenteditable],[data-cell]')) return
  const { clientX: x, clientY: y } = e.touches[0]
  if (x > 20 && x < innerWidth - 20) gesture = { x, y }
}, { passive: true })
document.addEventListener('touchmove', e => {
  if (!gesture) return
  if (e.touches.length !== 1 || scrollY > 0 || !e.cancelable || occupied()) return cancelPull()
  const dy = e.touches[0].clientY - gesture.y, dx = Math.abs(e.touches[0].clientX - gesture.x)
  if (dy <= 0 || 1.6 * dx >= dy) return cancelPull()
  e.preventDefault()
  gesture.dragging = true
  gesture.armed = dy >= threshold
  indicator(gesture.armed ? 'ready' : 'drag', gesture.armed ? 'Отпустите для обновления' : 'Потяните вниз', dy)
}, { passive: false })
document.addEventListener('touchcancel', cancelPull)
document.addEventListener('touchend', () => {
  const armed = gesture?.armed
  cancelPull()
  if (armed) reloadScreen()
})
$('[data-refresh]').addEventListener('click', reloadScreen)
async function reloadScreen(silent = false) {
  silent = silent === true
  if (loading || occupied()) return
  loading = true
  refreshedAt = Date.now()
  const app = $('#app'), url = location.href
  if (!silent) indicator('loading', 'Загрузка…')
  try {
    const response = await fetch(url, { headers: { 'X-Order-Fresh': '1' }, cache: 'no-store', signal: AbortSignal.timeout(40000) })
    const html = await response.text()
    if (!app.isConnected || location.href !== url || occupied() || gesture || silent && $('details[open]')) return indicator('', '')
    if (!response.ok || !html.includes('id="app"') || html.includes('data-load-error')) throw Error()
    if (response.redirected || !document.documentElement.dataset.v || response.headers.get('X-App') !== document.documentElement.dataset.v) {
      location.replace(response.url)
      return
    }
    const positions = new Map([...app.querySelectorAll('.slide')].map(x => [x.dataset.url, x.scrollTop]))
    const active = document.activeElement
    const scope = active.closest('.slide,[data-panel]') || app
    const key = scope.dataset.url || scope.dataset.panel
    const focus = [...scope.querySelectorAll(active.localName)].indexOf(active)
    const top = window.scrollY
    htmx.swap(app, html, { swapStyle: 'outerHTML', settleDelay: 0 }, { select: '#app' })
    for (const x of document.querySelectorAll('.slide')) x.scrollTop = positions.get(x.dataset.url) || 0
    setupTrip($('#app'))
    const restored = key ? [...document.querySelectorAll('.slide,[data-panel]')].find(x => x.className === scope.className && (x.dataset.url || x.dataset.panel) === key) : $('#app')
    if (focus >= 0) restored?.querySelectorAll(active.localName)[focus]?.focus({ preventScroll: true })
    window.scrollTo(0, top)
    if (silent) return
    indicator('done', 'Обновлено')
    hidePull = setTimeout(() => indicator('', ''), 650)
  } catch {
    indicator('error', 'Не удалось загрузить. Потяните ещё раз')
    hidePull = setTimeout(() => indicator('', ''), 4000)
  } finally { loading = false }
}

// Карточки загружаются сервером. Пока они в работе, обновляем только точки и ссылки.
async function updateStops(app) {
  let delay = 250
  while (app.isConnected && $('[data-pending]', app)) {
    await new Promise(resolve => setTimeout(resolve, delay))
    if (!app.isConnected || document.hidden) return
    delay = Math.min(delay * 2, 2000)
    try {
      const response = await fetch('/order-previews', { cache: 'no-store', signal: AbortSignal.timeout(8000) })
      const cards = new Map((await response.json()).map(card => [card.url, card]))
      if (!app.isConnected) return
      for (const row of app.querySelectorAll('[data-pending]')) {
        const card = cards.get(row.dataset.orderUrl)
        if (card?.pending) continue
        delete row.dataset.pending
        if (!card) continue
        const dot = $('.comment-dot', row)
        dot.hidden = !dot.dataset.listed && !card.comment
        if (card.route) $('.route', row).href = card.route
      }
    } catch { return } // Следующая сверка списка повторит попытку.
  }
}

async function refreshCard(banner) {
  if (banner.dataset.loading) return
  banner.dataset.loading = '1'
  try {
    const response = await fetch(banner.dataset.cardRefresh, {
      headers: { 'X-Order-Fresh': '1' }, cache: 'no-store', signal: AbortSignal.timeout(40000),
    })
    const html = await response.text()
    if (!banner.isConnected || occupied() || gesture) return
    if (!response.ok || !html.includes('id="app"') || html.includes('data-load-error') || html.includes('data-card-refresh')) throw Error()
    htmx.swap('#app', html, { swapStyle: 'outerHTML', settleDelay: 0 }, { select: '#app' })
  } catch {
    banner.classList.add('bad')
    banner.textContent = 'Не удалось обновить карточку. Данные могут устареть. Потяните экран вниз для повтора.'
  } finally { delete banner.dataset.loading }
}

function ready() {
  const app = $('#app'), banner = $('[data-card-refresh]')
  if (app) setupTrip(app)
  const forecast = $('[data-forecast]', app)
  if (forecast) setupForecast(forecast)
  const badge = $('[data-estimate]', app)
  if (badge && !badge.dataset.loaded) {
    badge.dataset.loaded = '1'
    fetch('/shift/estimate', { cache: 'no-store' }).then(r => r.json()).then(({ amount, warning }) => {
      if (!amount || !badge.isConnected) return
      badge.textContent = '≈ ' + amount
      badge.setAttribute('aria-label', 'За смену примерно ' + amount)
      if (warning) badge.dataset.warning = warning
      badge.hidden = false
    }).catch(() => {})
  }
  if (location.hash.startsWith('#cell-')) {
    document.getElementById(location.hash.slice(1))?.scrollIntoView({ block: 'center' })
    history.replaceState(history.state, '', location.pathname + location.search)
  }
  if (banner) refreshCard(banner)
  if (app && $('[data-pending]', app)) updateStops(app)
  showGeo(); pushView().catch(() => toast('Не удалось проверить уведомления'))
  if (resumeScan) { resumeScan = false; if ($('[data-scan]') && !$('.flash.bad')) startScan() }
}
document.addEventListener('click', e => {
  const t = e.target.closest('[data-dialog],[data-close],[data-scan-start],[data-scan-stop],[data-push-on],[data-push-off],[data-push-test],[data-share]')
  if (!t) return
  const d = t.dataset, failed = () => toast('Не получилось. Попробуйте ещё раз')
  if (d.dialog) document.getElementById(d.dialog).showModal()
  else if ('close' in d) t.closest('dialog').close()
  else if ('scanStart' in d) { lastCode = ''; startScan() }
  else if ('scanStop' in d) stopScan()
  else if ('pushOn' in d) pushOn().catch(failed)
  else if ('pushOff' in d) pushOff().catch(failed)
  else if ('pushTest' in d) post('/push/test').then(r => toast(r.sent ? 'Уведомление отправлено' : 'Push-служба не приняла уведомление')).catch(failed)
  else if ('share' in d && photo) navigator.share({ files: [photo] }).catch(() => {})
})
document.addEventListener('change', e => {
  if ('photo' in e.target.dataset && e.target.files[0]) {
    photo = e.target.files[0]
    const img = $('[data-preview]', e.target.form)
    if (img.src) URL.revokeObjectURL(img.src)
    img.src = URL.createObjectURL(photo); img.hidden = false
    $('[data-share]', e.target.form).hidden = !navigator.canShare?.({ files: [photo] })
  }
})
// ---- Новая версия: следующий переход загружает страницу целиком, со свежими стилями и скриптом ----
let stale = false
document.addEventListener('htmx:beforeOnLoad', e => {
  const v = e.detail.xhr?.getResponseHeader('X-App')
  if (v && v !== document.documentElement.dataset.v) stale = true
})
document.addEventListener('htmx:beforeRequest', e => {
  if (!stale || e.detail.requestConfig.verb !== 'get') return
  e.preventDefault(); location.assign(e.detail.pathInfo.finalRequestPath)
})
document.addEventListener('htmx:beforeSwap', () => { stopScan(); photo = null })
document.addEventListener('htmx:afterSettle', ready)
document.addEventListener('htmx:sendError', () => toast('Нет связи. Проверьте статус после восстановления'))
document.addEventListener('htmx:timeout', () => toast('Ответа нет. Потяните экран вниз и проверьте статус'))
document.addEventListener('htmx:responseError', () => toast('Сервер вернул ошибку. Потяните экран вниз для повтора'))
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js')
  navigator.serviceWorker.addEventListener('message', e => {
    if (occupied() && !document.hidden || $('[data-lock],[data-sending],[data-moving]')) return
    if (e.data?.open) htmx.ajax('GET', e.data.open, { target: '#app', select: '#app', swap: 'outerHTML show:window:top' }).then(() => history.pushState({}, '', e.data.open))
    else refresh()
  })
}
document.cookie = 'tz=' + Intl.DateTimeFormat().resolvedOptions().timeZone + '; path=/; max-age=31536000; samesite=lax'
ready(); locate()

// Изъятие меняет только одну строку. При обрыве повторяем только чтение.
async function extractRow(row, check = false) {
  const button = $('[data-extract]', row), message = $('[data-result]', row)
  if (!button || button.disabled) return
  const d = row.dataset
  row.setAttribute('aria-busy', 'true')
  button.disabled = true
  button.textContent = check ? 'Проверка…' : 'Отправка…'
  message.textContent = ''
  let result
  try {
    const body = new URLSearchParams({ key: button.dataset.key, count: d.left, total: d.total })
    if (check) body.set('check', '1')
    const response = await fetch(button.dataset.extract, { method: 'POST', body, signal: AbortSignal.timeout(30000) })
    if (response.ok) result = await response.json()
  } catch { /* Состояние выясним отдельным запросом. */ }
  row.removeAttribute('aria-busy')
  if (!row.isConnected) return
  if (!result || result.unknown) {
    button.disabled = false
    button.dataset.check = '1'
    if (!check && !result && navigator.onLine) return extractRow(row, true)
    button.textContent = 'Проверить'
    message.textContent = 'Нет подтверждения. Сначала проверьте остаток.'
    return
  }
  delete button.dataset.check
  message.textContent = result.message || ''
  if (result.left == null) {
    button.textContent = 'Недоступно'
    return
  }
  d.left = String(result.left)
  $('[data-progress]', row).textContent = (d.total - result.left) + ' из ' + d.total
  button.disabled = result.left === 0
  button.textContent = result.left ? 'Повторить' : 'Забрано'
  if (!result.left) {
    button.classList.add('ok')
    button.removeAttribute('aria-label')
  }
  const summary = [...document.querySelectorAll('[data-summary]')].find(x => x.dataset.summary === d.order)
  const left = [...document.querySelectorAll('[data-cell]')].filter(x => x.dataset.order === d.order)
    .reduce((n, x) => n + Number(x.dataset.left), 0)
  $('[data-count]', summary).textContent = 'изъято ' + (summary.dataset.total - left) + ' из ' + summary.dataset.total
  const finish = $('[data-finish]', summary)
  if (finish) finish.hidden = left > 0
  $('#app').updateControls?.()
}
document.addEventListener('click', e => {
  const row = e.target.closest('[data-cell]')
  if (row && !e.target.closest('form,a')) extractRow(row, !!$('[data-check]', row))
})
document.addEventListener('submit', e => {
  if (!e.target.matches('[data-row-form]')) return
  e.preventDefault()
  const row = e.target.closest('[data-cell]')
  extractRow(row, !!$('[data-check]', row))
})
document.addEventListener('htmx:configRequest', e => {
  if (e.target.id !== 'code') return
  const code = e.target.elements.code.value.trim()
  const matches = [...document.querySelectorAll('[data-code]')].filter(x => x.dataset.code === code)
  if (matches.length === 1) e.detail.path = matches[0].dataset.action
  else { e.preventDefault(); resumeScan = false; toast('Проверьте код пакета и заказ') }
})
// Карточки рейса. URL, активная панель и интерактивная область меняются вместе.
async function verifyOpenForm(app) {
  const slide = $('.slide:not([inert])', app)
  if (!slide || app.checking) return
  app.checking = true
  try {
    const res = await fetch(slide.dataset.url, { headers: { 'X-Order-Fresh': '1' }, cache: 'no-store', signal: AbortSignal.timeout(15000) })
    const doc = new DOMParser().parseFromString(await res.text(), 'text/html')
    if (!app.isConnected || slide.inert || app.hasAttribute('data-sending') || !res.ok || $('[data-load-error]', doc)) return
    const next = [...doc.querySelectorAll('.slide')].find(x => x.dataset.url === slide.dataset.url)
    if (!next || next.dataset.state !== slide.dataset.state || next.dataset.stop !== slide.dataset.stop) {
      app.setAttribute('data-changed', '')
      $('dialog[open]', app)?.close()
      slide.querySelectorAll('form,button,a').forEach(x => { x.inert = true })
      const warning = document.createElement('p')
      warning.className = 'flash bad'
      warning.textContent = next?.dataset.stop || 'Заказ изменился. Потяните вниз для сверки'
      $('main', app).prepend(warning)
      $('[data-edited]', slide)?.removeAttribute('data-edited')
      photo = null
      app.updateControls()
    }
  } catch { /* Перед записью сервер проверит заказ ещё раз. */ }
  finally { app.checking = false }
}

function setupTrip(app) {
  if (!app || app.dataset.bound) return
  app.dataset.bound = '1'
  const track = $('.track', app), slides = [...app.querySelectorAll('.slide')]
  const panels = [...app.querySelectorAll('[data-panel]')]
  let index = Number(track?.dataset.index || 0), timer, drag, armed, until
  const moving = () => app.hasAttribute('data-moving')
  const sending = () => app.hasAttribute('data-sending')
  const locked = () => drag || armed || sending() || $('dialog[open], [data-edited], [data-camera]', app)
  const buttons = [...app.querySelectorAll('[data-slider]')]
  function reason(button) {
    const form = document.getElementById(button.dataset.slider)
    if (app.hasAttribute('data-changed')) return 'Заказ изменился'
    if (button.dataset.uncertain) return 'Потяните вниз для сверки статуса'
    if (!form || !app.contains(form) || form.closest('[inert]') || moving() || sending()) return ' '
    if (form.id === 'depart' && $('[data-cell]:not([data-left="0"])', app)) return 'Заберите все пакеты из ячеек'
    return $(':invalid', form) ? 'Отметьте обязательные пункты в карточке' : ''
  }
  function controls() {
    app.toggleAttribute('data-lock', !!locked())
    for (const b of buttons) {
      const why = reason(b)
      b.disabled = !!why
      if (!drag && !armed && !sending()) $('small', b.parentNode).textContent = why.trim()
    }
    for (const b of app.querySelectorAll('[data-to],[data-dir]')) {
      const target = b.dataset.dir ? index + Number(b.dataset.dir) : Number(b.dataset.to)
      b.disabled = !!locked() || moving() || target < 0 || target >= slides.length
    }
  }
  app.updateControls = controls
  function select(i) {
    index = i
    app.removeAttribute('data-moving')
    const slide = slides[i]
    slides.forEach(x => { x.inert = x !== slide })
    panels.forEach(x => { x.hidden = x.dataset.panel !== slide.dataset.url })
    for (const b of app.querySelectorAll('.pager [data-to]')) {
      if (Number(b.dataset.to) === i) {
        b.setAttribute('aria-current', 'step')
        b.parentNode.scrollLeft = b.offsetLeft - b.parentNode.offsetLeft - b.parentNode.clientWidth / 2 + 22
      } else b.removeAttribute('aria-current')
    }
    $('[data-announcement]', app).textContent = $('h1', slide).textContent + ', ' + (i + 1) + ' из ' + slides.length
    if (!$('[data-card-refresh]', app) && location.pathname !== slide.dataset.url) {
      history.replaceState(history.state, '', slide.dataset.url)
      if (slides.length > 1) post('/current', { url: slide.dataset.url }).catch(() => {})
    }
    controls(); showGeo()
  }
  function motion() {
    if (!app.isConnected || locked()) return
    app.setAttribute('data-moving', '')
    slides.forEach(x => { x.inert = true })
    controls()
    clearTimeout(timer)
    timer = setTimeout(() => {
      if (!app.isConnected || !track.clientWidth) return
      const x = track.scrollLeft / track.clientWidth
      if (Math.abs(x - Math.round(x)) < .01) select(Math.min(slides.length - 1, Math.max(0, Math.round(x))))
    }, 140)
  }
  if (track) {
    track.scrollLeft = index * track.clientWidth
    select(index)
    track.addEventListener('scroll', () => {
      if (moving() || Math.abs(track.scrollLeft - index * track.clientWidth) > 1) motion()
    })
    for (const b of app.querySelectorAll('[data-to],[data-dir]')) b.onclick = () => {
      if (locked() || moving()) return
      const i = b.dataset.dir ? index + Number(b.dataset.dir) : Number(b.dataset.to)
      if (i === index) return
      motion()
      track.scrollTo({ left: i * track.clientWidth, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' })
    }
  }
  app.addEventListener('input', controls)
  app.addEventListener('change', controls)
  app.addEventListener('close', controls, true)
  app.addEventListener('click', e => {
    if (e.target.closest('[data-dialog]')) setTimeout(controls, 0)
    if (e.target.matches('[data-photo]')) { e.target.setAttribute('data-camera', ''); controls() }
  })
  for (const type of ['change', 'cancel']) app.addEventListener(type, e => {
    e.target.removeAttribute('data-camera'); controls()
  })
  for (const f of app.querySelectorAll('[data-step]')) f.onsubmit = e => e.preventDefault()
  function reset(b, hint = '') {
    clearTimeout(until); armed = drag = null
    b.removeAttribute('style')
    $('span', b).textContent = b.dataset.label
    controls()
    $('small', b.parentNode).textContent = hint
  }
  async function send(b) {
    if (reason(b) || !app.isConnected) return
    const f = document.getElementById(b.dataset.slider)
    if (track && (f.closest('.slide') !== slides[index] || Math.abs(track.scrollLeft - index * track.clientWidth) > 1)) return
    clearTimeout(until); armed = drag = null
    app.setAttribute('data-sending', '')
    for (const x of app.querySelectorAll('.track, .refuse, .back')) x.inert = true
    controls()
    $('span', b).textContent = 'Отправляем…'
    b.removeAttribute('style')
    const url = location.href
    try {
      const res = await fetch(f.action, { method: 'POST', body: new URLSearchParams(new FormData(f)), headers: { 'X-Order-Fresh': '1' }, signal: AbortSignal.timeout(40000) })
      const html = await res.text()
      if (!app.isConnected || url !== location.href) return
      if (!res.ok || !res.redirected || !html.includes('id="app"') || html.includes('data-load-error')) throw Error()
      history.replaceState(history.state, '', res.url)
      stopScan(); photo = null
      const positions = new Map([...app.querySelectorAll('.slide')].map(x => [x.dataset.url, x.scrollTop]))
    const active = document.activeElement
    const scope = active.closest('.slide,[data-panel]') || app
    const key = scope.dataset.url || scope.dataset.panel
    const focus = [...scope.querySelectorAll(active.localName)].indexOf(active)
    const top = window.scrollY
    htmx.swap(app, html, { swapStyle: 'outerHTML', settleDelay: 0 }, { select: '#app' })
      window.scrollTo(0, 0)
    } catch {
      if (!app.isConnected) return
      $('span', b).textContent = 'Проверяем статус…'
      // Повторять можно только чтение. До успешной сверки команда недоступна.
      for (const x of app.querySelectorAll('.track, .refuse, .back')) x.inert = false
      app.removeAttribute('data-sending'); app.removeAttribute('data-lock')
      f.reset(); f.removeAttribute('data-edited'); photo = null
      b.dataset.uncertain = '1'
      await reloadScreen()
      toast('Нет подтверждения. Проверьте статус перед повтором')
    }
  }
  for (const b of buttons) {
    b.onpointerdown = e => {
      if (e.button || !e.isPrimary || reason(b) || drag) return
      if (armed) reset(b)
      if (e.clientX - b.getBoundingClientRect().left > 60) return
      b.setPointerCapture(e.pointerId)
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY, max: b.clientWidth - 58 }
      controls()
    }
    b.onpointermove = e => {
      if (drag?.id !== e.pointerId) return
      if (Math.abs(e.clientY - drag.y) > 40) return reset(b, 'Потяните вправо')
      b.style.setProperty('--drag', Math.max(0, Math.min(drag.max, e.clientX - drag.x)) + 'px')
    }
    b.onlostpointercapture = b.onpointercancel = e => { if (drag?.id === e.pointerId) reset(b) }
    b.onpointerup = e => {
      if (drag?.id !== e.pointerId) return
      const ok = e.clientX - drag.x >= drag.max - 4 && Math.abs(e.clientY - drag.y) <= 40
      reset(b, ok ? '' : 'Потяните')
      if (ok) send(b)
    }
    b.onclick = e => {
      if (sending() || reason(b)) return
      if (e.detail) return reset(b, 'Потяните')
      if (armed === b) return send(b)
      armed = b; controls()
      $('span', b).textContent = 'Подтвердить: ' + b.dataset.label
      until = setTimeout(() => reset(b), 6000)
    }
  }
  controls()
}
// Пересчёт не заменяет форму и не отправляет настройки аренды.
function setupForecast(form) {
  if (form.dataset.bound) return
  form.dataset.bound = '1'
  let timer, revision = 0, manual = false
  const minutes = form.elements.minutes
  async function update() {
    if (!form.isConnected || document.hidden) return
    const id = ++revision, params = new URLSearchParams(new FormData(form))
    if (!manual) params.delete('minutes')
    try {
      const res = await fetch('/shift/forecast?' + params, { cache: 'no-store', signal: AbortSignal.timeout(10000) })
      const data = await res.json()
      if (id !== revision || !form.isConnected) return
      if (data.error) throw Error()
      if (!manual && document.activeElement !== minutes) minutes.value = data.duration ?? ''
      for (const el of document.querySelectorAll('[data-calc]')) {
        const key = el.dataset.calc
        el.textContent = data[key]
        if (key === 'warning') el.hidden = !data.warning
      }
    } catch {
      if (id !== revision || !form.isConnected) return
      $('[data-calc=gain]').textContent = '—'
      $('[data-calc=paid]').textContent = 'Проверьте значения и связь'
      $('[data-calc=compare]').textContent = ''
    }
  }
  form.onsubmit = e => { e.preventDefault(); update() }
  form.oninput = e => {
    revision++
    if (e.target === minutes) manual = !!minutes.value
    clearTimeout(timer)
    timer = setTimeout(update, 220)
  }
  form.refreshForecast = update
}
setInterval(() => $('[data-forecast]')?.refreshForecast?.(), 30000)
document.addEventListener('visibilitychange', () => $('[data-forecast]')?.refreshForecast?.())
