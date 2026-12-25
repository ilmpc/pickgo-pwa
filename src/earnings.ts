import type { Courier, Shift } from './courier'
import type { Store } from './db'
import * as m from './model'

// СПб. Все ставки в рублях. Пробег смены не равен оплачиваемому плечу заказа.
export const rates = {
  order: 240, medium: 63, heavy: 110, extra: 196, freeKm: 5, km: 16, excess: 10.7, minute: 4.84,
  packages: [
    // часы, километры, цена, компенсация
    [2, 50, 1145, 400], [6, 50, 1382, 600], [6, 100, 1915, 600],
    [8, 50, 1541, 700], [8, 100, 2074, 700], [8, 120, 2287, 700],
    [12, 100, 2391, 1000], [12, 120, 2604, 1000], [14, 100, 2550, 1000], [14, 120, 2763, 1000],
  ] as const,
}
export const rentals = [{ key: 'none', name: 'Без аренды', hours: 0, km: 0, cost: 0, refund: 0 },
  ...rates.packages.map(([h, km, cost, refund]) => ({ hours: h, key: h + '/' + km, name: `Kia Rio · ${h} ч / ${km} км`, km, cost, refund }))]
export type Rental = { key: string, start?: number, mileage: number | null }
export const defaultRental: Rental = { key: '8/50', mileage: null }
export const bonus = (kg: number) => kg > 75 ? rates.extra : kg >= 40 ? rates.heavy : kg >= 20 ? rates.medium : 0
const round = (n: number) => Math.round(n * 100) / 100
export function usage(rental: Rental, from: number, now: number) {
  const pkg = rentals.find(x => x.key === rental.key)!
  const elapsed = Math.max(0, Math.floor((now - (rental.start ?? from)) / 60000))
  const left = Math.max(0, pkg.hours * 60 - elapsed)
  const kmLeft = rental.mileage === null ? null : round(Math.max(0, pkg.km - rental.mileage))
  const minutesOver = pkg.cost ? Math.max(0, elapsed - pkg.hours * 60) : 0
  const kmOver = pkg.cost ? round(Math.max(0, (rental.mileage ?? 0) - pkg.km)) : 0
  return { pkg, elapsed, left, kmLeft, minutesOver, kmOver,
    minuteCost: round(minutesOver * rates.minute), kmCost: round(kmOver * rates.excess) }
}

export function estimate(count: number, weight: number, rental: Rental, distances: (number | null)[] = [], from = 0, now = from) {
  const used = usage(rental, from, now)
  const orders = count * rates.order, refund = used.pkg.refund
  const rent = round(used.pkg.cost + used.minuteCost + used.kmCost)
  const distancePay = round(distances.reduce<number>((sum, km) => sum + Math.max(0, (km ?? 0) - rates.freeKm) * rates.km, 0))
  const total = round(orders + weight + distancePay + refund - rent)
  return { orders, weight, distancePay, rent, refund, total, used, needed: total > 0 ? 0 : Math.floor(-total / rates.order) + 1 }
}

export function forecast(rental: Rental, from: number, now: number, count: number, orders: number, minutes: number | null, km: number) {
  const used = usage(rental, from, now), { pkg } = used
  const average = count ? Math.ceil(Math.max(0, now - from) / 60000 / count) : null
  const duration = minutes ?? (average === null ? null : average * orders)
  if (duration === null) return { average, duration, gain: null, comparison: null }
  const paidMinutes = pkg.cost ? Math.max(0, duration - used.left) : 0
  const paidKm = !pkg.cost || used.kmLeft === null ? 0 : round(Math.max(0, km - used.kmLeft))
  const gain = round(orders * rates.order - paidMinutes * rates.minute - paidKm * rates.excess)
  // Сравниваем полную стоимость за один и тот же интервал, включая уже накопленный перерасход.
  const next = pkg.cost && rentals.find(x => x.hours > pkg.hours && x.km >= pkg.km)
  const net = (key: string) => {
    const end = usage({ ...rental, key, mileage: rental.mileage === null ? null : rental.mileage + km }, from, now + duration * 60000)
    return end.pkg.cost - end.pkg.refund + end.minuteCost + end.kmCost
  }
  const comparison = next ? { ...next, saving: round(net(pkg.key) - net(next.key)) } : null
  return { average, duration, paidMinutes, paidKm, gain, comparison }
}

// Время на часах относится к ближайшим к началу смены суткам.
export function rentalStart(clock: string, from: number) {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(clock)) return NaN
  const start = timestamp(day(from) + ' ' + clock)
  return start + Math.round((from - start) / 864e5) * 864e5
}
export const day = (ms: number) => new Date(ms).toLocaleDateString('sv-SE', { timeZone: 'Europe/Moscow' })
export function timestamp(value: string) {
  const iso = value.trim().replace(' ', 'T')
  return Date.parse(iso + (/(Z|[+-]\d\d:?\d\d)$/.test(iso) ? '' : '+03:00'))
}
type Window = { id: string, open: string, close: string }
export function currentWindow(windows: Window[], now: number) {
  return windows.filter(w => timestamp(w.open) <= now && (!w.close || now < timestamp(w.close)))
    .sort((a, b) => timestamp(b.open) - timestamp(a.open))[0]
}
export function shiftStart(start: string, now: number) {
  const clock = start.match(/^(\d\d:\d\d)/)?.[1]
  if (!clock) return NaN
  const at = timestamp(day(now) + ' ' + clock)
  return at > now ? at - 864e5 : at
}

