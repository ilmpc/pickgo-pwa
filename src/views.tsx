import { VERSION } from './static'
import type { Child } from 'hono/jsx'
import type { Shift } from './courier'
import type { RpcError } from './rpc'
import type { Notice } from './watch'
import * as m from './model'
import type { CardCache } from './cards'

export type Ctx = { cards: Pick<CardCache, 'get'>, write: boolean, flash: { text: string, bad?: boolean } | null, path: string }

const STATE: Record<m.State, string> = {
  ACCEPTED: 'Ожидает сборки', PICKING: 'Собирается', READY: 'Собран', EXTRACTING_STARTED: 'Изымается', LOADING: 'Погрузка', EXTRACTING_FINISHED: 'У меня',
  DELIVERING: 'В пути', WAITING_CLIENT: 'У клиента', DELIVERED: 'Вручён', RETURNING: 'Вернуть в магазин', RETURNED: 'Ждёт приёма возврата', RETURN_GOODS: 'Возврат принят', FINISHED: 'Завершён', CANCELED: 'Отменён', UNKNOWN: 'Статус неизвестен',
}
const reworkState = (s: m.State) => s === 'ACCEPTED' ? 'Назначено' : STATE[s]
const CELL: Record<string, string> = { CELL_TYPE_NORMAL: 'Сухое', CELL_TYPE_CHILLED: 'Холод', CELL_TYPE_FROZEN: 'Заморозка', CELL_TYPE_LARGE: 'Крупное' }
const time = (ms: number) => new Date(ms).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Moscow' })
const plural = (n: number, one: string, few: string, many: string) => `${n} ${n % 10 === 1 && n % 100 !== 11 ? one : n % 10 > 1 && n % 10 < 5 && (n % 100 < 10 || n % 100 > 20) ? few : many}`
const taskUrl = (id: string) => '/tasks/' + encodeURIComponent(id)
const orderUrl = (o: m.Order) => `${taskUrl(o.taskId)}/orders/${encodeURIComponent(o.id)}`

function Page(p: { ctx: Ctx, title: string, back?: string, live?: boolean, nav?: boolean, children?: Child }) {
  const tab = (href: string, text: string, path: string) =>
    <a href={href} aria-label={text} aria-current={p.ctx.path === href ? 'page' : undefined}>
      <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d={path} /></svg>
    </a>
  return <html lang="ru" data-v={VERSION}><head>
    <meta charset="UTF-8" /><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
    <meta name="theme-color" content="#f5f6f1" /><meta name="htmx-config" content='{"allowEval":false,"includeIndicatorStyles":false,"historyCacheSize":0,"timeout":40000}' />
    <meta name="apple-mobile-web-app-title" content="Pick&Go" />
    <title>{p.title} · Pick&Go</title><link rel="manifest" href="/manifest.webmanifest" /><link rel="apple-touch-icon" href="/icon.png" />
    <link rel="stylesheet" href={'/app.css?v=' + VERSION} /><script src={'/htmx.js?v=' + VERSION} defer></script><script src={'/app.js?v=' + VERSION} defer></script>
  </head><body hx-boost="true" hx-target="#app" hx-select="#app" hx-swap="outerHTML show:window:top">
    <div id="app" data-live={p.live ? '1' : undefined} data-session={p.nav === false ? undefined : '1'}>
      <header>
        {p.back ? <a class="back" href={p.back}>← Назад</a> : <span class="brand"><img src="/icon.png" width="30" height="30" alt="" />Pick&Go</span>}
        {!p.ctx.write && p.nav !== false ? <span class="tag">Только чтение</span> : null}
      </header>
      <main>
        {p.ctx.flash && <p class={'flash' + (p.ctx.flash.bad ? ' bad' : '')} role={p.ctx.flash.bad ? 'alert' : 'status'}>{p.ctx.flash.text}</p>}
        {p.children}
      </main>
      {p.nav !== false && <nav aria-label="Основные разделы">
        {tab('/tasks', 'Заказы', 'M3 7l9-5 9 5v10l-9 5-9-5z M3 7l9 5 9-5 M12 12v10 M7.5 4.5l9 5')}
        {tab('/shift', 'Смена', 'M6 4h12a3 3 0 0 1 3 3v11a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3z M7 2v4 M17 2v4 M3 9h18 M9 15l2 2 4-4')}
        {tab('/profile', 'Профиль', 'M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0 M4 21v-1a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v1')}
      </nav>}
    </div>
    <button class="sr-refresh" type="button" data-refresh>Обновить экран</button>
    <div id="pull" role="status" aria-live="polite" hidden><span aria-hidden="true">↓</span><b></b></div>
    <p id="toast" role="alert" hidden></p>
  </body></html>
}

