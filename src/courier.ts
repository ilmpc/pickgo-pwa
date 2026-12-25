import { RpcError, type Call } from './rpc'
import * as m from './model'

// В orderGet внутренний id отличается от номера, по которому открыли заказ.
function legacyOrder(o: any) {
  const id = m.id(o?.hubOrderId || o?.id)
  if (!id || id === '0') throw new RpcError('bad', 'Лента прислала заказ без номера')
  return { ...o, id }
}

/** Операции курьера поверх обеих веток API. */
export class Courier {
  constructor(private call: Call, public tasks: boolean) {}

  static async open(call: Call) {
    const s = m.obj(m.obj(await call('appSettingsGet')).settings)
    // Отсутствующий флаг приложение 4.4.2 трактует как ветку order*.
    return new Courier(call, s.useCourierOrderTasks === true)
  }

  async lists(readyOnly = false): Promise<m.Lists> {
    const get = (t: string, b: string) => this.tasks
      ? this.call('courierTasksList', { category: 'COURIER_LIST_CATEGORY_' + t })
      : this.call('orderDeliveryTaskList', { filter: b, showRedelivery: true })
    const [ready, way] = await Promise.all([get('READY_FOR_DELIVERING', 'readyForDelivery'), readyOnly ? { tasks: [] as any[], nextHubInfo: null } : get('DELIVERING', 'delivering')])
    if (!Array.isArray(ready.tasks) || !Array.isArray(way.tasks)) throw new RpcError('bad', 'Лента прислала неполный список заказов')
    // В orderDeliveryTaskList id бывает 0 сразу у нескольких заказов.
    const parse = (t: any) => this.tasks ? m.task(t) : m.task({ ...t, orders: m.arr(t.orders).map(legacyOrder) })
    return { ready: ready.tasks.map(parse), way: way.tasks.map(parse), hub: m.hub(ready.nextHubInfo) || m.hub(way.nextHubInfo) }
  }

  async task(id: string, readyOnly = false): Promise<m.Task> {
    if (this.tasks) return m.task((await this.call('getCourierTask', { taskId: id })).task)
    const { ready, way } = await this.lists(readyOnly)
    const found = [...ready, ...way].filter(t => t.id === id && !t.rework)
    if (!found.length) throw new RpcError('rpc', 'Рейса больше нет в ваших заказах')
    // Один рейс может попасть в обе вкладки разными заказами.
    return { ...found[0]!, orders: found.flatMap(t => t.orders).filter((o, i, a) => a.findIndex(x => x.id === o.id) === i) }
  }

  async order(taskId: string, id: string): Promise<m.Order> {
    if (this.tasks) return this.pick(await this.call('getCourierTaskOrder', { taskId, orderId: id }), taskId, id)
    if (!id || id === '0') throw new RpcError('bad', 'В списке заказов потяните экран вниз и откройте заказ снова')
    const result = legacyOrder((await this.call('orderGet', { orderId: id })).order)
    if (m.id(result.id) !== id) throw new RpcError('bad', 'Лента вернула другой заказ')
    return m.order(result, null, taskId)
  }

  private pick(result: any, taskId: string, id: string) {
    const t = m.task({ taskId, ...m.obj(result.task) })
    const o = t.orders.find(o => o.id === id)
    if (!o) throw new RpcError('rpc', 'Заказа больше нет в этом рейсе')
    return o
  }
  private num(id: string) {
    const n = Number(id)
    if (!/^\d+$/.test(id) || !Number.isSafeInteger(n)) throw new RpcError('bad', 'Некорректный номер')
    return n
  }

  async setState(o: m.Order, a: m.Action): Promise<void> {
    const s = m.TARGET[a]
    if (this.tasks) await this.call('updateCourierTaskOrderState', {
      taskId: o.taskId, orderId: o.id, state: m.tState(s),
      // Штатный клиент явно передаёт true только для «Забрать заказ».
      returnFullOrders: a === 'take',
    })
    else await this.call('orderUpdate', { order: { id: o.id, status: s } })
  }

  /** Групповой выезд. Возвращает номера заказов, которые не удалось отправить. */
  async departAll(t: m.Task): Promise<string[]> {
    if (this.tasks) {
      await this.call('updateCourierTaskAllOrdersStates', { taskId: t.id, state: m.tState('DELIVERING') })
      return []
    }
    const failed: string[] = []
    for (const o of t.orders) if (m.allowed(o, false).includes('depart')) {
      try { await this.setState(o, 'depart') } catch (e) {
        if (!(e instanceof RpcError) || e.kind !== 'rpc') throw e
        failed.push(o.number)
      }
    }
    return failed
  }

