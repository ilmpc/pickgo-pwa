import { ShiftTotals, currentWindow, day, estimate, forecast, remaining, rentals, rentalStart, timestamp, type Totals } from './earnings'
import { Hono, type Context } from 'hono'
import { getCookie } from 'hono/cookie'
import type { Store, Session } from './db'
import { RpcError, liveCall, type Call, type LentaMeta } from './rpc'
import { Courier, findStores, getShift, setStore, startShift, stopShift } from './courier'
import * as m from './model'
import { CardCache } from './cards'
import { diff, snapshot, type Notice } from './watch'
import { validSub, type Push } from './push'
import * as v from './views'
import { STATIC, VERSION } from './static'

export type Config = { origin: string, api: string, write: boolean, login?: string, pass?: string, fetch?: typeof fetch, meta?: LentaMeta }
const ME = 'me'
type Env = { Variables: { s: Session } }
type C = Context<Env>
type Flash = { text: string, bad?: boolean }

const enc = encodeURIComponent
const orderUrl = (t: string, o: string) => `/tasks/${enc(t)}/orders/${enc(o)}`

export function createApp(store: Store, push: Push, cfg: Config) {
  const app = new Hono<Env>()
  const flashes = new Map<string, Flash>()
  const branches = new Map<string, { tasks: boolean, at: number }>()
  const lastLists = new Map<string, { lists: m.Lists, at: number }>()
  let listsExpiry: ReturnType<typeof setTimeout> | undefined
  function retainLists(s: Session, cr: Courier, lists: m.Lists) {
    cards.sync(cr, m.deliveries(lists))
    lastLists.set(s.id, { lists, at: Date.now() })
    clearTimeout(listsExpiry)
    listsExpiry = setTimeout(() => lastLists.clear(), 300_000)
    listsExpiry.unref()
  }
  const cards = new CardCache()
  const pages = new Map<string, Promise<Response>>()
  const pending = new Map<string, Promise<RowResult>>()
  const locks = new Map<string, Promise<unknown>>()

  /** Один запрос на сессию одновременно: двойное нажатие увидит уже новый статус. */
  async function lock<T>(id: string, fn: () => Promise<T>): Promise<T> {
    const run = (locks.get(id) || Promise.resolve()).then(fn, fn)
    const tail = run.catch(() => {})
    locks.set(id, tail)
    try { return await run } finally { if (locks.get(id) === tail) locks.delete(id) }
  }
  /** Отказы Ленты видны в логе контейнера. Параметры не пишем: в них могут быть данные клиента. */
  const logged = (call: Call): Call => async (method, params) => {
    try { return await call(method, params) } catch (e) {
      if (e instanceof RpcError) console.error('lenta', method, e.kind, ['orderGet', 'getCourierTaskOrder'].includes(method) ? '' : e.message.slice(0, 200), e.trace)
      throw e
    }
  }
  const call = (s: Session): Call => logged(liveCall({ url: cfg.api, device: s.device, token: s.token, write: cfg.write, fetch: cfg.fetch, meta: cfg.meta }))
  async function courier(s: Session): Promise<Courier> {
    const known = branches.get(s.id)
    if (known && Date.now() - known.at < 300e3) return new Courier(call(s), known.tasks)
    const c = await Courier.open(call(s))
    if (known && known.tasks !== c.tasks) { lastLists.delete(s.id); cards.clear(); s.snapshot = null; s.last = '' }
    branches.set(s.id, { tasks: c.tasks, at: Date.now() })
    return c
  }
  const canWrite = (_s: Session) => cfg.write

  const ctx = (s: Session | null, path = ''): v.Ctx => {
    const flash = s && flashes.get(s.id)
    if (s) flashes.delete(s.id)
    return { cards, write: !s || canWrite(s), flash: flash || null, path }
  }
  const html = (c: C, node: any, status: 200 | 404 = 200) => c.html('<!doctype html>' + node.toString(), status)
  const go = (c: C, url: string, flash?: Flash) => {
    if (flash && c.var.s) flashes.set(c.var.s.id, flash)
    // После команды обычный 303 оставил бы в истории её адрес. Для GET, в том числе при возврате «назад», нужен сам документ.
    if (c.req.method === 'GET' || !c.req.header('HX-Request')) return c.redirect(url, 303)
    c.header('HX-Location', JSON.stringify({ path: url, target: '#app', select: '#app', swap: 'outerHTML show:window:top' }))
    return c.body(null, 204)
  }
  /**
   * Сессия одна на сервер, вход по LOGIN и PASS. Посторонних не пускает Caddy по сертификату.
   * Вход не чаще раза в минуту, чтобы не заблокировать учётную запись. Вызывать под lock(ME).
   */
  let entered = 0, refusal: RpcError | null = null
  const mayEnter = () => Date.now() - entered > 60e3
  async function enter(): Promise<Session> {
    const old = store.byId(ME)
    if (old && !old.dead) return old
    if (!cfg.login || !cfg.pass) throw new RpcError('bad', 'На сервере не заданы LOGIN и PASS')
    if (!mayEnter()) throw refusal || new RpcError('auth', 'Лента закрыла сессию сразу после входа. Повторите через минуту')
    entered = Date.now()
    try {
      const device = old?.device || crypto.randomUUID()
      const { token } = await logged(liveCall({ url: cfg.api, device, write: false, fetch: cfg.fetch, meta: cfg.meta }))('authTokenGet', { username: cfg.login, password: cfg.pass })
      if (typeof token !== 'string' || !token) throw new RpcError('bad', 'Лента не выдала сессию')
      refusal = null
      branches.delete(ME); cards.clear(); lastLists.clear()
      const s: Session = { last: '', snapshot: null, seen: Date.now(), ...old, id: ME, device, token, dead: false }
      store.save(s)
      return s
    } catch (e) {
      if (e instanceof RpcError) refusal = e
      throw e
    }
  }

  // ---- Общие правила ----
  app.use('*', async (c, next) => {
    await next()
    if (!c.res.headers.has('Cache-Control')) c.header('Cache-Control', 'no-store')
    c.header('Content-Security-Policy', "default-src 'self'; img-src 'self' blob: data:; media-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'")
    c.header('X-Content-Type-Options', 'nosniff')
    c.header('X-App', VERSION)
    c.header('Referrer-Policy', 'no-referrer')
    c.header('Permissions-Policy', 'camera=(self), geolocation=(self), microphone=()')
  })
  app.get('/health', c => { store.db.query('SELECT 1').get(); return c.json({ ok: true }) })
  for (const [name, file] of Object.entries(STATIC)) app.get('/' + name, () => new Response(Bun.file(file), { headers: { 'Cache-Control': 'no-cache' } }))

  // Одинаковые GET одной сессии объединяем до общей очереди. После POST
  // следующий GET уже не должен присоединяться к прежнему чтению.
  app.use('*', async (c, next) => {
    if (c.req.method !== 'GET') pages.clear()
    if (c.req.method !== 'GET' || !/^\/tasks(?:\/[^/]+(?:\/orders\/[^/]+)?)?$/.test(c.req.path)) return next()
    const key = JSON.stringify([c.req.url, c.req.header('X-Order-Fresh')])
    const running = pages.get(key)
    if (running) return (await running).clone()
    const page = next().then(() => c.res)
    pages.set(key, page)
    try { await page } finally { if (pages.get(key) === page) pages.delete(key) }
  })

  app.use('*', async (c, next) => {
    if (c.req.method !== 'GET' && c.req.header('origin') !== cfg.origin) return c.text('Forbidden', 403)
    if (c.req.method === 'POST' && c.req.path.endsWith('/pickup/row') || c.req.method === 'GET' && c.req.path === '/shift/estimate') {
      // Строки и оценка заработка не меняют сессию. Под общей блокировкой только вход.
      c.set('s', await lock(ME, enter))
      return next()
    }
    return lock(ME, async () => {
      // Переход статуса и старые формы не обгоняют начатое изъятие.
      if (c.req.method === 'POST') await Promise.allSettled(pending.values())
      const s = await enter()
      s.seen = Date.now()
      c.set('s', s)
      await next()
      store.save(s)
    }) as any
  })
  app.onError((e, c) => {
    const s = c.get('s') as Session | undefined
    if (!(e instanceof RpcError)) { console.error(e instanceof Error ? e.stack : e); e = new RpcError('bad', 'Внутренняя ошибка приложения') }
    const err = e as RpcError
    if (err.kind === 'auth' && s) {
      s.dead = true; store.save(s)
      // Следующий запрос войдёт заново. Команды сами не повторяются.
      if (c.req.method === 'GET' && mayEnter()) return c.redirect(c.req.path + new URL(c.req.url).search, 303)
    }
    return html(c as C, <v.Failure ctx={ctx(s || null, c.req.method === 'GET' ? c.req.path : '/tasks')} error={err} />)
  })

  /** Выполняет запись, пишет исход в журнал и превращает отказ в сообщение. true — сервер подтвердил. */
  async function command(s: Session, subject: string, action: string, fn: () => Promise<unknown>): Promise<Flash | null> {
    if (!canWrite(s)) return { bad: true, text: 'Приложение работает в режиме чтения. Выполните действие в штатном приложении' }
    try {
      await fn()
      store.log(s.id, subject, action, 'ok')
      return null
    } catch (e) {
      if (!(e instanceof RpcError)) { store.log(s.id, subject, action, 'error'); throw e }
      store.log(s.id, subject, action, e.kind)
      if (e.kind === 'auth') throw e
      if (e.kind === 'network') return { bad: true, text: 'Связь прервалась после отправки. Ниже статус из Ленты. Проверьте его, прежде чем повторять' }
      return { bad: true, text: e.message + (e.trace ? ` · обращение ${e.trace}` : '') }
    } finally {
      // Даже при потере ответа запись могла пройти. Старый запрос в фоне
      // не должен вернуть карточку в кеш после смены состояния.
      cards.invalidate(subject)
      if (subject === 'shift' || action === 'deliver') resetBadge()
    }
  }
  const remember = (s: Session, o: m.Order) => {
    if (s.snapshot) s.snapshot[`${o.taskId}/${o.id}`] = { state: o.state, held: !!m.stop(o) && o.state !== 'CANCELED', number: o.number, url: orderUrl(o.taskId, o.id) }
  }

  app.get('/', async c => {
    const s = c.var.s
    const cr = await courier(s), lists = await cr.lists()
    retainLists(s, cr, lists)
    const way = m.deliveries(lists).filter(t => !t.rework).flatMap(t => t.orders.filter(m.travelling))
    const o = way.find(x => orderUrl(x.taskId, x.id) === s.last) || m.nextStop(way)
    return go(c, o ? orderUrl(o.taskId, o.id) : s.last || '/tasks')
  })

  // ---- Смена ----
  /** Часовой пояс телефона ставит app.js. */
  const zone = (c: C) => {
    const tz = getCookie(c, 'tz') || ''
    try { new Intl.DateTimeFormat('ru', { timeZone: tz }); return tz } catch { return 'Europe/Moscow' }
  }
  const totals = new ShiftTotals(store)
  let badge: { at: number, data: Totals | null } | undefined
  let reading: Promise<Totals | null> | undefined
  let revision = 0
  function resetBadge() { badge = undefined; reading = undefined; revision++ }
  // Значок догружается отдельно, чтобы сверка вручений не задерживала рейс и команды.
  app.get('/shift/estimate', async c => {
    const s = c.var.s
    if (!badge || Date.now() - badge.at > 30000) {
      const version = revision
      reading ??= courier(s).then(cr => totals.read(cr, s.id)).finally(() => { if (revision === version) reading = undefined })
      const data = await reading
      if (revision !== version) return c.json({ amount: null })
      badge = { at: Date.now(), data }
    }
    const data = badge.data
    if (!data) return c.json({ amount: null })
    const { total, used } = estimate(data.count, data.weight, data.rental, [], data.from, Date.now())
    return c.json({ amount: v.rub(total), warning: v.rentalWarning(used) })
  })
  app.post('/shift/rental', async c => {
    const f = await c.req.parseBody(), key = String(f.key), from = Number(f.from)
    const raw = String(f.mileage || '').trim().replace(',', '.')
    const start = f.start ? rentalStart(String(f.start), from) : from
    if (!Number.isFinite(start) || start > Date.now() || !badge?.data || from !== badge.data.from || !rentals.some(x => x.key === key) || raw && !/^\d{1,4}(?:\.\d{1,2})?$/.test(raw))
      return go(c, '/shift', { bad: true, text: 'Проверьте смену, пакет и пробег' })
    store.setRental(from, { key, start, mileage: raw ? Number(raw) : null })
    resetBadge()
    return go(c, '/shift')
  })
  // Локальный прогноз не обращается к Ленте и не записывает введённые значения.
  app.get('/shift/forecast', c => {
    const d = badge?.data, q = c.req.query(), now = Date.now()
    if (!d || d.from !== Number(q.from)) return c.json({ error: 'Сверьте смену жестом вниз' })
    const orders = Number(q.orders), minutes = q.minutes ? Number(q.minutes) : null, km = Number((q.km || '0').replace(',', '.'))
    if (!Number.isInteger(orders) || orders < 1 || orders > 100 || minutes !== null && (!Number.isInteger(minutes) || minutes < 0 || minutes > 1440)
      || !Number.isFinite(km) || km < 0 || km > 2000) return c.json({ error: 'Проверьте число заказов, минуты и километры' })
    const f = forecast(d.rental, d.from, now, d.count, orders, minutes, km)
    const result = estimate(d.count, d.weight, d.rental, [], d.from, now)
    return c.json(v.projection(f, result))
  })
  app.get('/shift', async c => {
    const s = c.var.s
    if (!canWrite(s)) return html(c, <v.ShiftPage ctx={ctx(s, '/shift')} shift={null} />)
    const shift = await getShift(call(s), zone(c))
    if (!shift.active) { resetBadge(); return html(c, <v.ShiftPage shift={shift} ctx={ctx(s, '/shift')} />) }
    const cr = await courier(s).catch(() => null)
    const [data, left] = await Promise.all([
      totals.read(cr, s.id, shift), cr ? cr.lists().then(remaining).catch(() => null) : null,
    ])
    resetBadge()
    badge = { at: Date.now(), data }
    return html(c, <v.ShiftPage shift={shift} ctx={ctx(s, '/shift')} totals={data} left={left} />)
  })
  app.post('/shift', async c => {
    const s = c.var.s, f = await c.req.parseBody(), now = await getShift(call(s), zone(c))
    if (now.active) return go(c, '/tasks', { text: 'Смена уже идёт' })
    const picked = String(f.end || ''), lunch = now.lunches.find(l => l.value === f.lunch)
    // Длительность пересчитывается здесь: форма могла пролежать открытой.
    const end = picked.startsWith('h') ? now.durations.find(d => 'h' + d.hours === picked)?.end : now.ends.find(e => e.value === picked)?.value
    const number = now.number ? '' : String(f.number || '').trim().toUpperCase()
    const miss = now.unsupported || !now.courier && 'В профиле не роль курьера' || !now.isCar && !now.car && 'Лента не предлагает машину. Начните смену в штатном приложении'
      || !end && 'Выберите длительность или время окончания' || !now.number && now.car?.needNumber && !number && 'Введите госномер' || now.lunches.length && !lunch && 'Выберите перерыв'
    if (miss) return go(c, '/shift', { bad: true, text: miss })
    let result: Awaited<ReturnType<typeof startShift>> | undefined
    const bad = await command(s, 'shift', 'start', async () => {
      result = await startShift(call(s), { transport: now.isCar ? '' : now.car!.name, number, end: end!, lunch: lunch?.value })
    })
    if (bad) return go(c, '/shift', bad)
    if (!result!.active) return go(c, '/shift', { bad: true, text: result!.unsupported || result!.message || 'Лента не подтвердила начало смены' })
    return go(c, '/tasks', { text: 'Смена началась' })
  })

  app.post('/shift/stop', async c => {
    const s = c.var.s
    if (!(await getShift(call(s))).active) return go(c, '/shift', { text: 'Смена уже закончена' })
    let after: Awaited<ReturnType<typeof stopShift>> | undefined
    const bad = await command(s, 'shift', 'stop', async () => { after = await stopShift(call(s)) })
    if (bad) return go(c, '/shift', bad)
    return go(c, '/shift', after!.active ? { bad: true, text: after!.message || 'Лента не закончила смену. Она всё ещё идёт' } : { text: 'Смена закончена' })
  })

  app.get('/shift/store', async c => {
    const s = c.var.s
    if (!canWrite(s)) return go(c, '/shift')
    const now = await getShift(call(s)), q = String(c.req.query('q') || '').trim().slice(0, 40)
    if (now.active || !now.stores.length) return go(c, '/shift', { bad: true, text: now.active ? 'Во время смены магазин не меняется' : 'Лента не прислала список магазинов' })
    return html(c, <v.StorePage ctx={ctx(s, '/shift')} shift={now} q={q} found={findStores(now.stores, q)} />)
  })
  app.post('/shift/store', async c => {
    const s = c.var.s, id = String((await c.req.parseBody()).id || ''), now = await getShift(call(s)), store = now.stores.find(x => x.id === id)
    if (now.active) return go(c, '/shift', { bad: true, text: 'Во время смены магазин не меняется' })
    if (!store) return go(c, '/shift/store', { bad: true, text: 'Такого магазина нет в списке Ленты' })
    let after: Awaited<ReturnType<typeof setStore>> | undefined
    const bad = await command(s, 'shift', 'store', async () => { after = await setStore(call(s), id) })
    // Настройки и списки заказов могли относиться к прежнему магазину.
    branches.delete(s.id); lastLists.delete(s.id); cards.clear(); s.snapshot = null; s.last = ''
    if (bad) return go(c, '/shift', bad)
    return go(c, '/shift', after!.hubId === id ? { text: `Магазин: ${after!.hub || store.name}` } : { bad: true, text: 'Лента не подтвердила смену магазина. Проверьте, какой указан ниже' })
  })

  // ---- Заказы ----
  app.get('/tasks', async c => {
    const s = c.var.s
    s.last = ''
    let lists: m.Lists, notices: Notice[] = [], stale = 0
    try {
      const cr = await courier(s)
      lists = await cr.lists()
      retainLists(s, cr, lists)
      const snap = snapshot(lists)
      notices = diff(s.snapshot, snap)
      s.snapshot = snap
    } catch (e) {
      const known = lastLists.get(s.id)
      if (!(e instanceof RpcError) || e.kind !== 'network' || !known || Date.now() - known.at >= 300_000) throw e
      lists = known.lists; stale = known.at
    }
    // Смена нужна только чтобы объяснить пустой список.
    const shift = canWrite(s) && !stale && !lists.ready.length && !lists.way.length ? await getShift(call(s)).catch(() => null) : null
    return html(c, <v.TasksPage ctx={ctx(s, '/tasks')} lists={lists} notices={notices} stale={stale} offShift={shift ? !shift.active : false} />)
  })

  // Только идентификаторы текущего рейса. Никаких данных карточек в сессии.
  const stops = new Set<string>()
  app.post('/current', async c => {
    const { url } = await c.req.json()
    if (stops.has(url)) c.var.s.last = url
    return c.json({ ok: true })
  })
  app.get('/tasks/:t', trip)
  /** Ячейки нужны только на погрузке. null — список не получен. */
  async function cellsFor(cr: Courier, orders: m.Order[]) {
    const ids = orders.filter(o => m.pickingUp(o, cr.tasks)).map(o => o.id)
    try { return await cr.cells(ids) } catch (e) { if (e instanceof RpcError && e.kind === 'rpc') return null; throw e }
  }
  const left = (cells: Map<string, m.Cell[]> | null, id: string) => (cells?.get(id) || []).reduce((n, x) => n + x.left, 0)

  app.post('/tasks/:t/depart', async c => {
    const s = c.var.s, cr = await courier(s), t = await cr.task(c.req.param('t')), url = '/tasks/' + enc(t.id)
    const { docs, bags, manifest } = await c.req.parseBody()
    if (manifest && manifest !== m.manifest(t)) return go(c, url, { bad: true, text: 'Состав рейса изменился. Проверьте заказы' })
    if (t.id !== c.req.param('t')) throw new RpcError('bad', v.GONE)
    const active = m.loadingOrders(t), going = active.filter(o => m.allowed(o, cr.tasks).includes('depart'))
    const cells = await cellsFor(cr, going), wait = active.filter(o => !going.includes(o) || left(cells, o.id))
    if (!active.length) return go(c, url, { text: 'Все погруженные заказы уже в пути' })
    if (wait.length) return go(c, url, { bad: true, text: 'Ещё не погружены: № ' + wait.map(o => m.shortNumber(o.number)).join(', № ') })
    if (!cells && !bags) return go(c, url, { bad: true, text: 'Ячейки не загрузились. Подтвердите, что все пакеты у вас' })
    const details = await Promise.all(going.map(o => cr.order(t.id, o.id)))
    for (const [i, detail] of details.entries()) {
      const listed = going[i]!
      const check = { ...detail, paid: detail.paid ?? listed.paid }
      if (check.id !== listed.id || check.state !== listed.state || !m.allowed(check, cr.tasks).includes('depart'))
        return go(c, url, { bad: true, text: m.stop(check) || 'Состояние заказа изменилось. Проверьте рейс' })
    }
    if ([...going, ...details].some(o => o.b2b) && !docs) return go(c, url, { bad: true, text: 'Подтвердите, что взяли документы для B2B' })
    let failed: string[] = []
    const bad = await command(s, 'task ' + t.id, 'depart', async () => { failed = await cr.departAll(t) })
    const fresh = await cr.task(t.id)
    fresh.orders.forEach(o => remember(s, o))
    // Часть заказов могла не уехать, даже если вызов прошёл без ошибки.
    failed = [...new Set([...failed, ...going.filter(g => !fresh.orders.some(o => g.id === o.id && ['DELIVERING', 'WAITING_CLIENT'].includes(o.state))).map(o => o.number)])]
    return go(c, url, bad || (failed.length ? { bad: true, text: `Не удалось начать доставку: № ${failed.map(m.shortNumber).join(', № ')}. Проверьте статус перед повтором` } : { text: 'Вы начали доставку' }))
  })

  type Loaded = { cr: Courier, o: m.Order, task: m.Task | null, url: string, gone: boolean }
  async function load(c: C, display = false): Promise<Loaded> {
    const cr = await courier(c.var.s), t = c.req.param('t')!, id = c.req.param('o')!
    const [o, task] = await Promise.all([display ? cards.read(cr, t, id) : cr.order(t, id), cr.task(t).catch(e => { if (e instanceof RpcError && e.kind === 'rpc') return null; throw e })])
    // Признак оплаты приходит в краткой карточке рейса.
    const order = o.paid === null ? { ...o, paid: task?.orders.find(x => x.id === id)?.paid ?? null } : o
    const listed = task?.orders.find(x => x.id === id)
    const gone = !listed || task?.id !== t
    if (listed && c.req.method !== 'GET' && (listed.state !== o.state || listed.paid === false && !m.stop(order) && o.state !== 'RETURNING'))
      throw new RpcError('bad', 'Данные заказа изменились. Проверьте статус и оплату')
    if (gone || m.CLOSED.includes(order.state)) cards.invalidate('order ' + id)
    if (gone && c.req.method !== 'GET') throw new RpcError('bad', v.GONE)
    const url = orderUrl(t, id)
    return { cr, o: order, task, url, gone }
  }
  const O = '/tasks/:t/orders/:o'

  // Один локальный запрос для всех строк, без повторного обращения к Ленте.
  app.get('/order-previews', c => c.json(cards.previews().map(e => ({
    url: orderUrl(e.taskId, e.id), pending: !!e.pending, comment: !!e.order?.comment,
    route: e.order && v.hasDestination(e.order) ? v.mapUrl(e.order) : null,
  }))))

  // Работает и при нажатии до завершения фонового запроса.
  app.get(O + '/route', async c => {
    const t = c.req.param('t')!, id = c.req.param('o')!, entry = cards.get(t, id)
    let o = entry?.order || await entry?.pending
    if (!o) {
      const current = await load(c, true)
      if (current.gone) throw new RpcError('bad', v.GONE)
      o = current.o
    }
    if (!v.hasDestination(o)) throw new RpcError('bad', 'Лента не прислала адрес для маршрута')
    return c.redirect(v.mapUrl(o), 302)
  })

  async function trip(c: C) {
    const s = c.var.s, t = c.req.param('t')!, id = c.req.param('o')
    const entry = id && cards.get(t, id)
    if (entry && entry.order && !c.req.query('row') && !c.req.header('X-Order-Fresh') && !flashes.has(s.id)) {
      return html(c, <v.TripPage ctx={ctx(s, '/tasks')} orders={[entry.order]} tasks={entry.tasks} index={0} preview />)
    }
    const cr = await courier(s)
    const task = await cr.task(t).catch(e => {
      if (e instanceof RpcError && e.kind === 'rpc' && /нет в|not found|не найден/i.test(e.message)) return null
      throw e
    })
    if (!task || task.id !== t || !task.orders.length || id && !task.orders.some(o => o.id === id)) {
      s.last = ''
      if (id) cards.invalidate('order ' + id)
      return html(c, <v.Missing ctx={ctx(s, '/tasks')} />)
    }
    if (!id && m.loadingOrders(task).length) { s.last = '/tasks/' + enc(t); return pickup(c, task) }
    const current = task.orders.find(x => x.id === id) || m.nextStop(task.orders) || task.orders[0]!
    s.last = orderUrl(t, current.id)
    const orders = m.travelling(current) || m.CLOSED.includes(current.state) ? task.orders : [current]
    stops.clear()
    orders.forEach(o => stops.add(orderUrl(t, o.id)))
    const counts = new Map<string, number>()
    // Сохраняем порядок даже при отказе чтения одной соседней карточки.
    let cursor = 0
    const details = orders.slice()
    const unavailable = new Set<string>()
    await Promise.all(Array.from({ length: Math.min(3, orders.length) }, async () => {
      while (cursor < orders.length) {
        const i = cursor++, listed = orders[i]!
        try {
          const o = await cards.read(cr, t, listed.id)
          details[i] = { ...o, paid: listed.paid === false ? false : o.paid ?? listed.paid }
          if (listed.state !== o.state) {
            unavailable.add(o.id)
            if (m.CLOSED.includes(listed.state)) details[i]!.state = listed.state
          }
          if (listed.id === current.id) remember(s, details[i]!)
          if (!m.CLOSED.includes(o.state)) counts.set(o.id, await cr.packages(o.id).catch(() => 0))
        } catch (e) {
          if (listed.id === current.id && !m.CLOSED.includes(listed.state)) throw e
          unavailable.add(listed.id)
        }
      }
    }))
    const row = c.req.query('row')
    return html(c, <v.TripPage ctx={ctx(s, '/tasks')} orders={details} tasks={cr.tasks} index={orders.indexOf(current)}
      counts={counts} unavailable={unavailable} row={row && /^cell-\d+-\d+$/.test(row) ? row : ''} />)
  }
  app.get(O, trip)
  const DONE: Record<m.Action, string> = { take: 'Вы забираете заказ', extracted: 'Пакеты у вас', depart: 'Вы начали доставку', arrive: 'Клиент получит уведомление', deliver: 'Заказ вручён', handback: 'Ждём, пока сборщик примет возврат' }
  /** Переход статуса: сверка с экраном, запись, повторное чтение. */
  async function transition(c: C, a: m.Action, l: Loaded, form: Record<string, any>) {
    const s = c.var.s, { cr, o, url } = l
    if (form.state !== o.state) return go(c, url, { bad: true, text: 'Статус заказа уже изменился. Проверьте карточку' })
    if (!m.allowed(o, cr.tasks).includes(a)) return go(c, url, { bad: true, text: m.stop(o) || 'Сейчас это действие недоступно' })
    if (a === 'depart' || a === 'extracted') {
      const cells = await cellsFor(cr, [o])
      if (left(cells, o.id)) return go(c, url + '/pickup', { bad: true, text: 'В ячейках остались пакеты этого заказа' })
      if (!cells && a === 'extracted') return go(c, url, { bad: true, text: 'Не удалось проверить ячейки. Потяните экран вниз, чтобы проверить заказ' })
      if (!cells && a === 'depart' && !form.bags) return go(c, url, { bad: true, text: 'Ячейки не загрузились. Подтвердите, что все пакеты у вас' })
    }
    if (a === 'depart' && o.b2b && !form.docs) return go(c, url, { bad: true, text: 'Подтвердите, что взяли документы' })
    if (a === 'depart' && l.task && m.loadingOrders(l.task).some(x => x.id !== o.id))
      return go(c, '/tasks/' + enc(o.taskId), { bad: true, text: 'Выехать можно только со всем рейсом' })
    const bad = await command(s, 'order ' + o.id, a, () => cr.setState(o, a))
    const fresh = await cr.order(o.taskId, o.id).catch(() => null)
    if (fresh) remember(s, { ...fresh, paid: fresh.paid ?? o.paid })
    if (bad) return go(c, url, bad)
    if (a === 'deliver' && fresh && !['DELIVERED', 'FINISHED', 'RETURNING', 'RETURN_GOODS'].includes(fresh.state))
      store.log(s.id, 'order ' + o.id, 'delivery-unconfirmed', 'ok')
    if (!fresh || fresh.state !== m.TARGET[a] && !(a === 'deliver' && ['FINISHED', 'RETURNING', 'RETURN_GOODS'].includes(fresh.state))) {
      return go(c, url, { bad: true, text: 'Лента не подтвердила изменение. Проверьте статус перед повтором' })
    }
    if (a === 'take' || a === 'extracted') return go(c, '/tasks/' + enc(o.taskId), { text: DONE[a] })
    if (a === 'deliver') {
      totals.record({ ...fresh, weight: fresh.weight || o.weight, hasReturns: fresh.hasReturns || o.items.some(i => i.returned > 0) })
      if (fresh.state === 'RETURNING' || fresh.state === 'RETURN_GOODS') store.log(s.id, 'order ' + o.id, 'delivery-return', 'ok')
      const next = m.nextStop(l.task?.orders || [], o.id)
      const partial = fresh.state === 'RETURNING'
      return go(c, next ? orderUrl(o.taskId, next.id) : partial ? url : '/tasks',
        { text: partial ? 'Вручение подтверждено. Верните остальное сборщику' : `Заказ № ${m.shortNumber(o.number)} вручён` })
    }
    return go(c, url, { text: DONE[a] })
  }

  // ---- Выдача из ячеек ----
  async function pickup(c: C, known?: m.Task) {
    const cr = await courier(c.var.s), task = known || await cr.task(c.req.param('t')!)
    cards.sync(cr, [task], task.id)
    const orders = task.orders.filter(o => m.pickingUp(o, cr.tasks))
    const [cells, packages] = await Promise.all([
      cellsFor(cr, orders),
      Promise.all(orders.map(o => cr.packages(o.id).catch(e => { if (e instanceof RpcError && e.kind === 'rpc') return 0; throw e }))),
    ])
    // В кратком списке сборщика может не быть. Берём контакт из уже запущенной предзагрузки.
    await Promise.all(task.orders.map(async o => {
      if (o.picker.phone) return
      const entry = cards.get(task.id, o.id)
      const full = await entry?.pending?.catch(() => undefined) || entry?.order
      if (full?.id === o.id) o.picker = full.picker
    }))
    const groups = orders.map((o, i) => ({ o, cells: cells?.get(o.id) || [], packages: packages[i]! }))
    return html(c, <v.PickupPage ctx={ctx(c.var.s, '/tasks')} task={task} groups={groups} tasks={cr.tasks} manual={!cells} />)
  }
  app.get('/tasks/:t/pickup', c => pickup(c))
  app.get(O + '/pickup', c => pickup(c))

  type RowResult = { left?: number, message?: string, unknown?: boolean }
  app.post(O + '/pickup/row', async c => {
    const s = c.var.s, t = c.req.param('t')!, id = c.req.param('o')!, f = await c.req.parseBody()
    const key = String(f.key), count = Number(f.count)
    const row = JSON.stringify([id, key])
    const running = pending.get(row)
    if (running) return c.json(await running)
    async function extract(): Promise<RowResult> {
      const cr = await courier(s)
      const read = async () => (await cr.cells([id])).get(id)?.find(x => m.cellKey(x) === key)
      const [task, cell] = await Promise.all([cr.task(t, true), read()])
      const o = task.orders.find(x => x.id === id)
      if (!o || !m.pickingUp(o, cr.tasks) || m.stop(o)) return { message: 'Заказ недоступен. Потяните экран вниз, чтобы проверить рейс' }
      if (!cell || cell.codes.length || cell.total !== Number(f.total)) return { message: 'Ячейка изменилась. Потяните экран вниз, чтобы проверить рейс' }
      // Отправляем только весь текущий остаток. Повтор старой формы ничего не добавит.
      if (f.check || !cell.left || count !== cell.left || !Number.isSafeInteger(count)) {
        return { left: cell.left, message: cell.left ? 'Остались пакеты. Проверьте ячейку' : undefined }
      }
      const bad = await command(s, 'order ' + id, 'cell', () => cr.extractCount(id, cell, count))
      if (!bad) return { left: 0 }
      // Даже при потере ответа запись могла пройти. Не повторяем её автоматически.
      const current = await read()
      if (!current || current.total !== cell.total) return { unknown: true }
      return { left: current.left, message: current.left ? 'Не забрано. ' + bad.text : undefined }
    }
    const job = extract().catch(async (e): Promise<RowResult> => {
      if (e instanceof RpcError && e.kind === 'auth') {
        const current = store.byId(ME)
        if (current?.token === s.token) { current.dead = true; store.save(current) }
      }
      return { unknown: true }
    })
    pending.set(row, job)
    try { return c.json(await job) } finally { pending.delete(row) }
  })
  app.post(O + '/pickup', async c => {
    const { cr, o, url } = await load(c), f = await c.req.parseBody(), back = url + '/pickup', s = c.var.s
    const ready = m.pickingUp(o, cr.tasks)
    if (!ready || m.stop(o)) return go(c, url, { bad: true, text: m.stop(o) || 'Сейчас заказ нельзя изымать' })
    const cells = (await cr.cells([o.id])).get(o.id) || []
    if (f.code !== undefined) {
      const code = String(f.code).trim(), cell = cells.find(x => x.codes.includes(code))
      if (!code) return go(c, back, { bad: true, text: 'Введите код со стикера' })
      if (!cell) return go(c, back, { bad: true, text: 'Этого пакета нет в заказе. Оставьте его в ячейке' })
      if (cell.taken.includes(code)) return go(c, back, { bad: true, text: 'Этот пакет уже отсканирован' })
      return go(c, back, await command(s, 'order ' + o.id, 'package', () => cr.extractCode(o.id, cell, code)) || { text: `Пакет ${code} у вас` })
    }
    const cell = cells[Number(f.cell)], count = Number(f.count)
    if (!cell || `${cell.type}/${cell.rack}/${cell.number}` !== f.key) return go(c, back, { bad: true, text: 'Состав ячеек изменился. Проверьте список' })
    if (f.found) return go(c, back, await command(s, 'order ' + o.id, 'found', () => cr.found(o.id, cell)) || { text: 'Отметили найденные пакеты' })
    if (cell.codes.length) return go(c, back, { bad: true, text: 'Для этой ячейки нужны коды пакетов' })
    if (!Number.isInteger(count) || count < 1 || count > cell.left) return go(c, back, { bad: true, text: 'Проверьте количество пакетов' })
    return go(c, back, await command(s, 'order ' + o.id, 'cell', () => cr.extractCount(o.id, cell, count)) || { text: `Изъято: ${count}` })
  })

  // ---- Вручение и отказ ----
  app.get(O + '/handover', trip)
  app.post(O + '/handover', async c => {
    const l = await load(c), f = await c.req.parseBody(), back = l.url
    if (l.o.atDoor && !f.door) return go(c, back, { bad: true, text: 'Сфотографируйте все пакеты и отметьте это' })
    if (l.o.b2b && !(f.copy && f.sign)) return go(c, back, { bad: true, text: 'Проверьте документы клиента' })
    if (l.o.items.length && l.o.items.every(i => i.returned >= i.total)) return go(c, l.url + '/return', { bad: true, text: 'Клиент отказался от всех товаров. Оформите полный возврат' })
    return transition(c, 'deliver', l, f)
  })
  app.get(O + '/return', async c => {
    const { cr, o, url, task } = await load(c)
    if (!m.allowed(o, cr.tasks).includes('deliver')) return go(c, url)
    return html(c, <v.ReturnPage orders={task?.orders || [o]} ctx={ctx(c.var.s, '/tasks')} o={o} url={url} />)
  })
  app.post(O + '/return', async c => {
    const { cr, o, url } = await load(c), f = await c.req.parseBody(), s = c.var.s
    if (!m.allowed(o, cr.tasks).includes('deliver')) return go(c, url, { bad: true, text: 'Сейчас состав менять нельзя' })
    if (f.all) {
      const bad = await command(s, 'order ' + o.id, 'return-all', () => cr.returnAll(o))
      const fresh = await cr.order(o.taskId, o.id).catch(() => null)
      if (fresh) remember(s, fresh)
      return go(c, url, bad || (fresh?.state === 'RETURNING' ? { text: 'Полный возврат оформлен. Верните товары сборщику' } : { bad: true, text: 'Возврат не подтверждён. Проверьте статус' }))
    }
    const back = url + '/return', i = o.items.find(i => i.sku === f.sku), refused = Number(f.refused)
    if (!i || !i.editable || String(i.returned) !== f.was) return go(c, back, { bad: true, text: 'Состав уже изменился. Проверьте список' })
    // Весовую позицию можно вернуть только целиком: единица count для неё не подтверждена.
    if (!Number.isInteger(refused) || refused < 0 || refused > i.total || i.unit === 'гр' && refused !== 0 && refused !== i.total) return go(c, back, { bad: true, text: 'Неверное количество' })
    return go(c, back, await command(s, 'order ' + o.id, 'count', () => cr.setCount(o, i, i.total - refused)) || undefined)
  })

  app.post(O + '/:action', async c => {
    const a = c.req.param('action')
    if (!a || !['take', 'extracted', 'depart', 'arrive', 'handback'].includes(a)) return c.notFound()
    return transition(c, a as m.Action, await load(c), await c.req.parseBody())
  })

  // ---- Довоз и возврат ----
  app.on(['GET', 'POST'], '/rework/:kind/:id', async c => {
    const kind = c.req.param('kind') as m.ReworkKind, s = c.var.s
    if (kind !== 'redelivery' && kind !== 'return') return c.notFound()
    const cr = await courier(s), r = await cr.rework(kind, c.req.param('id')!)
    if (c.req.method === 'GET') { s.last = c.req.path; return html(c, <v.ReworkPage ctx={ctx(s, '/tasks')} r={r} />) }
    const f = await c.req.parseBody(), next = m.REWORK_NEXT[r.state]
    if (f.state !== r.state || !next) return go(c, c.req.path, { bad: true, text: 'Статус поручения уже изменился' })
    const bad = await command(s, `${kind} ${r.id}`, next, () => cr.setRework(r, next))
    if (!bad && s.snapshot) s.snapshot[`${kind}/${r.id}`] = { state: next, held: false, number: r.id, url: c.req.path }
    return go(c, !bad && next === 'FINISHED' ? '/tasks' : c.req.path, bad || (next === 'FINISHED' ? { text: kind === 'return' ? 'Товары у вас. Отвезите их в магазин' : 'Довоз завершён' } : undefined))
  })

  // ---- Статистика и профиль ----
  app.get('/statistics', c => c.redirect('/shift/past' + new URL(c.req.url).search, 303))
  app.get('/shift/past', async c => {
    const ok = (d?: string) => d && /^\d{4}-\d\d-\d\d$/.test(d) ? d : ''
    const end = ok(c.req.query('end')) || day(Date.now()), start = ok(c.req.query('start')) || day(Date.now() - 6 * 864e5)
    const cr = await courier(c.var.s), id = c.req.query('shift')
    const [shifts, sections] = await Promise.all([start <= end ? cr.shifts(start, end) : [], id ? cr.statistics(id).catch(e => { if (e instanceof RpcError && e.kind === 'rpc') return e.message; throw e }) : null])
    const active = currentWindow(shifts, Date.now())
    return html(c, <v.StatisticsPage ctx={ctx(c.var.s, '/shift')} deliveries={store.deliveries(c.var.s.id, start, end, active ? timestamp(active.open) : undefined)} start={start} end={end} shifts={shifts.filter(w => w !== active)} selected={id || ''} sections={typeof sections === 'string' ? null : sections} error={typeof sections === 'string' ? sections : ''} />)
  })
  app.get('/profile', c => html(c, <v.ProfilePage ctx={ctx(c.var.s, '/profile')} pushKey={push.key} />))
  // ---- Уведомления и координаты ----
  app.post('/push', async c => {
    const sub = await c.req.json().catch(() => null)
    if (!validSub(sub)) return c.json({ error: 'Браузер прислал неизвестную подписку' }, 400)
    store.subscribe(c.var.s.id, { endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth } } as any)
    return c.json({ ok: true })
  })
  app.post('/push/off', async c => {
    const { endpoint } = await c.req.json().catch(() => ({}))
    if (store.subs(c.var.s.id).some(x => x.endpoint === endpoint)) store.unsubscribe(endpoint)
    return c.json({ ok: true })
  })
  app.post('/push/test', async c => {
    const sent = await push.notify(c.var.s.id, [{ title: 'Pick&Go', body: 'Уведомления работают', url: '/tasks', tag: 'test' }])
    return c.json({ sent })
  })
  app.post('/geo', async c => {
    const p = await c.req.json().catch(() => ({})), n = (x: any) => Number.isFinite(x) ? x : 0
    if (!(Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180)) return c.json({ error: 'Нет координат' }, 400)
    if (!canWrite(c.var.s)) return c.json({ sent: false })
    try { await (await courier(c.var.s)).position({ lat: p.lat, lon: p.lon, speed: n(p.speed), direction: n(p.direction) }) } catch (e) { if (e instanceof RpcError) return c.json({ sent: false }); throw e }
    return c.json({ sent: true })
  })
  app.notFound(c => html(c as C, <v.Failure ctx={ctx((c.get('s') as Session) || null)} error={new RpcError('bad', 'Такой страницы нет')} />, 404))

  /** Фоновая сверка одной сессии: разница превращается в push. */
  const pause = new Map<string, { until: number, step: number }>()
  async function watch(id: string): Promise<number> {
    return lock(id, async () => {
      const s = store.byId(id)
      // Через 12 часов без действий курьера опрос прекращается.
      if (!s || s.dead || !store.subs(id).length || Date.now() - s.seen > 12 * 3600e3) return 0
      let notices: Notice[]
      try {
        const cr = await courier(s), lists = await cr.lists()
        retainLists(s, cr, lists)
        const snap = snapshot(lists)
        notices = diff(s.snapshot, snap)
        s.snapshot = snap
        pause.delete(id)
      } catch (e) {
        if (!(e instanceof RpcError)) throw e
        if (e.kind === 'auth') {
          s.dead = true; store.save(s)
          try { await enter(); return 0 } catch (x) { if (!(x instanceof RpcError)) throw x }
          notices = [{ title: 'Нет связи с Лентой', body: 'Войти заново не получилось, новые заказы не приходят', url: '/', tag: 'auth' }]
        } else {
          const step = Math.min((pause.get(id)?.step || 15e3) * 2, 600e3)
          pause.set(id, { until: Date.now() + step, step })
          return 0
        }
      }
      store.save(s)
      return push.notify(id, notices)
    })
  }
  async function watchAll() {
    await Promise.all(store.watched().filter(id => (pause.get(id)?.until || 0) <= Date.now()).map(id => watch(id).catch(e => console.error('watch', e?.message))))
  }
  return { app, watch, watchAll }
}