/** Кнопка, которая открывает подтверждение. Сама форма живёт в dialog. */
function Confirm(p: { id: string, open: string, title: string, text: string, yes: string, action: string, secondary?: boolean, hidden?: Record<string, string>, children?: Child }) {
  return <>
    <button type="button" class={p.secondary ? 'secondary' : ''} data-dialog={p.id}>{p.open}</button>
    <dialog id={p.id} aria-labelledby={p.id + '-t'}><form method="post" action={p.action} hx-disabled-elt="find button">
      <h2 id={p.id + '-t'}>{p.title}</h2><p>{p.text}</p>{p.children}
      {Object.entries(p.hidden || {}).map(([k, v]) => <input type="hidden" name={k} value={v} />)}
      <button>{p.yes}</button><button type="button" class="secondary" data-close>Нет</button>
    </form></dialog>
  </>
}
const Post = (p: { action: string, text: string, label?: string, hidden?: Record<string, string>, secondary?: boolean, disabled?: boolean }) =>
  <form method="post" action={p.action} hx-disabled-elt="find button">
    {Object.entries(p.hidden || {}).map(([k, v]) => <input type="hidden" name={k} value={v} />)}
    <button class={p.secondary ? 'secondary' : ''} disabled={p.disabled} aria-label={p.label}>{p.text}</button>
  </form>
const Check = (p: { name: string, children?: Child }) => <label class="check"><input type="checkbox" name={p.name} value="1" required /><span>{p.children}</span></label>

const Call = (p: { ctx: Ctx, person: m.Person }) => !p.person.phone
  ? <small>Телефон скрыт. Звоните через штатное приложение</small>
  : <a class="link" href={'tel:' + p.person.phone}>Позвонить</a>

/** Маршрут от текущего места. Координаты точнее, без них Яндекс ищет по адресу. */
export function mapUrl({ lat, lon, address }: m.Place) {
  // Уточнения для входа нужны у двери, но не для поиска дома.
  const street = address.split(/[,;\n]\s*(?:кв\.?\s*\d|квартира|подъезд|этаж|домофон|код двери)/i)[0]!.trim()
  const destination = lat !== null && lon !== null && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? `${lat},${lon}` : street
  return 'https://yandex.ru/maps/?rtt=auto&rtext=~' + encodeURIComponent(destination)
}

export const hasDestination = (p: m.Place) => !!p.address.trim() || (p.lat !== null && p.lon !== null && Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180)

function Route(p: { href: string, label: string }) {
  return <a class="route" aria-label={p.label} hx-boost="false" href={p.href} target="_blank" rel="noopener noreferrer">
      <svg viewBox="0 0 24 24" width="25" height="25" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M8 18h9a3 3 0 0 0 0-6H7a3 3 0 0 1 0-6h13 M16 2l4 4-4 4 M8 18a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0" />
      </svg>
    </a>
}

function Address(p: { place: m.Place }) {
  if (!hasDestination(p.place)) return <p>Адрес не пришёл</p>
  return <div class="destination">
    <p>{p.place.address || 'Точка на карте'}</p>
    <Route href={mapUrl(p.place)} label="Маршрут" />
  </div>
}

export function Failure(p: { ctx: Ctx, error: RpcError }) {
  const auth = p.error.kind === 'auth'
  return <Page ctx={p.ctx} title="Нет данных" >
    <h1>{auth ? 'Лента не приняла вход' : 'Не удалось получить данные'}</h1>
    <p data-load-error role="alert">{p.error.message}</p>
    {p.error.trace && <p><small>Обращение {p.error.trace}</small></p>}
    <a class="button" href={auth ? '/tasks' : p.ctx.path || '/tasks'}>Повторить</a>{!auth && <a class="button secondary" href="/tasks">К заказам</a>}
  </Page>
}

function ShiftTabs({ past = false }: { past?: boolean }) {
  return <div class="shift-tabs" role="group" aria-label="Смена">
    <a href="/shift" aria-current={!past ? 'page' : undefined}>Текущее</a>
    <a href="/shift/past" aria-current={past ? 'page' : undefined}>Прошлое</a>
  </div>
}

