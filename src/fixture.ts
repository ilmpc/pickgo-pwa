import { RpcError, type Call } from './rpc'
import type { State, ReworkKind } from './model'

/** Только для тестов. Поддельный сервер: отвечает на те же методы, что и Лента. Все данные вымышлены. */
type DItem = { sku: string, name: string, unit: 'ST' | 'GW', count: number, left: number, price: string, frozen?: boolean }
type DCell = { type: string, rack: number, number: number, codes: string[] | null, count: number, taken: string[], gone: number }
type DOrder = {
  id: number, state: State, paid: boolean, b2b?: string, address: string, lat: string, lon: string, comment?: string, name: string
  from: string, to: string, quiet?: boolean, atDoor?: boolean, items: DItem[], cells: DCell[], bags: number, readyAt?: number, closeAt?: number
}
type DTask = { id: number, title: string, orders: DOrder[], showAt: number, rework?: { kind: ReworkKind, id: number, state: State } }
export type Demo = { branch: 'tasks' | 'orders', until: number, end: string, transport: string, number: string, started: number, store?: string, tasks: DTask[], next: number }

const HUB = { id: 118, name: 'Лента № 118', address: 'Наб. Обводного канала, 118', point: { lat: 59.907, lon: 30.307 }, hubAreaRadius: 300, deliveryConfirmDistance: 300 }
const hhmm = (t: number) => new Date(t).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Moscow' })
const STORES: Record<string, string> = { 118: 'ТК118', 6001: 'ТК250', 7: 'ТК25', 8: 'ТК2501', 9: 'ТК1250' }
const HOUR = 3600e3

export const demoState = (branch: Demo['branch'] = 'tasks'): Demo =>
  ({ branch, until: 0, end: '', transport: '', number: '', started: 0, tasks: [], next: 1845 })

const it = (sku: string, name: string, count: number, price: string, unit: DItem['unit'] = 'ST', frozen = false): DItem => ({ sku, name, unit, count, left: count, price, frozen })

function firstTasks(now: number): DTask[] {
  return [
    { id: 501, title: 'Рейс на 2 адреса', showAt: now, orders: [
      { id: 1842, state: 'READY', paid: true, name: 'Анна', address: 'Измайловский пр., 16, кв. 41', lat: '59.913', lon: '30.297', from: hhmm(now + HOUR), to: hhmm(now + 2 * HOUR), bags: 3,
        comment: 'Подъезд со двора, 3 этаж',
        items: [it('100', 'Молоко 3,2 %, 930 мл', 2, '178.00'), it('101', 'Хлеб бородинский', 1, '64.00'), it('102', 'Яблоки', 1200, '156.00', 'GW'), it('103', 'Пельмени, 800 г', 1, '389.00', 'ST', true)],
        cells: [{ type: 'CELL_TYPE_NORMAL', rack: 2, number: 14, codes: ['201', '202'], count: 2, taken: [], gone: 0 }, { type: 'CELL_TYPE_FROZEN', rack: 7, number: 3, codes: ['203'], count: 1, taken: [], gone: 0 }] },
      { id: 1843, state: 'PICKING', readyAt: now + 40e3, paid: true, name: 'Игорь', address: 'Садовая ул., 55, кв. 8', lat: '59.923', lon: '30.310', from: hhmm(now + HOUR), to: hhmm(now + 2 * HOUR), bags: 2, quiet: true, atDoor: true,
        items: [it('110', 'Вода 5 л', 2, '198.00'), it('111', 'Корм для кошек', 6, '312.00')],
        cells: [{ type: 'CELL_TYPE_LARGE', rack: 1, number: 2, codes: null, count: 2, taken: [], gone: 0 }] },
    ] },
    { id: 502, title: 'Довоз', showAt: now, orders: [], rework: { kind: 'redelivery', id: 71, state: 'ACCEPTED' } },
    { id: 503, title: 'Возврат', showAt: now, orders: [], rework: { kind: 'return', id: 72, state: 'ACCEPTED' } },
    { id: 504, title: 'Заказ для компании', showAt: now + 90e3, orders: [single(1844, now, 'ООО «Ромашка»')] },
  ]
}
const single = (id: number, now: number, b2b?: string): DOrder => ({
  id, state: 'READY', paid: true, b2b, name: b2b ? 'Мария' : 'Олег', address: 'Гороховая ул., 40', lat: '59.928', lon: '30.324', from: hhmm(now + HOUR), to: hhmm(now + 3 * HOUR), bags: 1, cells: [],
  items: [it('120', 'Кофе в зёрнах, 1 кг', 3, '4470.00'), it('121', 'Сахар, 1 кг', 2, '158.00')],
})