  /** left — сколько остаётся у клиента: приложение 4.4.2 отправляет «всего минус отказ». */
  async setCount(o: m.Order, i: m.Item, left: number): Promise<void> {
    if (this.tasks) await this.call('courierTaskOrderUpdate', { taskId: o.taskId, orderId: o.id, item: { sku: i.sku, count: left } })
    else await this.call('orderUpdate', { order: { id: o.id, items: [{ sku: i.sku, count: left, ...(i.sampleId == null ? {} : { sampleId: i.sampleId }) }] } })
  }
  async returnAll(o: m.Order): Promise<void> {
    if (this.tasks) await this.call('courierTaskOrderReturnAll', { taskId: o.taskId, orderId: o.id })
    else await this.call('orderReturnall', { orderId: o.id })
  }

  async cells(ids: string[]): Promise<Map<string, m.Cell[]>> {
    const map = new Map(ids.map(i => [i, [] as m.Cell[]]))
    if (!ids.length) return map
    const res = await this.call('getCell', { order_ids: ids })
    if (!Array.isArray(res.orders)) throw new RpcError('bad', 'Лента не прислала ячейки заказа')
    for (const o of res.orders) map.set(m.id(o.orderId), m.cells(o))
    return map
  }
  async packages(id: string): Promise<number> {
    // Лента отдаёт один объект, модель в APK описывает список.
    const raw = (await this.call('getPackages', { order_id: id })).orderPackages, list = Array.isArray(raw) ? raw : raw ? [raw] : []
    return list.filter(p => m.id(p.orderId) === id).flatMap(p => m.arr(p.packageTypes)).reduce((n, t) => n + (Number(t.count) || 0), 0)
  }
  async extractCode(orderId: string, c: m.Cell, code: string): Promise<void> {
    await this.call('extractPackage', { order_id: orderId, package_code: code, rack_number: c.rack, number: c.number, type: c.type })
  }
  async extractCount(orderId: string, c: m.Cell, count: number): Promise<void> {
    await this.call('extractCellPackages', { order_id: orderId, cell: { number: c.number, rack_number: c.rack, type: c.type, count } })
  }
  async found(orderId: string, c: m.Cell): Promise<void> {
    await this.call('foundCellPackages', { order_id: orderId, cells: [{ number: c.number, rack_number: c.rack, type: c.type, count: c.lost }] })
  }

  async rework(kind: m.ReworkKind, id: string): Promise<m.Rework> {
    const r = await this.call(kind === 'return' ? 'returningGet' : 'redeliveryGet', { id: this.num(id) })
    return m.rework(kind, kind === 'return' ? r.returning : r.redelivery)
  }
  async setRework(r: m.Rework, s: m.State): Promise<void> {
    await (r.kind === 'return'
      ? this.call('updateReturningStatus', { id: this.num(r.id), status: 'RETURNING_STATUS_' + s })
      : this.call('updateRedeliveryStatus', { id: this.num(r.id), status: 'REDELIVERY_STATUS_' + s }))
  }

  async position(p: { lat: number, lon: number, speed: number, direction: number }): Promise<void> {
    await this.call('courierTrackingUpdate', { point: { lat: p.lat, lon: p.lon }, speed: Math.round(p.speed), direction: Math.round(p.direction) % 360 })
  }
  async shifts(start: string, end: string) {
    return m.arr((await this.call('getWorkshiftList', { start, end })).workshifts)
      .map(w => ({ id: m.id(w.shiftId), open: String(w.windowOpen ?? ''), close: String(w.windowClose ?? '') }))
  }
  async statistics(id: string) {
    return m.arr((await this.call('getWorkshiftStatistics', { shift_id: [this.num(id)] })).sections)
      .map(s => ({ title: String(s.section ?? ''), fields: m.arr(s.fields).map(f => ({ name: String(f.name ?? ''), value: String(f.value ?? ''), description: String(f.description ?? '') })) }))
  }
}

export type Shift = {
  active: boolean, courier: boolean, hub: string, hubId: string, stores: { id: string, name: string }[], name: string, start: string, end: string, stats: boolean
  number: string
  car: { name: string, title: string, needNumber: boolean } | null, isCar: boolean
  durations: { hours: string, label: string, end: string }[]
  ends: { value: string, label: string }[], lunches: { value: string, label: string }[]
  unsupported: string, message: string
}
const STEPS = ['tk', 'transport', 'transport_number', 'workshift_end', 'lunch', 'enable']