export function ShiftPage(p: { ctx: Ctx, shift: Shift | null }) {
  const s = p.shift
  if (!s) return <Page ctx={p.ctx} title="Смена"><h1>Смена</h1><ShiftTabs /><p>Чтение профиля смены идёт через метод записи, поэтому в режиме чтения оно выключено. Начните смену в штатном приложении, заказы появятся здесь.</p><a class="button" href="/tasks">К заказам</a></Page>
  if (s.active) return <Page ctx={p.ctx} title="Смена">
    <h1>Смена идёт</h1><ShiftTabs />
    <dl class="card"><dt>Магазин</dt><dd>{s.hub}</dd><dt>Время</dt><dd>{s.start}–{s.end || 'не указано'}</dd><dt>Транспорт</dt><dd>{s.isCar ? 'Машина' : 'Не машина'}{s.number ? ', ' + s.number : ''}</dd></dl>
    <p>Смена закончится сама в указанное время. Начатые доставки останутся в списке.</p>
    <a class="button" href="/tasks">К заказам</a>
    <details class="card"><summary class="link">Закончить смену сейчас</summary>
      <p>Новые заказы перестанут приходить. Если на вас уже есть заказы, сначала доставьте их или сообщите в магазин.</p>
      <form method="post" action="/shift/stop" hx-disabled-elt="find button"><button>Да, закончить смену</button></form>
    </details>
  </Page>
  const why = !s.courier ? 'В профиле указана роль сборщика. Это приложение работает только с доставкой' : s.unsupported
  return <Page ctx={p.ctx} title="Выход на смену">
    <h1>Выход на смену</h1><ShiftTabs />
    <section class="card person"><p>Магазин<br /><strong>{s.hub || 'Не выбран'}</strong></p>{s.stores.length > 0 && <a class="link" href="/shift/store">Выбрать другой</a>}</section>
    {why ? <p class="flash bad" role="alert">{why}</p> : !s.ends.length && !s.durations.length ? <p class="flash">Доступного времени пока нет. Потяните экран вниз, чтобы проверить ещё раз.</p> :
      <form method="post" action="/shift" class="stack" hx-disabled-elt="find button">
        {s.durations.length > 0 && <fieldset class="card choices"><legend>Длительность</legend>{s.durations.map(d => <label><input type="radio" name="end" value={'h' + d.hours} required /><span>{d.label}, до {d.end}</span></label>)}</fieldset>}
        {s.ends.length > 0 && <details class="card" open={!s.durations.length}><summary class="link">Или точное время окончания</summary><div class="choices">{s.ends.map(e => <label><input type="radio" name="end" value={e.value} required /><span>до {e.label}</span></label>)}</div></details>}
        <section class="card"><strong>Машина</strong>{s.number ? <p>Госномер {s.number}</p> : <label>Госномер<input name="number" autocapitalize="characters" autocomplete="off" placeholder="А000АА 178" required={s.car?.needNumber} /></label>}</section>
        {s.lunches.length > 0 && <fieldset class="card choices"><legend>Перерыв</legend>{s.lunches.map(l => <label><input type="radio" name="lunch" value={l.value} required /><span>{l.label}</span></label>)}</fieldset>}
        <button>Начать смену</button>
      </form>}
  </Page>
}

export function StorePage(p: { ctx: Ctx, shift: Shift, q: string, found: { id: string, name: string }[] }) {
  const LIMIT = 30, { found, q, shift: s } = p
  return <Page ctx={p.ctx} title="Выбор магазина" back="/shift">
    <h1>Выбор магазина</h1><p>Сейчас: <strong>{s.hub || 'не выбран'}</strong></p>
    <form class="card inline" method="get" action="/shift/store"><label>Номер ТК<input type="search" name="q" value={q} inputmode="numeric" autocomplete="off" required placeholder="250" /></label><button>Найти</button></form>
    {found.slice(0, LIMIT).map(x => x.id === s.hubId ? <section class="card person"><strong>{x.name}</strong><span>Выбран</span></section>
      : <form class="card person" method="post" action="/shift/store" hx-disabled-elt="find button"><strong>{x.name}</strong><input type="hidden" name="id" value={x.id} /><button class="link" aria-label={'Выбрать ' + x.name}>Выбрать</button></form>)}
    {found.length > LIMIT && <p><small>Показано {LIMIT} из {found.length}. Уточните номер</small></p>}
    {q && !found.length && <section class="empty"><h2>Ничего не нашлось</h2><p>Лента прислала {plural(s.stores.length, 'магазин', 'магазина', 'магазинов')}, такого номера среди них нет</p></section>}
  </Page>
}

const Badges = (p: { o: m.Order }) => <>{p.o.b2b && <span class="tag">B2B</span>}{p.o.quiet && <span class="tag">Тихая доставка</span>}{p.o.atDoor && <span class="tag">У двери</span>}</>
const tone = (o: m.Order) => m.stop(o) ? 'bad' : m.isWaiting(o.state) ? 'wait' : 'ok'
const StateLabel = (p: { o: m.Order }) => <b class={'state ' + tone(p.o)}>{m.stop(p.o) && p.o.state !== 'CANCELED' && p.o.state !== 'UNKNOWN' ? 'Не оплачен' : STATE[p.o.state]}</b>
const interval = (o: m.Order) => o.from || o.to ? `Клиент ждёт ${o.from}${o.to ? '–' + o.to : ''}` : ''

function Stop(p: { o: m.Order, ctx: Ctx, n?: number }) {
  const { o } = p, url = orderUrl(o), number = m.shortNumber(o.number)
  const entry = p.ctx.cards.get(o.taskId, o.id), detail = entry?.order
  const destination = detail && hasDestination(detail) ? detail : o
  const comment = !!(o.comment || detail?.comment)
  return <div class="stop" data-order-url={url} data-pending={entry?.pending ? '1' : undefined}>
    <a class="row" href={url}>{p.n && <i>{p.n}</i>}<div>
      <strong>№ {number}<span class="comment-dot" role="img" aria-label="Есть комментарий" hidden={!comment} data-listed={o.comment ? '1' : undefined} /></strong> <StateLabel o={o} />
      {interval(o) && <small>{interval(o)}</small>} <Badges o={o} />
    </div></a>
    <Route href={hasDestination(destination) ? mapUrl(destination) : url + '/route'} label={'Маршрут для заказа № ' + number} />
  </div>
}

