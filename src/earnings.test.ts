import { test, expect } from 'bun:test'
import { bonus, forecast, rentalStart, usage, currentWindow, defaultRental, estimate, metrics, receipt, remaining, shiftStart, ShiftTotals, timestamp } from './earnings'
import { Store } from './db'
import { Courier } from './courier'
import { order } from './model'

test('вес в кг, нижние границы включены, 75 остаётся во второй группе', () => {
  expect([0, 19.999, 20, 39.999, 40, 75, 75.001].map(bonus)).toEqual([0, 0, 63, 63, 110, 110, 196])
  const o = order({ id: 1, totalWeight: '20,01 кг', state: 'FINISHED' }, null, '1')
  expect(receipt(o, 1)?.kg).toBe(20.01)
  expect(receipt({ ...o, weight: '' }, 1)?.kg).toBeNull()
  expect(receipt({ ...o, hasReturns: true }, 1)).toBeNull()
  for (const state of ['RETURNING','RETURNED','CANCELED','RETURN_GOODS','WAITING_CLIENT'] as const) expect(receipt({ ...o, state }, 1)).toBeNull()
})

test('аренда за смену, отрицательный итог, перепробег и нулевой баланс', () => {
  expect(estimate(0, 0, defaultRental)).toMatchObject({ total: -841, needed: 4 })
  expect(estimate(13, 362, defaultRental)).toMatchObject({ orders: 3120, total: 2641, needed: 0 })
  expect(estimate(4, 0, defaultRental, [4, 5, 6.5, null]).distancePay).toBe(24)
  expect(estimate(0, 0, { ...defaultRental, mileage: 51.5 }).rent).toBe(1557.05)
  expect(estimate(0, 0, { key: 'none', mileage: 80 })).toMatchObject({ total: 0, needed: 1, rent: 0, refund: 0 })
})

test('после полуночи берём начало вчерашней смены, граница закрытия не входит', () => {
  const w = { id: '1', open: '2026-12-24 22:30:00', close: '2026-12-25 06:30:00' }
  const now = timestamp('2026-12-25 01:00:00')
  expect(currentWindow([w], now)).toEqual(w)
  expect(currentWindow([w], timestamp(w.close))).toBeUndefined()
  expect(shiftStart('22:30', now)).toBe(timestamp(w.open))
  expect(timestamp(w.open)).toBe(Date.parse('2026-12-24T19:30:00Z'))
})

test('неизвестный формат не превращается в ноль', () => {
  expect(metrics([{ title:'', fields:[{ name:'Доставлено заказов', value:'—', description:'' }] }]).delivered).toBeNull()
  expect(metrics([]).km).toBeNull()
})

test('сводка и перечитанные заказы не складываются, возвраты и дубли не попадают в итог', async () => {
  const db = new Store(':memory:'), now = timestamp('2026-12-25 01:00:00')
  let remote: number | null = 1, reads = 0
  const cr = new Courier(async (m, p: any) => {
    if (m === 'getWorkshiftList') return { workshifts: [{ shiftId: 1, windowOpen: '2026-12-24 22:00:00', windowClose: '2026-12-25 06:00:00' }] }
    if (m === 'getWorkshiftStatistics') return { sections: [{ fields: [
      { name: 'Доставлено заказов', value: remote === null ? '—' : remote + ' шт' }, { name: 'Пробег', value: '62,77 км' },
      { name: 'Заказов 20-40 кг', value: '1 шт' }, { name: 'Заказов 40+ кг', value: '1 шт' },
    ] }] }
    if (m === 'orderGet') {
      reads++
      return { order: { id: p.orderId, statusInfo: { alias: 'FINISHED' }, hasReturns: p.orderId === '3', totalWeight: p.orderId === '1' ? '22.300' : '76', deliveryInfo: { tripNumber: '1' } } }
    }
    throw Error(m)
  }, false)
  for (const id of [1, 2, 2, 3, 4]) db.db.run("INSERT INTO journal VALUES(?, 'me', ?, 'deliver', 'ok')", [now - (id === 4 ? 5 : 2) * 3600000, 'order ' + id])
  const totals = new ShiftTotals(db)
  expect(await totals.read(cr,'me',undefined,now)).toMatchObject({ count: 2, weight: 259, trips: 1, rent: 1541 })
  remote = 4
  expect(await totals.read(cr,'me',undefined,now)).toMatchObject({ count: 4, incomplete: true, trips: null, weight: 259 })
  remote = null
  expect(await totals.read(cr,'me',undefined,now)).toMatchObject({ count: 2, stats: { delivered: null } })
  expect(reads).toBe(3)
})

