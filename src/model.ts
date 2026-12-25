import { RpcError } from './rpc'

/** Единая модель для веток courierTask* (T) и order* (B). */
export const STATES = ['ACCEPTED', 'PICKING', 'READY', 'EXTRACTING_STARTED', 'LOADING', 'EXTRACTING_FINISHED',
  'DELIVERING', 'WAITING_CLIENT', 'DELIVERED', 'RETURNING', 'RETURNED', 'RETURN_GOODS', 'FINISHED', 'CANCELED', 'UNKNOWN'] as const
export type State = typeof STATES[number]
export type Person = { name: string, phone: string }
export type Item = { sku: string, name: string, unit: 'шт' | 'гр', total: number, returned: number, price: string, frozen: boolean, sampleId: number | null, editable: boolean }
export type Order = {
  id: string, taskId: string, number: string, state: State
  paid: boolean | null, needToPay: boolean | null, payment: string, amount: string, b2b: boolean, company: string
  address: string, lat: number | null, lon: number | null, comment: string
  client: Person, picker: Person, from: string, to: string
  loadBy: string, departBy: string, arriveBy: string, deliverBy: string
  trip: string, deliveredAt: string, hasReturns: boolean, weight: string, quiet: boolean, atDoor: boolean, items: Item[], hub: Hub | null
}
export type Hub = { name: string, address: string, lat: number | null, lon: number | null, confirmDistance: number | null }
export type ReworkKind = 'redelivery' | 'return'
export type Task = {
  id: string, title: string, orders: Order[], rework: { kind: ReworkKind, id: string, state: State } | null
  courierInterval: string, clientInterval: string, returnBy: string
}
export type Lists = { ready: Task[], way: Task[], hub: Hub | null }
export type Rework = { kind: ReworkKind, id: string, orderId: string, state: State, comment: string, client: Person & Place, hub: Place & { name: string }, items: { name: string, quantity: number, unit: string, frozen: boolean }[] }
export type Place = { address: string, lat: number | null, lon: number | null }
export type Cell = { type: string, rack: number, number: number, codes: string[], taken: string[], total: number, left: number, lost: number }

const str = (v: any) => v == null ? '' : String(v)
export const obj = (v: any): any => v && typeof v === 'object' ? v : {}
export const arr = (v: any): any[] => Array.isArray(v) ? v : []
export function shortNumber(number: string): string {
  const digits = number.replace(/\D/g, '')
  return digits.length >= 4 ? digits.slice(-4) : number
}