const taskTitle = (t: m.Task) => 'Рейс · ' + plural(t.orders.length, 'заказ', 'заказа', 'заказов')

export function TasksPage(p: { ctx: Ctx, lists: m.Lists, notices: Notice[], stale: number, offShift: boolean }) {
  const { hub } = p.lists, tasks = m.deliveries(p.lists)
  return <Page ctx={p.ctx} title="Мои заказы" live>
    <h1>Мои заказы</h1>
    {p.stale > 0 && <p class="flash bad" data-load-error role="alert">Нет связи с Лентой. Список на {time(p.stale)}, действия недоступны</p>}
    {p.notices.map(n => <a class="flash" role="status" href={n.url}><strong>{n.title}</strong><br />{n.body}</a>)}
    {tasks.map(t => t.rework
      ? <article class="card"><a class="row" href={`/rework/${t.rework.kind}/${t.rework.id}`}><div><strong>{t.rework.kind === 'return' ? 'Забрать возврат' : 'Довоз'} № {m.shortNumber(t.rework.id)}</strong> <b class="state ok">{reworkState(t.rework.state)}</b></div></a></article>
      : <article class="card">
        {t.orders.length > 1 && <a class="cardhead" href={taskUrl(t.id)}><strong>{taskTitle(t)}</strong><span>Открыть рейс →</span></a>}
        {t.orders.toSorted((a, b) => m.deliveryRank(a.state) - m.deliveryRank(b.state)).map(o =>
          <Stop o={o} ctx={p.ctx} n={t.orders.length > 1 ? t.orders.indexOf(o) + 1 : undefined} />)}
      </article>)}
    {!tasks.length && (p.offShift ? <section class="empty"><h2>Смена не начата</h2><p>Выберите время, и заказы появятся здесь</p><a class="button" href="/shift">Выйти на смену</a></section>
      : <section class="empty"><h2>Заказов на доставку пока нет</h2><p>{p.ctx.write ? 'Список обновляется сам, пока экран открыт' : 'Лента прислала пустой список. Если смена не начата, начните её в штатном приложении'}</p></section>)}
    {tasks.some(t => t.orders.some(o => o.state === 'RETURNING')) && hub && <section class="card"><h2>Вернитесь в магазин</h2><p>{hub.name}</p><Address place={hub} /></section>}
    <p class="geo" data-geo></p>
  </Page>
}

const left = (cells: m.Cell[] | null | undefined) => (cells || []).reduce((n, c) => n + c.left, 0)

export function TaskPage(p: { ctx: Ctx, task: m.Task, tasks: boolean, cells: Map<string, m.Cell[]> | null }) {
  const { task: t } = p, active = t.orders.filter(o => !m.CLOSED.includes(o.state)), url = taskUrl(t.id)
  const can = active.filter(o => m.allowed(o, p.tasks).includes('depart') && !left(p.cells?.get(o.id)))
  const wait = active.filter(o => !can.includes(o) && !['DELIVERING', 'WAITING_CLIENT', 'RETURNING'].includes(o.state))
  const docs = can.filter(o => o.b2b).length
  const groups: [string, m.Order[]][] = [
    ['Ожидают', active.filter(o => m.isWaiting(o.state) || o.state === 'UNKNOWN')], ['Готовы к изъятию', active.filter(o => o.state === 'READY')],
    ['Погрузка и изъятые', active.filter(o => m.isLoaded(o.state) || o.state === 'EXTRACTING_STARTED')], ['В пути', active.filter(o => ['DELIVERING', 'WAITING_CLIENT', 'RETURNING'].includes(o.state))], ['Закрыты', t.orders.filter(o => m.CLOSED.includes(o.state))],
  ]
  return <Page ctx={p.ctx} title={taskTitle(t)} back="/tasks" live>
    <h1>{taskTitle(t)}</h1>
    <p>Закрыто {t.orders.length - active.length} из {t.orders.length}{t.clientInterval ? ` · Клиенты ждут ${t.clientInterval}` : ''}{t.returnBy ? ` · Вернуться к ${t.returnBy}` : ''}</p>
    {active.some(o => left(p.cells?.get(o.id))) && <a class="button" href={url + '/pickup'}>Изъять из ячеек</a>}
    {groups.filter(g => g[1].length).map(([title, list]) => <><h2>{title}</h2><article class="card">{list.map(o => <Stop o={o} ctx={p.ctx} n={t.orders.indexOf(o) + 1} />)}</article></>)}
    <footer>{can.length > 0 && !wait.length ? <Confirm id="go" open="Выехать к клиенту" title="Все заказы в машине?" text={`Клиенты увидят, что вы в пути. Заказов: ${can.length}`} yes="Да, выезжаю" action={url + '/depart'}>{docs > 0 && <Check name="docs">Взял документы с печатями, по 2 экземпляра. B2B-заказов: {docs}</Check>}{p.cells === null && <Bags />}</Confirm>
      : wait.length > 0 && active.some(o => m.isLoaded(o.state) || o.state === 'READY') ? <small>Выехать можно, когда погружены все заказы. Осталось: № {wait.map(o => m.shortNumber(o.number)).join(', № ')}</small> : null}
      {!active.length && <a class="button" href="/tasks">К заказам</a>}</footer>
  </Page>
}