type Sections = Awaited<ReturnType<Courier['statistics']>>
export function metrics(sections: Sections) {
  const fields = sections.flatMap(s => s.fields)
  const value = (name: RegExp) => fields.find(f => name.test(f.name.trim()))?.value.trim() || ''
  const count = (name: RegExp) => {
    const n = value(name).match(/^(\d+)\s*(?:шт\.?)?$/i)
    return n ? Number(n[1]) : null
  }
  const km = value(/^Пробег$/i).match(/^([\d]+(?:[.,]\d+)?)\s*км$/i)
  return {
    delivered: count(/^(?:Доставлено|Вручено) заказов$/i),
    trips: count(/^(?:Количество рейсов|Рейсов)$/i),
    medium: count(/^Заказов 20[-–]40 кг$/i), heavy: count(/^Заказов 40\+ кг$/i),
    km: km ? Number(km[1]!.replace(',', '.')) : null,
  }
}

type Receipt = { at: number, kg: number | null, trip: string }
export function receipt(o: m.Order, at: number): Receipt | null {
  if (!['DELIVERED', 'FINISHED'].includes(o.state) || o.hasReturns || o.items.some(i => i.returned > 0)) return null
  const kg = o.weight.trim().match(/^(\d+(?:[.,]\d+)?)\s*(?:кг)?$/i)
  return { at: timestamp(o.deliveredAt) || at, kg: kg ? Number(kg[1]!.replace(',', '.')) : null, trip: o.trip }
}

export class ShiftTotals {
  private receipts = new Map<string, Receipt | null>()
  private start = 0
  constructor(private store: Store) {}

  record(o: m.Order) {
    const item = receipt(o, Date.now())
    this.receipts.set(o.id, item)
    if (item) this.store.saveDelivery(o.id, item.at, item.kg)
  }

  async read(cr: Courier | null, session: string, profile?: Shift, now = Date.now()) {
    const windows = cr ? await cr.shifts(day(now - 864e5), day(now)).catch(() => []) : []
    const active = currentWindow(windows, now)
    const from = active ? timestamp(active.open) : shiftStart(profile?.start || '', now)
    if (!Number.isFinite(from)) return null
    if (this.start !== from) { this.start = from; this.receipts.clear() }
    const stats = metrics(active && cr ? await cr.statistics(active.id).catch(() => []) : [])
    const entries = this.store.shiftEntries(session, from, now)
    // Дозагрузка по журналу возможна в order*. Для courierTask* нужен ещё taskId.
    const queue = entries.filter(x => !this.receipts.has(x.id) && cr && !cr.tasks)
    await Promise.all(Array.from({ length: Math.min(3, queue.length) }, async () => {
      while (queue.length) {
        const row = queue.shift()!
        try {
          if (!cr) return
          const order = await cr.order('', row.id)
          this.receipts.set(row.id, receipt(order, row.at))
        } catch { /* При следующей сверке повторим чтение. */ }
      }
    }))
    const verified: Receipt[] = []
    let fallback = 0
    for (const row of entries) {
      const item = this.receipts.get(row.id)
      if (item === null) continue
      if (item && item.at >= from && item.at <= now + 60000) verified.push(item)
      else if (!item && row.confirmed && row.at >= from && row.at <= now + 60000) verified.push({ at: row.at, kg: row.kg, trip: '' })
      else if (!item) fallback++
    }
    const count = stats.delivered === null ? verified.length + fallback : Math.max(stats.delivered, verified.length)
    const weights = verified.filter(x => x.kg !== null)
    let weight = weights.reduce((n, x) => n + bonus(x.kg!), 0)
    const incomplete = weights.length < count
    if (incomplete && stats.delivered === count && stats.medium !== null && stats.heavy !== null && stats.medium + stats.heavy <= count) {
      // Сводка объединяет 40–75 и >75. Уточняем только известные заказы.
      weight = stats.medium * rates.medium + stats.heavy * rates.heavy +
        Math.min(stats.heavy, weights.filter(x => x.kg! > 75).length) * (rates.extra - rates.heavy)
    }
    const trips = stats.trips ?? (verified.length === count && verified.every(x => x.trip) ? new Set(verified.map(x => x.trip)).size : null)
    const rental = this.store.rental(from)
    return { from, stats, count, trips, incomplete, rental, ...estimate(count, weight, rental, [], from, now) }
  }
}

export type Totals = NonNullable<Awaited<ReturnType<ShiftTotals['read']>>>
export function remaining(lists: m.Lists) {
  const orders = m.deliveries(lists).filter(t => !t.rework).flatMap(t => t.orders)
  return new Set(orders.filter(o => !m.CLOSED.includes(o.state) && o.state !== 'RETURNING').map(o => o.id)).size
}
