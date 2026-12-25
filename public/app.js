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
  if (loading || gesture || !app?.dataset.live || occupied() || $('details[open]')) return
  refreshedAt = Date.now()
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
  const far = $('[data-far-lat]')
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
  return document.hidden || stream || photo || $('dialog[open], [data-cell][aria-busy], .htmx-request, [data-edited], [data-scan]:not([hidden])')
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
})
document.addEventListener('touchstart', e => {
  cancelPull()
  if (loading || scrollY > 0 || e.touches.length !== 1 || occupied() ||
      e.target.closest('button,input,textarea,select,label,form,dialog,video,nav,[contenteditable],[data-cell]')) return
  const { clientX: x, clientY: y } = e.touches[0]
  if (x > 20 && x < innerWidth - 20) gesture = { x, y }
}, { passive: true })
document.addEventListener('touchmove', e => {
  if (!gesture) return
  if (e.touches.length !== 1 || scrollY > 0 || !e.cancelable || occupied()) return cancelPull()
  const dy = e.touches[0].clientY - gesture.y, dx = Math.abs(e.touches[0].clientX - gesture.x)
  if (dy <= 0 || dx >= dy) return cancelPull()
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
async function reloadScreen() {
  if (loading || occupied()) return
  loading = true
  refreshedAt = Date.now()
  const app = $('#app'), url = location.href
  indicator('loading', 'Загрузка…')
  try {
    const response = await fetch(url, { headers: { 'X-Order-Fresh': '1' }, cache: 'no-store', signal: AbortSignal.timeout(40000) })
    const html = await response.text()
    if (!app.isConnected || location.href !== url || occupied()) return indicator('', '')
    if (!response.ok || !html.includes('id="app"') || html.includes('data-load-error')) throw Error()
    if (response.redirected || !document.documentElement.dataset.v || response.headers.get('X-App') !== document.documentElement.dataset.v) {
      location.replace(response.url)
      return
    }
    htmx.swap(app, html, { swapStyle: 'outerHTML', settleDelay: 0 }, { select: '#app' })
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
    if (!banner.isConnected) return
    if (!response.ok || !html.includes('id="app"') || html.includes('data-load-error') || html.includes('data-card-refresh')) throw Error()
    htmx.swap('#app', html, { swapStyle: 'outerHTML', settleDelay: 0 }, { select: '#app' })
  } catch {
    banner.classList.add('bad')
    banner.textContent = 'Не удалось обновить карточку. Данные могут устареть. Потяните экран вниз для повтора.'
  } finally { delete banner.dataset.loading }
}

function ready() {
  const app = $('#app'), banner = $('[data-card-refresh]')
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
    const img = $('[data-preview]')
    if (img.src) URL.revokeObjectURL(img.src)
    img.src = URL.createObjectURL(photo); img.hidden = false
    $('[data-share]').hidden = !navigator.canShare?.({ files: [photo] })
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