const Wishes = (p: { o: m.Order }) => p.o.quiet || p.o.atDoor ? <section class="card wish"><h2>Что хочет клиент</h2>
  {p.o.quiet && <p><strong>Тихая доставка.</strong> Сначала позвоните клиенту. Если он не отвечает 5 минут, можно звонить в домофон или дверь</p>}
  {p.o.atDoor && <p><strong>Оставить у двери.</strong> Сфотографируйте все пакеты на фоне места. Клиент получит уведомление, когда вы завершите доставку</p>}</section> : null

/** Рейс могли переназначить, пока карточка была открыта. */
export const GONE = 'Этого заказа больше нет в вашем рейсе. Откройте актуальный список'
const Bags = () => <Check name="bags">Ячейки не загрузились. Я проверил, все пакеты у меня</Check>

export function OrderPage(p: { ctx: Ctx, o: m.Order, task: m.Task | null, tasks: boolean, cells: m.Cell[] | null, gone?: boolean, preview?: boolean, multi?: boolean }) {
  const { o } = p, url = orderUrl(o), can = p.gone || p.preview ? [] : m.allowed(o, p.tasks), why = p.gone ? GONE : m.stop(o), form = { state: o.state }
  const more = (p.task?.orders.filter(x => x.id !== o.id && !m.CLOSED.includes(x.state)) || []).length, rest = left(p.cells), route = taskUrl(o.taskId)
  const far = o.state === 'DELIVERING' ? { lat: o.lat, lon: o.lon, who: 'клиента' } : o.state === 'READY' || o.state === 'LOADING' ? { lat: o.hub?.lat, lon: o.hub?.lon, who: 'магазина' } : null
  const summary = [o.amount && 'Сумма ' + o.amount, o.payment, o.weight && 'Вес ' + o.weight].filter(Boolean).join(' · ')
  const hint: Partial<Record<m.State, string>> = {
    ACCEPTED: 'Заказ оформлен и ждёт сборщика', PICKING: 'Дождитесь, пока заказ соберут',
    READY: p.tasks ? 'Нажмите «Забрать заказ», когда начали забирать его со стеллажа или из зоны выдачи' : '',
    RETURNING: 'Верните товары сборщику. До этого заказ остаётся в списке заказов', RETURNED: 'Сборщик проверяет товары. Заказ закроется после приёмки',
  }
  const depart = (text: string, secondary = false) => <Confirm id="go" open={text} secondary={secondary} title="Заказ в машине?" text="Клиент увидит, что вы в пути" yes="Да, выезжаю" action={url + '/depart'} hidden={form}>{o.b2b && <Check name="docs">Взял документы с печатями, 2 экземпляра</Check>}{p.cells === null && <Bags />}</Confirm>
  const pickup = <a class="button" href={url + '/pickup'}>Изъять из ячеек: {plural(rest, 'пакет', 'пакета', 'пакетов')}</a>
  return <Page ctx={p.ctx} title={'№ ' + m.shortNumber(o.number)} back={p.multi || more || (p.task?.orders.length || 0) > 1 ? route : '/tasks'} live>
    <h1>№ {m.shortNumber(o.number)}</h1>
    {p.preview && <p class="flash" data-card-refresh={url} role="status">Показана сохранённая карточка. Проверяем данные…</p>}
    {o.number !== m.shortNumber(o.number) && <small>Для поддержки — № {o.number}</small>}
    <p><StateLabel o={o} /> <Badges o={o} /></p>
    {why ? <p class="flash bad" role="alert">{why}</p> : hint[o.state] ? <p class="flash">{hint[o.state]}</p> : null}
    {p.cells === null && <p class="flash bad" role="alert">Ячейки не загрузились. Уточните у сборщика, где пакеты</p>}
    {far?.lat && far.lon && <p class="flash bad" hidden data-far-lat={far.lat} data-far-lon={far.lon} data-far-max={o.hub?.confirmDistance || 300} data-far-who={far.who}></p>}
    {o.state === 'RETURNING' && o.hub && <section class="card"><h2>Куда вернуть товары</h2><p>{o.hub.name}</p><Address place={o.hub} /></section>}
    {o.comment && <section class="card wish"><h2>Комментарий</h2><p class="note">{o.comment}</p></section>}
    <Wishes o={o} />
    <section class="card"><h2>{o.state === 'RETURNING' ? 'Адрес клиента' : 'Куда везти'}</h2><Address place={o} />
      <p>{interval(o)}{o.departBy && !['DELIVERING', 'WAITING_CLIENT'].includes(o.state) ? <><br />Выехать до {o.departBy}</> : null}{o.arriveBy && <><br />Приехать до {o.arriveBy}</>}{o.deliverBy && <><br />Отдать до {o.deliverBy}</>}</p>
    </section>
    {o.b2b && <section class="card wish"><h2>B2B-доставка</h2><p>{o.company}</p><p>Отдайте клиенту 2 экземпляра документов. Заберите один, с подписями и печатями на каждой странице</p></section>}
    <section class="card"><h2>Контакты</h2>
      <div class="person"><p>Клиент<br /><strong>{o.client.name || 'Без имени'}</strong></p><Call ctx={p.ctx} person={o.client} /></div>
      {(o.picker.name || o.picker.phone) && <div class="person"><p>Сборщик<br /><strong>{o.picker.name}</strong></p><Call ctx={p.ctx} person={o.picker} /></div>}</section>
    {summary && <p class="card">{summary}</p>}
    {o.items.some(i => i.frozen) && <p class="flash">В заказе есть заморозка</p>}
    <footer>
      {can.includes('take') && <Post action={url + '/take'} text="Забрать заказ" hidden={form} />}
      {rest > 0 && (can.includes('extracted') || can.includes('depart')) && pickup}
      {!rest && can.includes('extracted') && (p.cells?.length || !can.includes('depart')) && <Post action={url + '/extracted'} text="Пакеты у меня" hidden={form} />}
      {!rest && can.includes('depart') && !(can.includes('extracted') && p.cells?.length) && (more
        ? <><a class="button" href={route}>К рейсу</a>{depart('Выехать только с этим заказом', true)}</> : depart(p.tasks ? 'Выехать к клиенту' : 'Начать доставку'))}
      {can.includes('arrive') && <Confirm id="near" open={p.tasks ? 'Я на месте' : 'Иду от машины'} title="Вы уже близко?" text="Клиент получит уведомление, что вы скоро будете. Не меняйте статус, если это не так" yes={p.tasks ? 'Я на месте' : 'Иду от машины'} action={url + '/arrive'} hidden={form} />}
      {can.includes('deliver') && <><a class="button" href={url + '/handover'}>Завершить доставку</a><a class="button secondary" href={url + '/return'}>Клиент отказывается</a></>}
      {can.includes('handback') && <Post action={url + '/handback'} text="Ожидать приёма возврата" hidden={form} />}
    </footer>
  </Page>
}