/** Что изменилось само: сборка закончилась, сборщик принял возврат. */
export function tick(d: Demo, now: number) {
  for (const t of d.tasks) for (const o of t.orders) {
    if (o.state === 'PICKING' && o.readyAt && now >= o.readyAt) o.state = 'READY'
    if (o.state === 'RETURNED' && o.closeAt && now >= o.closeAt) o.state = 'FINISHED'
  }
}
const DONE: State[] = ['DELIVERED', 'RETURNED', 'RETURN_GOODS', 'FINISHED', 'CANCELED']
const WAY: State[] = ['DELIVERING', 'WAITING_CLIENT', 'RETURNING', 'RETURNED']
const B: Partial<Record<State, string>> = { PICKING: 'ASSEMBLE_INCOMPLETE', READY: 'ASSEMBLE_COMPLETE' }
const NEXT: Partial<Record<State, State[]>> = {
  READY: ['LOADING'], LOADING: ['EXTRACTING_FINISHED', 'DELIVERING'], EXTRACTING_STARTED: ['EXTRACTING_FINISHED'], EXTRACTING_FINISHED: ['DELIVERING'],
  DELIVERING: ['WAITING_CLIENT'], WAITING_CLIENT: ['DELIVERED'], RETURNING: ['RETURNED'],
}
const no = (m: string) => new RpcError('rpc', m)

