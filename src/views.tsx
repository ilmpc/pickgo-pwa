import { rates, rentals, forecast, type estimate, type Totals } from './earnings'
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

function Page(p: { ctx: Ctx, title: string, back?: string, live?: boolean, nav?: boolean, trip?: boolean, children?: Child }) {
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
    <div id="app" data-trip={p.trip ? "1" : undefined} data-live={p.live ? '1' : undefined} data-session={p.nav === false ? undefined : '1'}>
      <header>
        {p.back ? <a class="back" href={p.back}>← Назад</a> : <span class="brand"><img src="/icon.png" width="30" height="30" alt="" />Pick&Go</span>}
        {p.ctx.path === '/tasks' && p.ctx.write && <a class="estimate" data-estimate hidden href="/shift"></a>}
        {!p.ctx.write && p.nav !== false ? <span class="tag">Только чтение</span> : null}
      </header>
      <main>
        {p.ctx.flash && <p class={'flash' + (p.ctx.flash.bad ? ' bad' : '')} role={p.ctx.flash.bad ? 'alert' : 'status'}>{p.ctx.flash.text}</p>}
        {p.children}
      </main>
      {!p.trip && p.nav !== false && <nav aria-label="Основные разделы">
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

function Call(p: { number: string, person: m.Person, picker?: boolean }) {
  const number = m.shortNumber(p.number)
  const label = (p.picker ? 'Позвонить сборщику' : 'Позвонить клиенту') + ' · № ' + number
  return !p.person.phone
  ? <small>{p.picker ? 'Нет номера сборщика' : 'Нет номера клиента'} · № {number}</small>
  : <a class="phone" aria-label={label} href={'tel:' + p.person.phone}>
    <svg aria-hidden="true" width="25" height="25" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
      <path d="M5 3h3l2 5-2.5 2a15 15 0 0 0 6.5 6.5l2-2.5 5 2v3a2 2 0 0 1-2.2 2A18 18 0 0 1 3 5.2 2 2 0 0 1 5 3Z" />
    </svg>
    {label}
  </a>
}

function OrderCall({ o, picker }: { o: m.Order, picker: boolean }) {
  return <Call number={o.number} person={picker ? o.picker : o.client} picker={picker} />
}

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

export const rub = (n: number) => (n || 0).toLocaleString('ru-RU', { maximumFractionDigits: 2 }) + ' ₽'

export function rentalWarning(used: Totals['used']) {
  if (!used.pkg.cost || used.left > 30) return ''
  return used.left ? `Аренда · осталось ${used.left} мин` : 'Пакет истёк · ' + rub(rates.minute) + '/мин'
}
const kmText = (km: number) => km.toLocaleString('ru-RU', { maximumFractionDigits: 2 }) + ' км'
export function projection(f: ReturnType<typeof forecast>, result: ReturnType<typeof estimate>) {
  const { used, needed } = result, comparison = f.comparison
  return {
    total: '≈ ' + rub(result.total),
    profit: needed ? `До плюса ещё ${plural(needed, 'заказ', 'заказа', 'заказов')} по базовой ставке` : 'В плюсе',
    warning: rentalWarning(used),
    left: `Осталось ${Math.floor(used.left / 60)} ч ${used.left % 60} мин` + (used.kmLeft === null ? '' : ' · ' + kmText(used.kmLeft)),
    overTime: rub(-used.minuteCost), overKm: used.kmLeft === null ? '—' : rub(-used.kmCost),
    timeLabel: 'Сверх пакета · ' + used.minutesOver + ' мин',
    kmLabel: used.kmLeft === null ? 'Перепробег' : 'Сверх пакета · ' + kmText(used.kmOver),
    average: f.average === null ? 'Пока нет вручений. Укажите минуты вручную.' : `Оценка по смене с ожиданием — ${f.average} мин на заказ.`,
    duration: f.duration, gain: f.gain === null ? 'Укажите время' : (f.gain > 0 ? '+' : '') + rub(f.gain),
    paid: f.gain === null ? '' : `Сверх пакета: ${f.paidMinutes} мин` + (used.kmLeft === null ? '. Пробег не учтён.' : ' · ' + kmText(f.paidKm!)),
    compare: comparison ? `Если бы взял сразу ${comparison.key} (${rub(comparison.cost)}, компенсация ${rub(comparison.refund)}), к сдаче машины ` +
      (comparison.saving === 0 ? 'затраты были бы такими же.' : `вышло бы на ${rub(Math.abs(comparison.saving))} ${comparison.saving > 0 ? 'дешевле' : 'дороже'}.`) : '',
  }
}

function Earnings({ data: d, left }: { data: Totals, left: number | null }) {
  const pkg = d.used.pkg
  const p = projection(forecast(d.rental, d.from, Date.now(), d.count, 1, null, 0), d)
  return <>
    {pkg.cost > 0 && <p class="flash rental-alert" role="status" data-calc="warning" hidden={!p.warning}>{p.warning}</p>}
    <section class="card shift-counts" aria-label="За смену">
      <div><strong>{d.count}</strong>Вручено</div>
      {left !== null && <div><strong>{left}</strong>Осталось</div>}
      {d.trips !== null && <div><strong>{d.trips}</strong>Рейсов</div>}
      <small>{d.stats.delivered === null ? 'По журналу Pick&Go. Счёт может быть неполным.' :
        d.count > d.stats.delivered ? `По карточкам Ленты. В сводке пока ${d.stats.delivered}.` : 'По сводке Ленты'}</small>
    </section>
    <section class="card earnings">
      <div class="person"><h2>За смену</h2><strong data-calc="total">{p.total}</strong></div>
      <p data-calc="profit">{p.profit}</p>
      <dl>
        <dt>{d.count} × {rub(rates.order)}</dt><dd>{rub(d.orders)}</dd>
        <dt>За вес</dt><dd>+{rub(d.weight)}</dd>
        <dt>Пробег Ленты</dt><dd>{d.stats.km === null ? '—' : d.stats.km.toLocaleString('ru-RU') + ' км'}</dd>
        <dt>Доплата за км</dt><dd>{rub(d.distancePay)}</dd>
        <dt>Аренда</dt><dd>{rub(-pkg.cost)}</dd>
        {pkg.cost > 0 && <>
          <dt data-calc="timeLabel">{p.timeLabel}</dt><dd data-calc="overTime">{p.overTime}</dd>
          <dt data-calc="kmLabel">{p.kmLabel}</dt><dd data-calc="overKm">{p.overKm}</dd>
        </>}
        <dt>Компенсация</dt><dd>+{rub(d.refund)}</dd>
      </dl>
      <small>Нет километража по заказам. Свыше {rates.freeKm} км — {rates.km} ₽/км.</small>
      {d.incomplete && <small>Вес известен не для всех заказов. В группе 40+ доплата за вес свыше 75 кг учтена только по известным карточкам.</small>}
      {pkg.cost > 0 && <p class="allowance" data-calc="left">{p.left}</p>}
      {pkg.cost > 0 && d.rental.mileage === null && <small>Перепробег аренды не учтён. Укажите пробег машины в настройках.</small>}
      <details><summary class="link">{pkg.name} · изменить</summary>
        <form class="stack" method="post" action="/shift/rental">
          <input type="hidden" name="from" value={d.from} />
          <label>Пакет на эту смену<select name="key">{rentals.map(x => <option value={x.key} selected={x.key === d.rental.key}>{x.name}{x.cost ? ' · ' + rub(x.cost) : ''}</option>)}</select></label>
          <label>Начало аренды, МСК<input type="time" required name="start" value={time(d.rental.start ?? d.from)} /></label>
          <label>Пробег с начала аренды, км<input name="mileage" inputmode="decimal" placeholder="Не указан" value={d.rental.mileage ?? ''} /></label>
          <small>Сверх пакета — {rub(rates.minute)}/мин и {rub(rates.excess)}/км</small>
          <button>Сохранить на смену</button>
        </form>
      </details>
    </section>
    {pkg.cost > 0 && <section class="card forecast">
      <h2>Остаться ещё?</h2>
      <form data-forecast hx-boost="false">
        <input type="hidden" name="from" value={d.from} />
        <label>Заказов<input name="orders" type="number" min="1" max="100" inputmode="numeric" value="1" /></label>
        <label>Минут<input name="minutes" type="number" min="0" max="1440" inputmode="numeric" value={p.duration ?? ''} /></label>
        <label>Ещё км<input name="km" inputmode="decimal" value="0" /></label>
      </form>
      <small>До сдачи машины. <span data-calc="average">{p.average}</span></small>
      <div class="person"><strong>Прибавка</strong><output aria-live="polite" data-calc="gain">{p.gain}</output></div>
      <p data-calc="paid">{p.paid}</p>
      <small data-calc="compare">{p.compare}</small>
    </section>}
  </>
}

export function ShiftPage(p: { ctx: Ctx, shift: Shift | null, totals?: Totals | null, left?: number | null }) {
  const s = p.shift
  if (!s) return <Page ctx={p.ctx} title="Смена"><h1>Смена</h1><ShiftTabs /><p>Чтение профиля смены идёт через метод записи, поэтому в режиме чтения оно выключено. Начните смену в штатном приложении, заказы появятся здесь.</p><a class="button" href="/tasks">К заказам</a></Page>
  if (s.active) return <Page ctx={p.ctx} title="Смена">
    <h1>Смена идёт</h1><ShiftTabs />
    {p.totals ? <Earnings data={p.totals} left={p.left ?? null} /> : <p class="flash">Не удалось определить начало смены. Потяните вниз для сверки.</p>}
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

const Wishes = (p: { o: m.Order }) => p.o.quiet || p.o.atDoor ? <section class="card wish"><h2>Что хочет клиент</h2>
  {p.o.quiet && <p><strong>Тихая доставка.</strong> Сначала позвоните клиенту. Если он не отвечает 5 минут, можно звонить в домофон или дверь</p>}
  {p.o.atDoor && <p><strong>Оставить у двери.</strong> Сфотографируйте все пакеты на фоне места. Клиент получит уведомление, когда вы завершите доставку</p>}</section> : null

/** Рейс могли переназначить, пока карточка была открыта. */
export const GONE = 'Этого заказа больше нет в вашем рейсе. Откройте актуальный список'
const Bags = () => <Check name="bags">Ячейки не загрузились. Я проверил, все пакеты у меня</Check>

export const Missing = (p: { ctx: Ctx }) => <Page ctx={p.ctx} title="Заказ недоступен" back="/tasks"><p class="flash bad" role="alert">{GONE}</p></Page>

function Slider(p: { form: string, label: string }) {
  return <div class="slide-control">
    <small role="status"></small>
    <button type="button" disabled data-slider={p.form} data-label={p.label}><i aria-hidden="true">→</i><span>{p.label}</span></button>
  </div>
}

type Trip = { ctx: Ctx, orders: m.Order[], tasks: boolean, index: number, preview?: boolean, counts?: Map<string, number>, unavailable?: Set<string>, row?: string }
const numberFor = (orders: m.Order[], o: m.Order) => orders.some(x => x.id !== o.id && m.shortNumber(x.number) === m.shortNumber(o.number)) ? o.number : m.shortNumber(o.number)
const formId = (o: m.Order) => 'step-' + o.taskId + '-' + o.id
function step(p: Trip, o: m.Order) {
  const can = p.preview || p.unavailable?.has(o.id) ? [] : m.allowed(o, p.tasks)
  return can.includes('arrive') ? 'arrive' : can.includes('deliver') ? 'handover' : ''
}

export function TripPage(p: Trip) {
  const { orders, index } = p, active = orders[index]!, multi = orders.length > 1
  const back = !m.travelling(active) && !m.CLOSED.includes(active.state) ? taskUrl(active.taskId) + (p.row ? '#' + p.row : '') : '/tasks'
  return <Page ctx={p.ctx} title="Рейс" back={back} live trip>
    {p.preview && <p class="flash" data-card-refresh={orderUrl(active)} role="status">Показана сохранённая карточка. Проверяем данные…</p>}
    <div class="track" data-index={index}>
      {orders.map((o, i) => <section class="slide" data-url={orderUrl(o)} data-state={o.state} data-stop={m.stop(o)} inert={i !== index}>
        <TripCard {...p} o={o} />
      </section>)}
    </div>
    <div class="dock">
      <div role="status" data-announcement class="sr-only"></div>
      {orders.some(o => o.state === 'RETURNING') && <div class="returns">{orders.map((o, i) => o.state === 'RETURNING' && <button class="link" data-to={i}>В магазин · № {m.shortNumber(o.number)}</button>)}</div>}
      {orders.map((o, i) => {
        const action = step(p, o)
        const label = action === 'handover' ? 'Вручить' : p.tasks ? 'Я на месте' : 'Иду от машины'
        return <div data-panel={orderUrl(o)} hidden={i !== index}>
          {action && <Slider form={formId(o)} label={label + ' · № ' + numberFor(orders, o)} />}
          {action === 'handover' && <a class="link refuse" href={orderUrl(o) + '/return'}>Отказ</a>}
        </div>
      })}
      {multi && <div class="pager">
        <button data-dir="-1" aria-label="Предыдущий заказ">‹</button>
        <div>{orders.map((o, i) => <button data-to={i} aria-label={'№ ' + numberFor(orders, o) + ', ' + STATE[o.state]} aria-current={i === index ? 'step' : undefined}>
          {m.stop(o) || o.state === 'RETURNING' || p.unavailable?.has(o.id) ? '!' : m.CLOSED.includes(o.state) ? '✓' : '•'}
        </button>)}</div>
        <button data-dir="1" aria-label="Следующий заказ">›</button>
      </div>}
    </div>
  </Page>
}

function TripCard(p: Trip & { o: m.Order }) {
  const { o } = p, url = orderUrl(o), action = step(p, o), count = p.counts?.get(o.id)
  const picker = !['DELIVERING', 'WAITING_CLIENT', 'DELIVERED', 'FINISHED'].includes(o.state)
  const main = picker ? o.picker : o.client, other = picker ? o.client : o.picker
  const summary = [count && plural(count, 'пакет', 'пакета', 'пакетов'), o.items.some(i => i.frozen) && 'Есть заморозка', o.amount && 'Сумма ' + o.amount, o.payment, o.weight].filter(Boolean).join(' · ')
  const far = o.state === 'DELIVERING' ? { lat: o.lat, lon: o.lon, who: 'клиента' } : m.pickingUp(o, p.tasks) || o.state === 'READY' ? { lat: o.hub?.lat, lon: o.hub?.lon, who: 'магазина' } : null
  return <>
    <div class="heading"><h1>№ {m.shortNumber(o.number)}</h1><StateLabel o={o} /><Badges o={o} /></div>
    {m.stop(o) && <p class="flash bad" role="alert">{m.stop(o)}</p>}
    {p.unavailable?.has(o.id) && <p class="flash bad">Не удалось загрузить карточку. Потяните вниз для повтора.</p>}
    {far?.lat && far.lon && <p class="flash bad" hidden data-far-lat={far.lat} data-far-lon={far.lon} data-far-max={o.hub?.confirmDistance || 300} data-far-who={far.who}></p>}
    {o.state === 'RETURNING' && o.hub && <section class="card"><h2>Куда вернуть товары</h2><p>{o.hub.name}</p><Address place={o.hub} /></section>}
    <section class="card"><Address place={o} /><strong>{interval(o)}</strong></section>
    {o.comment && <section class="card wish"><h2>Комментарий</h2><p class="note">{o.comment}</p></section>}
    <Wishes o={o} />
    {o.b2b && <section class="card wish"><h2>B2B-доставка</h2><p>{o.company}</p><p>Отдайте клиенту 2 экземпляра документов. Заберите один, с подписями и печатями на каждой странице</p></section>}
    {!p.preview && <div class="card person" data-primary-call>
      {main.name && <strong>{main.name}</strong>}<OrderCall o={o} picker={picker} />
    </div>}
    {summary && <p class="card">{summary}</p>}
    {action && <form id={formId(o)} data-step method="post" action={url + '/' + action} hx-boost="false">
      <input type="hidden" name="state" value={o.state} />
      {action === 'handover' ? <Checks o={o} url={url} /> : <small>Клиент получит уведомление о прибытии</small>}
    </form>}
    {!p.preview && !p.unavailable?.has(o.id) && o.state === 'RETURNING' && <Confirm id={'return-' + o.id} open="Ожидать приёма возврата" title="Передали возврат сборщику?" text={'№ ' + numberFor(p.orders, o) + ' · ' + o.address} yes="Да, передал" action={url + '/handback'} hidden={{ state: o.state }} />}
    {!p.preview && !m.travelling(o) && !m.CLOSED.includes(o.state) && <a class="button" href={taskUrl(o.taskId) + (p.row ? '#' + p.row : '')}>Изъять из ячеек · К рейсу</a>}
    <details class="card"><summary>Детали заказа</summary>
      <small>Для поддержки — № {o.number}</small>
      <p>{[o.departBy && 'Выехать до ' + o.departBy, o.arriveBy && 'Приехать до ' + o.arriveBy, o.deliverBy && 'Отдать до ' + o.deliverBy].filter(Boolean).join(' · ')}</p>
      {!p.preview && <div class="person"><p>{picker ? 'Клиент' : 'Сборщик'}<br /><strong>{other.name}</strong></p><OrderCall o={o} picker={!picker} /></div>}
    </details>
  </>
}

type PickupGroup = { o: m.Order, cells: m.Cell[], packages: number }

export function PickupPage(p: { ctx: Ctx, task: m.Task, groups: PickupGroup[], tasks: boolean, manual: boolean }) {
  const { groups, task } = p
  const rows = groups.flatMap(({ o, cells }) => cells.map((c, index) => ({ o, c, index })))
  rows.sort((a, b) => a.c.rack - b.c.rack || a.c.number - b.c.number)
  const zones = [...new Set([...Object.keys(CELL), ...rows.map(x => x.c.type)])]
  const scan = rows.find(({ c }) => c.codes.length && c.left)
  const waiting = m.loadingOrders(task)
  const ready = waiting.length && waiting.every(o => m.allowed(o, p.tasks).includes('depart'))
  return <Page ctx={p.ctx} title="Изъятие из ячеек" back="/tasks" live>
    <h1>Изъятие из ячеек</h1>
    <p>{taskTitle(task)} · {task.clientInterval}</p>
    {task.orders.filter(o => o.state === 'RETURNING').map(o => <a class="link" href={orderUrl(o)}>В магазин · № {m.shortNumber(o.number)}</a>)}
    <article class="card pickup-stops">{task.orders.map(o => <div>
      <Stop o={o} ctx={p.ctx} />
      <OrderCall o={o} picker />
    </div>)}</article>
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
        return <li id={`cell-${o.id}-${index}`} data-cell data-order={o.id} data-left={c.left} data-total={c.total}>
          <a href={orderUrl(o) + `?row=cell-${o.id}-${index}`}><strong>{c.rack}-{c.number}</strong><small>Заказ № {m.shortNumber(o.number)}</small></a>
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
        {!p.manual && !cells.length && <p>Заказ не размещён в ячейках. Заберите его у сборщика</p>}
        {m.stop(o) ? <p class="flash bad">{m.stop(o)}</p> : <div data-finish hidden={rest > 0}>
          {p.tasks && !p.manual && (cells.length || o.state === 'EXTRACTING_STARTED') ? <Post action={orderUrl(o) + '/extracted'} text={'Готово · № ' + m.shortNumber(o.number)} hidden={{ state: o.state }} /> : <a class="button secondary" href={orderUrl(o)}>К заказу</a>}
        </div>}
      </section>
    })}
    {ready ? <footer class="departure">
      <form data-step id="depart" method="post" action={taskUrl(task.id) + '/depart'} hx-boost="false">
        <input type="hidden" name="manifest" value={m.manifest(task)} />
        {waiting.some(o => o.b2b) && <Check name="docs">Взял документы с печатями, по 2 экземпляра для B2B</Check>}
        {p.manual && <Bags />}
      </form>
      <Slider form="depart" label={'Выехать · № ' + waiting.map(o => numberFor(waiting, o)).join(', ')} />
    </footer> : <p class="flash">Выехать можно, когда погружены все заказы</p>}
  </Page>
}