test('остаток исключает отдельные поручения, возвраты и закрытые заказы', () => {
  const orders = ['READY','RETURNING','FINISHED','CANCELED','DELIVERING'].map((state,i) => order({ id: i + 1, state },null,'10'))
  const task = { id:'10', orders }
  expect(remaining({ ready:[task], way:[task,{ ...task, rework: { kind:'return', id:'2' } }] } as any)).toBe(2)
})

test('при недоступности Ленты резервный журнал ограничен сменой, дубли и возврат исключены', async () => {
  const db = new Store(':memory:'), now = timestamp('2026-12-25 01:00:00')
  for (const [hours, id, action] of [[4, 1, 'deliver'], [2, 2, 'deliver'], [1, 2, 'deliver'], [1, 3, 'deliver'], [0, 3, 'delivery-return']] as const)
    db.db.run("INSERT INTO journal VALUES(?, 'me', ?, ?, 'ok')", [now - hours * 3600000, 'order ' + id, action])
  const data = await new ShiftTotals(db).read(null, 'me', { start: '22:30' } as any, now)
  expect(data).toMatchObject({ count: 1, incomplete: true, trips: null, stats: { delivered: null }, total: -601 })
})

test('точная граница 8/50, предупреждение и перерасход аренды', () => {
  const pkg = { ...defaultRental, mileage: 50 }
  expect(usage(pkg, 0, 450 * 60000)).toMatchObject({ left: 30, kmLeft: 0 })
  expect(usage(pkg, 0, 480 * 60000)).toMatchObject({ left: 0, kmLeft: 0, minuteCost: 0, kmCost: 0 })
  const over = estimate(4, 0, { ...pkg, mileage: 51 }, [], 0, 481 * 60000)
  expect(over.used).toMatchObject({ minuteCost: 4.84, kmCost: 10.7 })
  expect(over.total).toBe(103.46)
  expect(usage({ ...pkg, start: 60000 }, 0, 481 * 60000).minuteCost).toBe(0)
  expect(rentalStart('23:30', timestamp('2026-12-25 01:00'))).toBe(timestamp('2026-12-24 23:30'))
})

test('оценка ожидания и частично платные минуты и километры, сравнение с 12/100', () => {
  const f = forecast({ ...defaultRental, mileage: 48 }, 0, 470 * 60000, 10, 1, 25, 5)
  expect(f).toMatchObject({ average: 47, duration: 25, paidMinutes: 15, paidKm: 3, gain: 135.3 })
  expect(f.comparison).toMatchObject({ key: '12/100', saving: -445.3 })
  expect(forecast(defaultRental, 0, 470 * 60000, 10, 2, null, 50)).toMatchObject({ duration: 94, paidMinutes: 84, paidKm: 0, gain: 73.44 })
  expect(forecast(defaultRental, 0, 470 * 60000, 0, 1, null, 0).gain).toBeNull()
})

test('уже оплаченный перерасход не вычитается второй раз, отрицательная прибавка', () => {
  const f = forecast({ ...defaultRental, mileage: 60 }, 0, 500 * 60000, 8, 1, 60, 3)
  expect(f).toMatchObject({ paidMinutes: 60, paidKm: 3, gain: -82.5 })
  expect(forecast({ ...defaultRental, key: 'none' }, 0, 500 * 60000, 8, 1, 60, 3).gain).toBe(240)
})

test('предупреждение только за 30 минут и после окончания аренды', async () => {
  const { rentalWarning } = await import('./views')
  expect(rentalWarning(usage(defaultRental, 0, 449 * 60000))).toBe('')
  expect(rentalWarning(usage(defaultRental, 0, 450 * 60000))).toContain('30 мин')
  expect(rentalWarning(usage(defaultRental, 0, 480 * 60000))).toContain('истёк')
  expect(rentalWarning(usage({ key: 'none', mileage: null }, 0, 480 * 60000))).toBe('')
})
