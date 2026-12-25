import type { Courier } from './courier'
import { CLOSED, type Order, type Task } from './model'
import { RpcError } from './rpc'

type Entry = {
  taskId: string, id: string, signature: string, multi: boolean, tasks: boolean
  order?: Order, at: number, retry: number, pending?: Promise<Order>
}

const key = (taskId: string, id: string) => JSON.stringify([taskId, id])
const FRESH = 60_000, RETRY = 15_000, MAX_AGE = 300_000

/** Только для отображения. Команды читают Ленту напрямую. Одна сессия на сервер. */
export class CardCache {
  private entries = new Map<string, Entry>()
  private queue: (() => void)[] = []
  private running = 0
  private expiry?: ReturnType<typeof setTimeout>

  // Не оставляем карточки в памяти после окончания работы и остановки опроса.
  private expireWhenIdle() {
    clearTimeout(this.expiry)
    this.expiry = setTimeout(() => this.clear(), MAX_AGE)
    this.expiry.unref()
  }

  clear() { this.entries.clear() }

  invalidate(subject: string) {
    for (const [k, e] of this.entries) {
      if (subject === 'shift' || subject === 'order ' + e.id || subject === 'task ' + e.taskId) this.entries.delete(k)
    }
  }

  get(taskId: string, id: string) {
    const k = key(taskId, id), entry = this.entries.get(k)
    if (entry?.order && Date.now() - entry.at >= MAX_AGE) entry.order = undefined
    return entry
  }

  previews() {
    return [...this.entries.values()].map(e => this.get(e.taskId, e.id)!)
  }

  /** Без scope получен весь список, иначе только один рейс. */
  sync(cr: Courier, tasks: Task[], scope?: string) {
    this.expireWhenIdle()
    const active = new Set<string>()
    for (const t of tasks) for (const o of t.orders) {
      if (t.rework || CLOSED.includes(o.state)) continue
      const k = key(t.id, o.id), signature = JSON.stringify(o)
      active.add(k)
      let e = this.get(t.id, o.id)
      if (!e || e.signature !== signature || e.tasks !== cr.tasks) {
        e = { taskId: t.id, id: o.id, signature, multi: false, tasks: cr.tasks, at: 0, retry: 0 }
        this.entries.set(k, e)
      }
      e.multi = t.orders.length > 1
      if ((!e.order || Date.now() - e.at >= FRESH) && Date.now() >= e.retry) {
        void this.read(cr, t.id, o.id).catch(() => { /* Следующая сверка повторит после паузы. */ })
      }
    }
    for (const [k, e] of this.entries) if ((!scope || e.taskId === scope) && !active.has(k)) this.entries.delete(k)
  }

  /** Явное открытие запрашивает свежую карточку или присоединяется к предзагрузке. */
  read(cr: Courier, taskId: string, id: string): Promise<Order> {
    const k = key(taskId, id), e = this.entries.get(k)
    if (!e) return cr.order(taskId, id)
    if (e.pending) return e.pending
    const load = async () => {
      if (this.running >= 3) await new Promise<void>(resolve => this.queue.push(resolve))
      else this.running++
      try {
        if (this.entries.get(k) !== e) throw new RpcError('bad', 'Заказ изменился')
        const order = await cr.order(taskId, id)
        if (this.entries.get(k) !== e) throw new RpcError('bad', 'Заказ изменился')
        e.order = order
        e.at = Date.now()
        e.retry = 0
        return order
      } catch (error) {
        e.retry = Date.now() + RETRY
        throw error
      } finally {
        e.pending = undefined
        const next = this.queue.shift()
        if (next) next()
        else this.running--
      }
    }
    e.pending = load()
    return e.pending
  }
}