function Checks(p: { o: m.Order, url: string }) {
  const { o } = p, changes = o.items.filter(i => i.returned > 0)
  return <>
    {o.atDoor && <section class="card stack"><h2>Фото у двери</h2><p>Все пакеты должны быть в кадре, на фоне места.</p>
        <label class="button secondary">Открыть камеру<input type="file" accept="image/*" capture="environment" data-photo /></label>
        <img data-preview alt="Снимок пакетов" hidden /><button type="button" class="secondary" data-share hidden>Сохранить или отправить снимок</button>
        <small>Способ отправки таких фото в Ленту не найден. Снимок остаётся на телефоне, сохраните его.</small><Check name="door">Пакеты у двери, фото сделано</Check></section>}
      {o.b2b && <section class="card stack"><h2>Документы</h2><Check name="copy">Клиент вернул один экземпляр</Check><Check name="sign">Печать и подпись есть на каждой странице</Check></section>}
      {changes.length > 0 && <section class="card"><h2>Изменения в заказе</h2><p>Позиций с отказом — {changes.length}</p><a class="link" href={p.url + '/return'}>Исправить</a></section>}
      <p>{changes.length ? 'После вручения верните отказные товары сборщику.' : 'Нажимайте, когда заказ уже у клиента.'}</p>
  </>
}