export function demoCall(d: Demo, now = Date.now()): Call {
  tick(d, now)
  const full = (o: DOrder, t: DTask): any => ({
    id: d.branch === 'tasks' ? String(o.id) : o.id, hubOrderId: String(o.id), title: '№ ' + o.id, taskId: String(t.id),
    deliveryAddress: o.address, latitude: o.lat, longitude: o.lon, comment: o.comment ?? null, comments: { courierComment: o.comment ? 'Код домофона 15К' : null, pickerComment: 'Бананы зелёные' }, totalWeight: '4,8 кг', isB2b: !!o.b2b,
    customerInfo: { name: o.name, phone: '+7 000 000-00-01', cleanPhone: '+70000000001' }, pickerStaffInfo: { groupId: 1, name: 'Елена', phone: '+7 000 000-00-02' },
    paymentInfo: { paymentTitle: o.paid ? 'Оплачен онлайн' : 'Не оплачен', paymentType: 'sbp', needToPay: !o.paid },
    timeInfoDisplay: { deliveryFrom: o.from, deliveryTo: o.to, beginLoadingTimePlan: hhmm(d.started + .3 * HOUR), beginDeliveringTimePlan: hhmm(d.started + .5 * HOUR), arrivalTimePlan: o.from, deliveredTimePlan: o.to },
    deliveryInfo: { dontRingDoorbell: !!o.quiet, leaveAtTheDoor: !!o.atDoor }, proInfo: { companyName: o.b2b ?? '' }, hubInfo: HUB,
    ...(d.branch === 'tasks' ? { state: 'ORDER_COURIER_TASK_STATE_' + o.state } : { statusInfo: { text: '', alias: B[o.state] ?? o.state } }),
    itemsList: o.items.map((i, k) => ({ sku: i.sku, name: i.name, position: k, count: i.count, countActual: i.count, countCourier: i.left, countWaitReturn: o.state === 'FINISHED' ? 0 : i.count - i.left, countReturned: o.state === 'FINISHED' ? i.count - i.left : 0, unit: i.unit, price: i.price, totalPrice: i.price, storage: { name: i.frozen ? 'Заморозка' : '' } })),
  })
  const compact = (o: DOrder) => ({ orderId: String(o.id), title: '№ ' + o.id, state: 'ORDER_COURIER_TASK_STATE_' + o.state, isPaid: o.paid, isB2b: !!o.b2b, customerInfo: { name: o.name, phone: '+7 000 000-00-01', cleanPhone: '+70000000001' }, timeInfoDisplay: { deliveryFrom: o.from, deliveryTo: o.to }, hubInfo: HUB })
  const asTask = (t: DTask, orders = t.orders) => ({
    taskId: d.branch === 'tasks' ? String(t.id) : t.id, title: t.title, status: 'ready', isMultidrop: t.orders.length > 1,
    deliveryTimeInfo: { courierInterval: t.orders[0] ? 'до ' + t.orders[0].to : '', clientInterval: t.orders[0] ? t.orders[0].from + '–' + t.orders[0].to : '' },
    orders: orders.map(o => d.branch === 'orders' ? { ...full(o, t), id: 0 } : full(o, t)), ...(d.branch === 'tasks' ? { compactOrders: orders.map(compact) } : {}),
    ...(t.rework?.kind === 'redelivery' ? { redeliveryId: t.rework.id, redeliveryStatus: 'REDELIVERY_STATUS_' + t.rework.state } : {}),
    ...(t.rework?.kind === 'return' ? { returnId: t.rework.id, returnStatus: 'RETURNING_STATUS_' + t.rework.state } : {}),
  })
  const visible = () => d.tasks.filter(t => t.showAt <= now)
  const onWay = (t: DTask) => t.rework ? ['DELIVERING', 'WAITING_CLIENT'].includes(t.rework.state) : t.orders.some(o => WAY.includes(o.state))
  const over = (t: DTask) => t.rework ? DONE.includes(t.rework.state) : t.orders.every(o => DONE.includes(o.state) && o.state !== 'RETURNED')
  const list = (way: boolean) => ({ tasks: visible().filter(t => !over(t) && onWay(t) === way).map(t => asTask(t)), nextHubInfo: HUB })
  const find = (oid: any) => {
    for (const t of visible()) for (const o of t.orders) if (String(o.id) === String(oid)) return { t, o }
    throw no('Заказ не найден')
  }
  const left = (o: DOrder) => o.cells.reduce((n, c) => n + c.count - c.gone, 0)
  const move = (o: DOrder, s: State) => {
    if (d.branch === 'orders' && o.state === 'READY' && s === 'DELIVERING') { /* в ветке order* нет LOADING */ }
    else if (!NEXT[o.state]?.includes(s)) throw no('Статус заказа уже изменился')
    if (!o.paid && s !== 'RETURNED') throw no('Заказ не оплачен')
    if ((s === 'EXTRACTING_FINISHED' || s === 'DELIVERING') && left(o)) throw no('В ячейках остались пакеты заказа')
    o.state = s === 'DELIVERED' && o.items.some(i => i.left < i.count) ? 'RETURNING' : s
    if (s === 'RETURNED') o.closeAt = now + 20e3
  }
  const setCount = (o: DOrder, i: any) => {
    const item = o.items.find(x => x.sku === i.sku)
    if (o.state !== 'WAITING_CLIENT' || !item) throw no('Состав сейчас менять нельзя')
    if (!Number.isInteger(i.count) || i.count < 0 || i.count > item.count) throw no('Неверное количество')
    item.left = i.count
  }
  const returnAll = (o: DOrder) => {
    if (o.state !== 'WAITING_CLIENT') throw no('Возврат сейчас недоступен')
    o.items.forEach(i => { i.left = 0 }); o.state = 'RETURNING'
  }
  const cell = (oid: any, q: any) => {
    const c = find(oid).o.cells.find(c => c.rack === q.rack_number && c.number === q.number && c.type === q.type)
    if (!c) throw no('Ячейка не найдена')
    return c
  }
  const shift = () => {
    const on = d.until > now, ends = Object.fromEntries([2, 4, 6].map(h => { const t = hhmm(Math.ceil((now + h * HOUR) / 9e5) * 9e5); return [t, t] }))
    return { workshift: {
      isEnabled: on, isEnabledForTk: true, hubId: d.store ?? '118', resourceType: 'courier', hasLunch: false, transport: d.transport, transportNumber: d.number,
      workshiftTimeStart: on ? hhmm(d.started) : null, workshiftTimeEnd: d.end || null, staffInfo: { name: 'Учебный курьер', showStatistics: true },
      availableTransport: [{ name: '4', title: 'car', image: '', hasTransportNumber: true }, { name: '1', title: 'foot', image: '', hasTransportNumber: false }],
      workShiftPeriods: { 2: '2 часа', 4: '4 часа', 12: 'Весь день' }, hubInfo: { ...HUB, name: STORES[d.store ?? '118'], openTime: '00:00:00', closeTime: '23:59:00', workshiftEndList: ends, lunchesList: {} },
    }, step: on ? null : { key: 'tk', value: d.store ?? '118', values: STORES } }
  }
  const reworkOf = (kind: ReworkKind, rid: any) => {
    const t = d.tasks.find(t => t.rework?.kind === kind && t.rework.id === rid)
    if (!t) throw no('Поручение не найдено')
    return t.rework!
  }
  const reworkBody = (r: NonNullable<DTask['rework']>, prefix: string) => ({
    id: r.id, orderId: '1790', status: prefix + r.state, comment: r.kind === 'return' ? 'Клиент просил забрать нераспечатанную упаковку' : 'Привезти недостающий товар',
    client: { name: 'Пётр', phone: '+7 000 000-00-03', latitude: 59.918, longitude: 30.318, address: 'Казанская ул., 20' }, hub: { name: HUB.name, latitude: 59.907, longitude: 30.307, address: HUB.address },
    items: [{ sku: '130', quantity: 1, name: 'Чай чёрный, 100 пак.', isFrozen: false, isWeight: false }],
  })
  const setRework = (kind: ReworkKind, p: any) => {
    const r = reworkOf(kind, p.id), s = String(p.status).replace(/^\w+_STATUS_/, '') as State
    if (({ ACCEPTED: 'DELIVERING', DELIVERING: 'WAITING_CLIENT', WAITING_CLIENT: 'FINISHED' } as any)[r.state] !== s) throw no('Статус поручения уже изменился')
    r.state = s
  }
  /** Настоящий сервер не приводит типы. */
  const text = (v: any) => { if (typeof v !== 'string') throw no('error proxy: invalid value for string type'); return v }
  const T = (s: string) => s.replace('ORDER_COURIER_TASK_STATE_', '') as State

  const methods: Record<string, (p: any) => any> = {
    appSettingsGet: () => ({ settings: { useCourierOrderTasks: d.branch === 'tasks', isNeedUseNotifier: false } }),
    staffWorkshiftStart_v2: p => {
      if (p.key === 'tk') { if (!STORES[p.value]) throw no('ТК не найден'); d.store = p.value }
      if (p.key === 'transport') d.transport = p.value === '4' ? 'car' : p.value
      if (p.key === 'transport_number') d.number = p.value
      if (p.key === 'workshift_end') d.end = p.value
      if (p.key === 'enable' && p.value === false) d.until = 0
      else if (p.key === 'enable') {
        if (!d.end) throw no('Время окончания смены не выбрано')
        const [h, m] = d.end.split(':').map(Number), [nh, nm] = hhmm(now).split(':').map(Number)
        d.until = now + ((h! * 60 + m! - nh! * 60 - nm! + 1440) % 1440) * 60e3
        d.started = now; d.tasks = firstTasks(now)
      }
      return shift()
    },
    courierTasksList: p => list(p.category === 'COURIER_LIST_CATEGORY_DELIVERING'),
    orderDeliveryTaskList: p => list(p.filter === 'delivering'),
    getCourierTask: p => { const t = visible().find(t => String(t.id) === p.taskId); if (!t) throw no('Рейс не найден'); return { task: asTask(t) } },
    getCourierTaskOrder: p => { const { t, o } = find(p.orderId); return { task: asTask(t, [o]) } },
    orderGet: p => {
      if (typeof p.orderId !== 'string' || !p.orderId || p.orderId === '0') throw no('order not found')
      const { t, o } = find(p.orderId)
      return { order: { ...full(o, t), id: o.id + 100000 } }
    },
    updateCourierTaskOrderState: p => { const { t, o } = find(p.orderId); move(o, T(p.state)); return { task: asTask(t, [o]) } },
    updateCourierTaskAllOrdersStates: p => {
      const t = visible().find(t => String(t.id) === p.taskId)!
      for (const o of t.orders) if (['LOADING', 'EXTRACTING_FINISHED'].includes(o.state) && o.paid && !left(o)) o.state = T(p.state)
      return { task: asTask(t) }
    },
    courierTaskOrderUpdate: p => { const { t, o } = find(p.orderId); setCount(o, p.item); return { task: asTask(t, [o]) } },
    courierTaskOrderReturnAll: p => { const { t, o } = find(p.orderId); returnAll(o); return { task: asTask(t, [o]) } },
    orderUpdate: p => { const { t, o } = find(text(p.order.id)); if (p.order.status) move(o, p.order.status); for (const i of p.order.items ?? []) setCount(o, i); return { order: full(o, t), requiredAddressScan: null } },
    orderReturnall: p => { const { t, o } = find(text(p.orderId)); returnAll(o); return { order: full(o, t) } },
    getCell: p => ({ orders: p.order_ids.map(text).map((oid: string) => ({ orderId: String(oid), cellTypes: find(oid).o.cells.map(c => ({ type: c.type, cells: [{ number: c.number, rackNumber: c.rack, packageCodes: c.codes, packageCount: c.count, extracted: { count: c.gone, package_codes: c.taken }, found: { count: 0 }, lost: { count: 0 } }] })) })) }),
    getPackages: p => ({ orderPackages: { orderId: text(p.order_id), isPrinted: true, packageTypes: [{ type: 'PACKAGE_TYPE_NORMAL', count: find(p.order_id).o.bags, packages: [] }] } }),
    extractPackage: p => { const c = cell(p.order_id, p); if (!c.codes?.includes(p.package_code) || c.taken.includes(p.package_code)) throw no('Пакет не найден'); c.taken.push(p.package_code); c.gone++; return {} },
    extractCellPackages: p => { const c = cell(p.order_id, p.cell); if (!(p.cell.count > 0) || p.cell.count > c.count - c.gone) throw no('Неверное количество'); c.gone += p.cell.count; return {} },
    foundCellPackages: () => ({}),
    redeliveryGet: p => ({ redelivery: reworkBody(reworkOf('redelivery', p.id), 'REDELIVERY_STATUS_') }),
    returningGet: p => ({ returning: reworkBody(reworkOf('return', p.id), 'RETURNING_STATUS_') }),
    updateRedeliveryStatus: p => { setRework('redelivery', p); return {} },
    updateReturningStatus: p => { setRework('return', p); return {} },
    courierTrackingUpdate: p => {
      for (const n of [p.direction, p.speed]) if (!Number.isInteger(n) || n < -2147483648 || n > 2147483647) throw no('expected int32')
      return {}
    },
    getWorkshiftList: p => ({ workshifts: [
      ...(d.until > now && p.start <= new Date(d.started + 3 * HOUR).toISOString().slice(0, 10) && p.end >= new Date(d.started + 3 * HOUR).toISOString().slice(0, 10)
        ? [{ shiftId: 9003, windowOpen: new Date(d.started).toISOString(), windowClose: new Date(d.until).toISOString() }] : []),
      { shiftId: 9002, windowOpen: p.end + ' 10:00:00', windowClose: p.end + ' 16:00:00' }, { shiftId: 9001, windowOpen: p.start + ' 12:00:00', windowClose: p.start + ' 18:00:00' }] }),
    getWorkshiftStatistics: p => { if (!Array.isArray(p.shift_id)) throw no('error proxy: proto: syntax error')
      if (p.shift_id[0] === 9003) {
        const done = d.tasks.filter(t => !t.rework).flatMap(t => t.orders).filter(o => ['DELIVERED', 'FINISHED'].includes(o.state) && o.items.every(i => i.left === i.count))
        return { sections: [{ section: 'Основное', fields: [{ name: 'Пробег', value: '12.30 км' }, { name: 'Доставлено заказов', value: done.length + ' шт' }, { name: 'Заказов 20-40 кг', value: '0 шт' }, { name: 'Заказов 40+ кг', value: '0 шт' }] }] }
      }
      return { sections: [{ section: 'Доставка', fields: [{ name: 'Вручено заказов', value: '14', description: '' }, { name: 'Вовремя', value: '93 %', description: 'Учебное значение' }] }, { section: 'Возвраты', fields: [{ name: 'Оформлено', value: '1', description: '' }] }] } },
  }
  return async (method, params: any = {}) => {
    const f = methods[method]
    if (!f) throw no('Учебный сервер не знает метод ' + method)
    return structuredClone(f(params))
  }
}