const localTime = (ms: number, timeZone: string) => new Date(ms).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', timeZone })
const minutes = (s: string) => { const x = /^(\d\d):(\d\d)/.exec(s); return x ? Number(x[1]) * 60 + Number(x[2]) : null }
/** Начало — сейчас или с открытия магазина, окончание не позже закрытия. Часы считаются в поясе телефона, как в приложении 4.4.2. */
function durations(periods: any, open: number | null, close: number | null, now: number) {
  if (open === null || close === null || open >= close || now >= close) return []
  const out: Shift['durations'] = []
  for (const h of Object.keys(m.obj(periods)).map(Number).filter(h => h > 0 && h <= 24).sort((a, b) => a - b)) {
    const end = Math.min(Math.max(now, open) + h * 60, close)
    out.push({ hours: String(h), label: String(periods[h]), end: `${String(Math.floor(end / 60)).padStart(2, '0')}:${String(end % 60).padStart(2, '0')}` })
    if (end === close) break // более длинные варианты закончатся тогда же
  }
  return out
}

export function shift(result: any, at = Date.now(), tz = 'Europe/Moscow'): Shift {
  const w = m.obj(result.workshift), h = m.obj(w.hubInfo), step = m.obj(result.step)
  const opts = (v: any, time = false) => Object.entries(m.obj(v)).map(([k, l]) => {
    const hm = (s: string) => /(?:^|[T ])(\d\d:\d\d)(?::\d\d)?/.exec(s)?.[1]
    return { value: time ? hm(String(l)) || hm(k) || '' : k, label: m.clock(l) || k }
  }).filter(o => o.value)
  const now = minutes(localTime(at, tz))!
  const ends = opts(h.workshiftEndList, true).filter(e => minutes(e.value)! > now)
  const transports = m.arr(w.availableTransport).map(t => ({ name: String(t.name), title: String(t.title || t.name), needNumber: t.hasTransportNumber === true }))
  // Курьер всегда на своей машине. В профиле Лента пишет название, а в списке ещё и код.
  const car = transports.find(t => t.title === 'car' || t.name === 'car') || null, transport = String(w.transport ?? '')
  return {
    active: w.isEnabled === true, courier: w.resourceType === 'courier', hub: String(h.name ?? ''), hubId: m.id(w.hubId),
    stores: step.key === 'tk' ? Object.entries(m.obj(step.values)).map(([id, name]) => ({ id, name: String(name) })) : [], name: String(m.obj(w.staffInfo).name ?? ''),
    start: m.clock(w.workshiftTimeStart), end: m.clock(w.workshiftTimeEnd), stats: m.obj(w.staffInfo).showStatistics !== false,
    car, isCar: transport === 'car' || !!car && transport === car.name, durations: durations(w.workShiftPeriods, minutes(String(h.openTime ?? '')), minutes(String(h.closeTime ?? '')), now),
    number: String(w.transportNumber ?? ''),
    ends, lunches: w.hasLunch !== false && w.isLunchEditable !== false ? opts(h.lunchesList) : [],
    unsupported: w.hasPhotoControl ? 'Магазин требует фото для выхода на смену. Начните её в штатном приложении'
      : step.key && !STEPS.includes(step.key) ? String(step.message || step.title || 'Требуется шаг, который здесь не поддержан. Начните смену в штатном приложении') : '',
    message: String(step.message || ''),
  }
}
export const getShift = async (call: Call, tz?: string) => shift(await call('staffWorkshiftStart_v2'), Date.now(), tz)
/** Лента сразу меняет магазин в профиле и присылает его часы работы. */
export const setStore = async (call: Call, id: string) => shift(await call('staffWorkshiftStart_v2', { key: 'tk', value: id }))

/** Переключатель «Доступен» из профиля приложения 4.4.2. Он шлёт именно логическое false, не строку. */
export const stopShift = async (call: Call) => shift(await call('staffWorkshiftStart_v2', { key: 'enable', value: false }))

/** Сначала точный номер, затем совпадение с начала, затем остальные. */
export function findStores(stores: Shift['stores'], query: string) {
  const norm = (s: string) => s.toLowerCase().replace(/[\s№]/g, ''), q = norm(query).replace(/^тк(?=\d)/, '')
  if (!q) return []
  const rank = (s: string) => { const n = norm(s).replace(/^тк(?=\d)/, ''); return n === q ? 0 : n.startsWith(q) ? 1 : n.includes(q) ? 2 : 3 }
  return stores.map(s => ({ ...s, rank: rank(s.name) })).filter(s => s.rank < 3).sort((a, b) => a.rank - b.rank || a.name.length - b.name.length || a.name.localeCompare(b.name, 'ru'))
}

/** Шаги отправляются по одному, как в приложении. После каждого учитывается ответ. */
export async function startShift(call: Call, v: { transport?: string, number?: string, end: string, lunch?: string }): Promise<Shift> {
  const steps = [['transport', v.transport], ['transport_number', v.number], ['workshift_end', v.end], ['lunch', v.lunch], ['enable', 'true']] as const
  let s: Shift | undefined
  for (const [key, value] of steps) {
    if (!value) continue
    s = shift(await call('staffWorkshiftStart_v2', { key, value }))
    if (s.unsupported) return s
  }
  return s!
}