type PickupGroup = { o: m.Order, cells: m.Cell[], packages: number }

export function PickupPage(p: { ctx: Ctx, task: m.Task, groups: PickupGroup[], tasks: boolean }) {
  const { groups, task } = p
  const rows = groups.flatMap(({ o, cells }) => cells.map((c, index) => ({ o, c, index })))
  rows.sort((a, b) => a.c.rack - b.c.rack || a.c.number - b.c.number)
  const zones = [...new Set([...Object.keys(CELL), ...rows.map(x => x.c.type)])]
  const scan = rows.find(({ c }) => c.codes.length && c.left)
  const back = task.orders.length === 1 ? orderUrl(task.orders[0]!) : taskUrl(task.id)
  return <Page ctx={p.ctx} title="Изъятие из ячеек" back={back}>
    <h1>Изъятие из ячеек</h1>
    {p.tasks && task.orders.filter(o => m.allowed(o, true).includes('take')).map(o =>
      <Post action={orderUrl(o) + '/take'} text={'Забрать заказ № ' + m.shortNumber(o.number)} hidden={{ state: o.state }} />)}
    {scan && <section class="card stack"><h2>Код пакета</h2>
      <div id="scan" data-scan hidden><video playsinline muted></video><button type="button" class="secondary" data-scan-stop>Выключить камеру</button></div>
      <button type="button" data-scan-start>Сканировать QR</button>
      <form id="code" method="post" action={orderUrl(scan.o) + '/pickup'} class="inline" hx-disabled-elt="find button"><label>Или код со стикера<input name="code" inputmode="text" autocomplete="off" required /></label><button>Добавить</button></form></section>}
    {zones.map(type => {
      const zone = rows.filter(x => x.c.type === type)
      if (!zone.length) return null
      return <><h2>{CELL[type] || type || 'Зона не указана'}</h2><ul class="card cells">{zone.map(({ o, c, index }) => {
        const action = orderUrl(o) + '/pickup', key = m.cellKey(c)
        return <li data-cell data-order={o.id} data-left={c.left} data-total={c.total}>
          <div><strong>{c.rack}-{c.number}</strong><small>Заказ № {m.shortNumber(o.number)}</small></div>
          <b data-progress>{c.total - c.left} из {c.total}</b>
          {!c.left ? <span class="state ok">Забрано</span> : m.stop(o) ? <span class="state bad">Стоп</span> : c.codes.length ? <span class="state wait">QR</span> :
            <form method="post" action={action} data-row-form hx-boost="false">
              <input type="hidden" name="cell" value={index} /><input type="hidden" name="key" value={key} /><input type="hidden" name="count" value={c.left} />
              <button data-extract={action + '/row'} data-key={key} aria-label={'Изъять из ячейки ' + c.rack + '-' + c.number + ', заказ ' + m.shortNumber(o.number)}>Забрать</button>
            </form>}
          <small data-result role="status"></small>
          {c.codes.length > 0 && <p class="codes">{c.codes.map(x => <span data-code={x} data-action={action} class={c.taken.includes(x) ? 'done' : ''}>{x}{c.taken.includes(x) ? ' ✓' : ''}</span>)}</p>}
          {c.lost > 0 && <Post action={action} text={`Нашёл потерянные пакеты: ${c.lost}`} secondary hidden={{ cell: String(index), key, found: '1' }} />}
        </li>
      })}</ul></>
    })}
    {rows.length > 0 && <p><small>Не хватает пакета? Не отмечайте ячейку и позовите сборщика.</small></p>}
    {groups.map(({ o, cells, packages }) => {
      const total = cells.reduce((n, c) => n + c.total, 0), rest = left(cells)
      return <section class="card" data-summary={o.id} data-total={total}>
        <a class="link" href={orderUrl(o)}>№ {m.shortNumber(o.number)}</a> · <span data-count>{cells.length ? `изъято ${total - rest} из ${total}` : 'ячеек нет'}</span>
        {packages > 0 && <small> · в заказе {plural(packages, 'пакет', 'пакета', 'пакетов')}</small>}
        {!cells.length && <p>Заказ не размещён в ячейках. Заберите его у сборщика</p>}
        {m.stop(o) ? <p class="flash bad">{m.stop(o)}</p> : <div data-finish hidden={rest > 0}>
          {p.tasks && cells.length ? <Post action={orderUrl(o) + '/extracted'} text={'Готово · № ' + m.shortNumber(o.number)} hidden={{ state: o.state }} /> : <a class="button secondary" href={orderUrl(o)}>К заказу</a>}
        </div>}
      </section>
    })}
    <a class="button" href={back}>{task.orders.length > 1 ? 'К рейсу' : 'Назад к заказу'}</a>
  </Page>
}