export function id(v: any): string {
  // Длинный номер, потерявший точность, опаснее отказа.
  if (typeof v === 'number' && !Number.isSafeInteger(v)) throw new RpcError('bad', 'Номер в ответе Ленты не помещается в безопасный диапазон')
  return str(v)
}
const coord = (v: any) => { const n = v == null || v === '' ? NaN : Number(v); return Number.isFinite(n) && n !== 0 ? n : null }
const place = (o: any): Place => ({ address: str(o.address), lat: coord(o.latitude ?? o.lat), lon: coord(o.longitude ?? o.lon) })
const bool = (v: any): boolean | null => typeof v === 'boolean' ? v : null
/** Время показываем таким, каким его прислал сервер: часовой пояс не подтверждён. */
export const clock = (v: any) => str(v).replace(/^\d{4}-\d\d-\d\d[T ](\d\d:\d\d).*$/, '$1')
const person = (o: any): Person => {
  const shown = str(o.phone), clean = str(o.cleanPhone || o.phone), ext = str(o.phoneExtension)
  // Скрытые цифры не восстанавливаем, даже если они есть в cleanPhone.
  const phone = /[*•xх]/i.test(shown) ? '' : clean.replace(/#/g, ',').replace(/[^\d+,]/g, '').replace(/^7/, '+7')
  return { name: str(o.name), phone: phone && ext ? phone + ',' + ext.replace(/\D/g, '') : phone }
}
export const hub = (v: any): Hub | null => {
  const h = obj(v)
  if (!h.name && !h.address) return null
  const p = obj(h.point)
  return { ...place({ address: h.address, latitude: p.lat ?? p.latitude, longitude: p.lon ?? p.longitude }), name: str(h.name), confirmDistance: Number(h.deliveryConfirmDistance) || null }
}

const T_PREFIX = 'ORDER_COURIER_TASK_STATE_'
const B_STATES: Record<string, State> = {
  ACCEPTED: 'ACCEPTED', ASSEMBLE_INCOMPLETE: 'PICKING', SAP_VALIDATING: 'PICKING', SAP_VALIDATING_ERROR: 'PICKING',
  SAP_VALIDATING_SUCCESS: 'PICKING', MARKING_RESCAN: 'PICKING', PACKAGING: 'PICKING', PLACING: 'PICKING', ASSEMBLE_COMPLETE: 'READY',
}
export function state(v: any): State {
  const raw = str(v).replace(/^(ORDER_COURIER_TASK_STATE|REDELIVERY_STATUS|RETURNING_STATUS)_/, '')
  return B_STATES[raw] || (STATES.includes(raw as State) ? raw as State : 'UNKNOWN')
}
export const tState = (s: State) => T_PREFIX + s

function item(v: any, dup: Set<string>): Item {
  const sku = str(v.sku), unit = v.unit === 'GW' ? 'гр' : 'шт'
  const total = Number(v.countActual ?? v.count ?? 0)
  const returned = Math.min(total, Number(v.countWaitReturn ?? 0) + Number(v.countReturned ?? 0))
  return {
    sku, name: str(v.name), unit, total, returned, price: str(v.totalPrice), sampleId: v.sampleId ?? null,
    frozen: /замор|frozen/i.test(JSON.stringify(v.storage ?? '')),
    // Повторяющийся SKU сервер не отличит, такие позиции меняет только штатный клиент.
    editable: !!sku && !dup.has(sku) && total > 0,
  }
}

/** Комментарий клиента и отдельная заметка курьеру. Заметку для сборщика не показываем. */
const comments = (...from: any[]) => [...new Set(from.flatMap(o => [obj(o.comments).courierComment, o.comment]).map(v => str(v).trim()).filter(Boolean))].join('\n')

/** compact — краткая карточка задания, full — полная. У ветки B есть только full. */
export function order(full: any, compact: any, taskId: string): Order {
  full = obj(full); compact = obj(compact)
  const time = { ...obj(compact.timeInfoDisplay), ...obj(full.timeInfoDisplay) }
  const pay = obj(full.paymentInfo), info = obj(full.deliveryInfo), items = arr(full.itemsList), pro = obj(full.proInfo)
  const skus = items.map(i => str(i.sku)), at = place({ latitude: full.latitude, longitude: full.longitude })
  const oid = id(full.id ?? compact.orderId)
  if (!oid) throw new RpcError('bad', 'Лента прислала заказ без номера')
  return {
    id: oid, taskId, number: str(full.hubOrderId || compact.title || full.title || oid).replace(/^.*№\s*/, ''),
    state: state(full.state ?? compact.state ?? obj(full.statusInfo).alias),
    paid: bool(compact.isPaid), needToPay: bool(pay.needToPay), payment: str(pay.paymentTitle), amount: str(full.totalPriceFact ?? full.totalPrice),
    b2b: !!(full.isB2b ?? compact.isB2b ?? pro.companyName), company: str(pro.companyName),
    address: str(full.deliveryAddress), lat: at.lat, lon: at.lon, comment: comments(full, compact),
    client: person(obj(full.customerInfo ?? compact.customerInfo)), picker: person(obj(full.pickerStaffInfo)),
    from: clock(time.deliveryFrom), to: clock(time.deliveryTo), loadBy: clock(time.beginLoadingTimePlan),
    departBy: clock(time.beginDeliveringTimePlan), arriveBy: clock(time.arrivalTimePlan), deliverBy: clock(time.deliveredTimePlan),
    trip: str(info.tripNumber || taskId), deliveredAt: str(time.deliveredTime), hasReturns: full.hasReturns === true,
    weight: str(full.totalWeight), quiet: !!info.dontRingDoorbell, atDoor: !!info.leaveAtTheDoor,
    items: items.map(i => item(obj(i), new Set(skus.filter((s, k) => skus.indexOf(s) !== k)))),
    hub: hub(full.hubInfo ?? compact.hubInfo),
  }
}

export function task(v: any): Task {
  v = obj(v)
  const full = arr(v.orders), compact = arr(v.compactOrders), time = obj(v.deliveryTimeInfo)
  const tid = id(v.taskId ?? v.tmsTaskId ?? v.orderId ?? full[0]?.id ?? compact[0]?.orderId ?? v.redeliveryId ?? v.returnId)
  const ids = [...new Set([...compact.map(o => id(o.orderId)), ...full.map(o => id(o.id))])]
  const rework = v.redeliveryId ? { kind: 'redelivery' as const, id: id(v.redeliveryId), state: state(v.redeliveryStatus) }
    : v.returnId ? { kind: 'return' as const, id: id(v.returnId), state: state(v.returnStatus) } : null
  return {
    id: tid, title: str(v.title), rework,
    orders: ids.map(i => order(full.find(o => id(o.id) === i), compact.find(o => id(o.orderId) === i), tid)),
    courierInterval: str(time.courierInterval), clientInterval: str(time.clientInterval), returnBy: clock(time.returnedToHubTimePlan),
  }
}

export function rework(kind: ReworkKind, v: any): Rework {
  v = obj(v)
  const client = obj(v.client), h = obj(v.hub)
  return {
    kind, id: id(v.id), orderId: id(v.orderId), state: state(v.status), comment: str(v.comment),
    client: { ...place(client), ...person(client) }, hub: { ...place(h), name: str(h.name) },
    items: arr(v.items).map(i => ({ name: str(i.name), quantity: Number(i.quantity) || 0, unit: i.isWeight ? 'гр' : 'шт', frozen: !!i.isFrozen })),
  }
}

export function cells(v: any): Cell[] {
  return arr(obj(v).cellTypes).flatMap(t => arr(t.cells).map((c: any) => {
    const codes = arr(c.packageCodes).map(String), taken = arr(obj(c.extracted).packageCodes ?? obj(c.extracted).package_codes).map(String)
    const total = Number(c.packageCount ?? codes.length) || 0
    const gone = Math.max(Number(obj(c.extracted).count) || 0, taken.length)
    return { type: str(t.type), rack: Number(c.rackNumber), number: Number(c.number), codes, taken, total, left: Math.max(0, total - gone), lost: Number(obj(c.lost).count) || 0 }
  }))
}

export const CLOSED: State[] = ['DELIVERED', 'RETURNED', 'RETURN_GOODS', 'FINISHED', 'CANCELED']
export const isWaiting = (s: State) => s === 'ACCEPTED' || s === 'PICKING'
export const isLoaded = (s: State) => s === 'LOADING' || s === 'EXTRACTING_FINISHED'

/** Почему заказ нельзя двигать дальше. Пустая строка — препятствий нет. */
export function stop(o: Order): string {
  if (o.state === 'CANCELED') return 'Заказ отменён'
  if (o.state === 'UNKNOWN') return 'Статус заказа не распознан. Продолжите в штатном приложении'
  if (CLOSED.includes(o.state) || o.state === 'RETURNING') return ''
  if (o.paid === false || (o.paid === null && o.needToPay)) return 'Доставка приостановлена: заказ не оплачен. Клиентская служба уже решает вопрос'
  if (o.paid === null && o.needToPay === null) return 'Лента не прислала статус оплаты. Потяните экран вниз, чтобы проверить заказ'
  return ''
}

export type Action = 'take' | 'extracted' | 'depart' | 'arrive' | 'deliver' | 'handback'
export const TARGET: Record<Action, State> = { take: 'LOADING', extracted: 'EXTRACTING_FINISHED', depart: 'DELIVERING', arrive: 'WAITING_CLIENT', deliver: 'DELIVERED', handback: 'RETURNED' }
/** Какие команды доступны из текущего состояния. tasks — ветка courierTask*. */
export function allowed(o: Order, tasks: boolean): Action[] {
  if (stop(o)) return []
  switch (o.state) {
    case 'READY': return tasks ? ['take'] : ['depart']
    case 'EXTRACTING_STARTED': return tasks ? ['extracted'] : []
    case 'LOADING': return tasks ? ['extracted', 'depart'] : []
    case 'EXTRACTING_FINISHED': return tasks ? ['depart'] : []
    case 'DELIVERING': return ['arrive']
    case 'WAITING_CLIENT': return ['deliver']
    case 'RETURNING': return ['handback']
    default: return []
  }
}
export const REWORK_NEXT: Partial<Record<State, State>> = { ACCEPTED: 'DELIVERING', DELIVERING: 'WAITING_CLIENT', WAITING_CLIENT: 'FINISHED' }

export const cellKey = (c: Cell) => [c.type, c.rack, c.number].join('/')
export const pickingUp = (o: Order, tasks: boolean) => tasks ? ['LOADING', 'EXTRACTING_STARTED'].includes(o.state) : o.state === 'READY'

export const deliveryRank = (s: State) => CLOSED.includes(s) ? 2 : isWaiting(s) ? 1 : 0

// Две категории Ленты могут содержать разные части одного рейса.
export function deliveries(lists: Lists): Task[] {
  const routes = new Map<string, Task>()
  for (const t of [...lists.way, ...lists.ready]) {
    const key = t.rework ? t.rework.kind + '/' + t.rework.id : 'task/' + t.id
    const route = routes.get(key) ?? { ...t, orders: [] as Order[] }
    for (const o of t.orders) if (!route.orders.some(x => x.id === o.id)) route.orders.push(o)
    routes.set(key, route)
  }
  const priority = (t: Task) => t.rework ? Number(CLOSED.includes(t.rework.state)) * 2 : Math.min(2, ...t.orders.map(o => deliveryRank(o.state)))
  return [...routes.values()].sort((a, b) => priority(a) - priority(b))
}

export const travelling = (o: Order) => ['DELIVERING', 'WAITING_CLIENT', 'RETURNING'].includes(o.state)
export const loadingOrders = (t: Task) => t.orders.filter(o => !CLOSED.includes(o.state) && !travelling(o))
export function nextStop(orders: Order[], after?: string) {
  const pos = orders.findIndex(o => o.id === after) + 1
  const rest = [...orders.slice(pos), ...orders.slice(0, pos)].filter(o => o.id !== after && !CLOSED.includes(o.state))
  return rest.find(o => o.state !== 'RETURNING') || rest[0]
}
export const manifest = (t: Task) => JSON.stringify(loadingOrders(t).map(o => [o.id, o.state]))