export function ReturnPage(p: { orders: m.Order[], ctx: Ctx, o: m.Order, url: string }) {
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
    <footer><a class="button" href={p.url}>Готово, к вручению</a>
      <Confirm id="all" open="Полный возврат заказа" secondary title="Полный возврат заказа" text={'№ ' + numberFor(p.orders, o) + ' · ' + o.address + '. Клиент не принимает заказ?'} yes="Да, уверен" action={action} hidden={{ all: '1' }} /></footer>
  </Page>
}

export function ReworkPage(p: { ctx: Ctx, r: m.Rework }) {
  const { r } = p, back = r.kind === 'return', next = m.REWORK_NEXT[r.state], url = `/rework/${r.kind}/${r.id}`
  const text = r.state === 'ACCEPTED' ? (back ? 'Выехать к клиенту' : 'Начать довоз') : r.state === 'DELIVERING' ? 'Иду от машины' : back ? 'Товары у меня' : 'Завершить довоз'
  return <Page ctx={p.ctx} title={back ? 'Возврат' : 'Довоз'} back="/tasks" live>
    <h1>{back ? 'Забрать возврат' : 'Довоз'} № {m.shortNumber(r.id)}</h1><p><b class="state ok">{reworkState(r.state)}</b> <small>по заказу № {m.shortNumber(r.orderId)}</small></p>
    {r.comment && <p class="flash">{r.comment}</p>}
    <section class="card"><h2>{back ? 'Откуда забрать товары' : 'Адрес доставки'}</h2><Address place={r.client} /><div class="person"><p>Клиент<br /><strong>{r.client.name}</strong></p><Call number={r.orderId} person={r.client} /></div></section>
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