export function HandoverPage(p: { ctx: Ctx, o: m.Order, url: string }) {
  const { o } = p, changes = o.items.filter(i => i.returned > 0)
  return <Page ctx={p.ctx} title="Завершить доставку" back={p.url}>
    <h1>Завершить доставку</h1><p>№ {m.shortNumber(o.number)}, {o.address}</p>
    <form method="post" action={p.url + '/handover'} class="stack" hx-disabled-elt="find button">
      <input type="hidden" name="state" value={o.state} />
      {o.quiet && <p class="flash">Тихая доставка: сначала звонок, потом домофон</p>}
      {o.atDoor && <section class="card stack"><h2>Фото у двери</h2><p>Все пакеты должны быть в кадре, на фоне места.</p>
        <label class="button secondary">Открыть камеру<input type="file" accept="image/*" capture="environment" data-photo /></label>
        <img data-preview alt="Снимок пакетов" hidden /><button type="button" class="secondary" data-share hidden>Сохранить или отправить снимок</button>
        <small>Способ отправки таких фото в Ленту не найден. Снимок остаётся на телефоне, сохраните его.</small><Check name="door">Пакеты у двери, фото сделано</Check></section>}
      {o.b2b && <section class="card stack"><h2>Документы</h2><Check name="copy">Клиент вернул один экземпляр</Check><Check name="sign">Печать и подпись есть на каждой странице</Check></section>}
      {changes.length > 0 && <section class="card"><h2>Изменения в заказе</h2><p>Позиций с отказом — {changes.length}</p><a class="link" href={p.url + '/return'}>Исправить</a></section>}
      <p>{changes.length ? 'После вручения верните отказные товары сборщику.' : 'Нажимайте, когда заказ уже у клиента.'}</p>
      <footer><button>Заказ вручён</button></footer>
    </form>
  </Page>
}

export function ReturnPage(p: { ctx: Ctx, o: m.Order, url: string }) {
  const { o } = p, action = p.url + '/return'
  return <Page ctx={p.ctx} title="Отказ клиента" back={p.url}>
    <h1>Отказ клиента</h1><p>Укажите, сколько клиент не берёт. Каждое изменение сразу уходит в Ленту.</p>
    {o.items.map(i => {
      const b = (n: number, text: string, label: string) => <button name="refused" value={String(n)} disabled={n < 0 || n > i.total || n === i.returned} aria-label={label}>{text}</button>
      return <section class="card"><strong>{i.name}</strong><p>{i.returned ? `Отказ ${i.returned} из ${i.total} ${i.unit}` : `Берёт всё: ${i.total} ${i.unit}`}</p>
        {!i.editable ? <small>Эту позицию можно изменить только в штатном приложении</small> : <form method="post" action={action} class="stepper" hx-swap="outerHTML" hx-disabled-elt="find button">
          <input type="hidden" name="sku" value={i.sku} /><input type="hidden" name="was" value={String(i.returned)} />
          {i.unit === 'гр' || i.total === 1 ? <>{b(0, 'Берёт', 'Берёт ' + i.name)}{b(i.total, 'Отказ', 'Отказ от ' + i.name)}</>
            : <>{b(i.returned - 1, '−', 'Уменьшить отказ: ' + i.name)}<output>{i.returned}</output>{b(i.returned + 1, '+', 'Увеличить отказ: ' + i.name)}{b(i.total, 'Всё', 'Отказ от всех: ' + i.name)}</>}</form>}</section>
    })}
    <footer><a class="button" href={p.url + '/handover'}>Готово, к вручению</a>
      <Confirm id="all" open="Полный возврат заказа" secondary title="Полный возврат заказа" text="Вы уверены, что клиент не будет принимать заказ?" yes="Да, уверен" action={action} hidden={{ all: '1' }} /></footer>
  </Page>
}

