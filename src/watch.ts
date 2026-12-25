import type { Lists, Order, State, Task } from './model'
import { CLOSED, isWaiting, shortNumber, stop } from './model'

export type Notice = { title: string, body: string, url: string, tag: string }
/** Последнее известное состояние заданий для сравнения. Ключ заказа — «рейс/заказ». */
export type Snapshot = Record<string, { state: State, held: boolean, number: string, url: string }>

const orderUrl = (o: Order) => `/tasks/${encodeURIComponent(o.taskId)}/orders/${encodeURIComponent(o.id)}`
const all = (l: Lists): Task[] => [...l.ready, ...l.way]

export function snapshot(l: Lists): Snapshot {
  const s: Snapshot = {}
  for (const t of all(l)) {
    if (t.rework) s[`${t.rework.kind}/${t.rework.id}`] = { state: t.rework.state, held: false, number: t.rework.id, url: `/rework/${t.rework.kind}/${t.rework.id}` }
    else for (const o of t.orders) s[`${o.taskId}/${o.id}`] = { state: o.state, held: !!stop(o) && o.state !== 'CANCELED', number: o.number, url: orderUrl(o) }
  }
  return s
}

/** События от магазина. Собственные команды курьера уведомлений не дают. На экран блокировки не попадают адрес, имя и телефон. */
export function diff(a: Snapshot | null, b: Snapshot): Notice[] {
  if (!a) return []
  const out: Notice[] = []
  const add = (key: string, title: string, body: string, url: string) => out.push({ title, body, url, tag: key })
  for (const [k, n] of Object.entries(b)) {
    const was = a[k], no = '№ ' + shortNumber(n.number)
    if (!was) {
      if (CLOSED.includes(n.state)) continue
      if (k.startsWith('redelivery/')) add(k, 'Новое поручение', `Довоз ${no}`, n.url)
      else if (k.startsWith('return/')) add(k, 'Новое поручение', `Забрать возврат ${no}`, n.url)
      else add(k, 'Новый заказ', `Заказ ${no} ${isWaiting(n.state) ? 'собирается' : 'готов к выдаче'}`, n.url)
    } else if (n.state === 'CANCELED' && was.state !== 'CANCELED') add(k, 'Заказ отменён', `Заказ ${no}. Проверьте, что делать с пакетами`, n.url)
    else if (n.held && !was.held) add(k, 'Доставка приостановлена', `Заказ ${no}. Откройте карточку`, n.url)
    else if (!n.held && was.held) add(k, 'Доставку можно продолжить', `Заказ ${no}`, n.url)
    else if (n.state === 'READY' && isWaiting(was.state)) add(k, 'Заказ собран', `Заказ ${no} готов к выдаче`, n.url)
    else if ((n.state === 'FINISHED' || n.state === 'RETURN_GOODS') && (was.state === 'RETURNED' || was.state === 'RETURNING')) add(k, 'Возврат принят', `Заказ ${no}`, n.url)
  }
  for (const [k, was] of Object.entries(a)) if (!b[k]) {
    if (was.state === 'RETURNED' || was.state === 'RETURNING') add(k, 'Заказ с возвратом пропал из списка', `№ ${shortNumber(was.number)}. Уточните у сборщика, принят ли возврат`, '/tasks')
    else if (!CLOSED.includes(was.state)) add(k, 'Заказ снят с вас', `№ ${shortNumber(was.number)} больше нет в списке`, '/tasks')
  }
  return out
}