export function ReworkPage(p: { ctx: Ctx, r: m.Rework }) {
  const { r } = p, back = r.kind === 'return', next = m.REWORK_NEXT[r.state], url = `/rework/${r.kind}/${r.id}`
  const text = r.state === 'ACCEPTED' ? (back ? 'Выехать к клиенту' : 'Начать довоз') : r.state === 'DELIVERING' ? 'Иду от машины' : back ? 'Товары у меня' : 'Завершить довоз'
  return <Page ctx={p.ctx} title={back ? 'Возврат' : 'Довоз'} back="/tasks" live>
    <h1>{back ? 'Забрать возврат' : 'Довоз'} № {m.shortNumber(r.id)}</h1><p><b class="state ok">{reworkState(r.state)}</b> <small>по заказу № {m.shortNumber(r.orderId)}</small></p>
    {r.comment && <p class="flash">{r.comment}</p>}
    <section class="card"><h2>{back ? 'Откуда забрать товары' : 'Адрес доставки'}</h2><Address place={r.client} /><div class="person"><p>Клиент<br /><strong>{r.client.name}</strong></p><Call ctx={p.ctx} person={r.client} /></div></section>
    {back && <section class="card"><h2>Куда вернуть товары</h2><p>{r.hub.name}</p><Address place={r.hub} /></section>}
    {r.items.some(i => i.frozen) && <p class="flash">Есть заморозка</p>}
    <footer>{next ? <Confirm id="next" open={text} title={text + '?'} text={next === 'WAITING_CLIENT' ? 'Клиент получит уведомление, что вы рядом' : 'Статус сразу изменится в Ленте'} yes="Да" action={url} hidden={{ state: r.state }} /> : <a class="button" href="/tasks">К заказам</a>}</footer>
  </Page>
}

export function StatisticsPage(p: { ctx: Ctx, start: string, end: string, shifts: { id: string, open: string, close: string }[], selected: string, deliveries: { time: string, number: string }[], sections: { title: string, fields: { name: string, value: string, description: string }[] }[] | null, error: string }) {
  return <Page ctx={p.ctx} title="Прошлые смены" back={p.selected ? `/shift/past?start=${p.start}&end=${p.end}` : undefined}>
    <h1>Смена</h1><ShiftTabs past />
    <form class="card dates" method="get" action="/shift/past"><label>С<input type="date" name="start" value={p.start} required /></label><label>По<input type="date" name="end" value={p.end} required /></label><button>Показать</button></form>
    {p.shifts.map(s => <section class="card"><a class="cardhead" aria-current={s.id === p.selected ? 'true' : undefined} href={`/shift/past?start=${p.start}&end=${p.end}&shift=${encodeURIComponent(s.id)}`}><strong>{s.open.slice(0, 16)}</strong><span>до {m.clock(s.close)}</span></a>
      {s.id === p.selected && p.error && <p class="flash bad" data-load-error role="alert">Показатели не загрузились: {p.error}</p>}
      {s.id === p.selected && p.sections?.map(x => <><h2>{x.title}</h2><dl>{x.fields.map(f => <><dt>{f.name}{f.description && <small><br />{f.description}</small>}</dt><dd>{f.value}</dd></>)}</dl></>)}</section>)}
    <h2>Вручённые заказы</h2>
    <small>Только вручения через Pick&amp;Go за выбранный период в пределах последних 30 дней. Время московское.</small>
    {p.deliveries.length ? <dl class="card">{p.deliveries.map(d => <><dt>{d.time}</dt><dd>№ {m.shortNumber(d.number)}</dd></>)}</dl> : <p class="card">В журнале нет вручений за этот период</p>}
    {!p.shifts.length && <section class="empty"><h2>Смен за этот период нет</h2></section>}
  </Page>
}

export function ProfilePage(p: { ctx: Ctx, pushKey: string }) {
  return <Page ctx={p.ctx} title="Профиль"><h1>Профиль</h1>
    <section class="card stack" data-push={p.pushKey}><h2>Уведомления</h2><p data-push-status>Проверяем, поддерживает ли их браузер…</p>
      <button type="button" data-push-on hidden>Включить уведомления</button><button type="button" class="secondary" data-push-test hidden>Проверить</button><button type="button" class="secondary" data-push-off hidden>Выключить на этом телефоне</button>
      <small>Придут новый заказ, конец сборки, отмена, приостановка и приём возврата. Адреса и телефоны в них не показываются.</small></section>
    <section class="card"><h2>Геопозиция</h2><p data-geo>Не запрошена</p></section>
  </Page>
}
