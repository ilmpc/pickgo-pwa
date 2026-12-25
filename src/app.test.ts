import { expect, test, describe } from 'bun:test'
import { Store, type Session } from './db'
import { Push, validSub } from './push'
import { createApp } from './app'
import { CardCache } from './cards'
import { demoCall, demoState, type Demo } from './fixture'
import { Courier, findStores, startShift, shift } from './courier'
import { liveCall, RpcError, type Call } from './rpc'
import * as m from './model'
import { mapUrl } from './views'
import { diff, snapshot } from './watch'

const ORIGIN = 'https://pwa.test'
const SUB = { endpoint: 'https://web.push.apple.com/x', keys: { p256dh: 'a', auth: 'b' } }

function rig(live: { write: boolean, fetch: (method: string, params: any, token: string | null) => any }) {
  const store = new Store(':memory:'), sent: any[] = []
  const push = new Push(store, ORIGIN, async (_s, body) => { sent.push(JSON.parse(body)) })
  const http: any = async (_u: string, i: any) => {
    const b = JSON.parse(i.body), r = await live.fetch(b.method, b.params, i.headers.SessionToken ?? null)
    return r instanceof Response ? r : Response.json(r?.error ? r : { jsonrpc: '2.0', id: b.id, result: r })
  }
  const made = createApp(store, push, { origin: ORIGIN, api: 'https://api.test/jrpc', write: live.write, fetch: http, login: 'u', pass: 'p-secret' })
  let cookie = ''
  const req = async (method: string, path: string, body?: Record<string, string>, origin = ORIGIN) => {
    const r = await made.app.request(path, { method, headers: { cookie, ...(method === 'GET' ? {} : { origin, 'content-type': 'application/x-www-form-urlencoded' }) }, body: body && new URLSearchParams(body).toString() })
    const set = r.headers.get('set-cookie')
    if (set) cookie = set.split(';')[0]!
    return r
  }
  const fresh = async (path: string) => (await made.app.request(path, { headers: { 'X-Order-Fresh': '1' } })).text()
  const get = async (p: string) => (await req('GET', p)).text()
  /** Отправляет форму и открывает страницу, на которую она перевела. */
  const act = async (p: string, body: Record<string, string> = {}) => { const r = await req('POST', p, body); expect(r.status).toBe(303); return get(r.headers.get('location')!) }
  const session = () => store.byId((store.db.query('SELECT id FROM session').get() as any).id)!
  const edit = (f: (s: Session) => void) => { const s = session(); f(s); store.save(s) }
  return { ...made, store, sent, req, get, fresh, act, session, edit }
}
async function onShift(branch: Demo['branch'] = 'tasks') {
  const d = demoState(branch)
  const r = { ...rig({ write: true, fetch: (method, p) => method === 'authTokenGet' ? { token: 'T' } : demoCall(d)(method, p) }), demo: (f: (d: Demo) => void) => f(d) }
  expect(await r.act('/shift', { end: 'h2', number: 'а123вс178' })).toContain('Смена началась')
  r.demo(d => { d.tasks[0]!.orders[1]!.readyAt = 1 })
  return r
}
const A = '/tasks/501/orders/1842', B = '/tasks/501/orders/1843'

describe('рейс', () => {
  test('ветка заданий: ячейки, групповой выезд, частичный отказ, фото у двери, возврат', async () => {
    const r = await onShift()
    expect(await r.act(A + '/take', { state: 'READY' })).toContain('Изъятие из ячеек')
    expect(await r.act(A + '/depart', { state: 'LOADING' })).toContain('В ячейках остались пакеты')
    expect(await r.act(A + '/pickup', { code: '999' })).toContain('Оставьте его в ячейке')
    expect(await r.act(A + '/pickup', { code: '201' })).toContain('изъято 1 из 3')
    expect(await r.act(A + '/pickup', { code: '201' })).toContain('уже отсканирован')
    await r.act(A + '/pickup', { code: '202' }); await r.act(A + '/pickup', { code: '203' })
    expect(await r.act(A + '/extracted', { state: 'LOADING' })).toContain('У меня')
    expect(await r.act('/tasks/501/depart')).toContain('Ещё не погружены: № 1843')

    await r.act(B + '/take', { state: 'READY' })
    expect(await r.act(B + '/pickup', { cell: '0', key: 'CELL_TYPE_LARGE/1/2', count: '3' })).toContain('Проверьте количество')
    await r.act(B + '/pickup', { cell: '0', key: 'CELL_TYPE_LARGE/1/2', count: '2' })
    await r.act(B + '/extracted', { state: 'LOADING' })
    expect(await r.act('/tasks/501/depart')).toContain('Вы начали доставку')

    await r.act(A + '/arrive', { state: 'DELIVERING' })
    expect(await r.act(A + '/return', { sku: '100', was: '0', refused: '1' })).toContain('Отказ 1 из 2')
    expect(await r.act(A + '/return', { sku: '100', was: '0', refused: '2' })).toContain('Состав уже изменился')
    expect(await r.act(A + '/return', { sku: '102', was: '0', refused: '300' })).toContain('Неверное количество')
    expect(await r.act(A + '/handover', { state: 'WAITING_CLIENT' })).toContain('Верните')
    expect(await r.fresh(B)).toContain('Я на месте') // второй адрес не закрылся
    expect(await r.act(A + '/handback', { state: 'RETURNING' })).toContain('Ждёт приёма возврата')

    await r.act(B + '/arrive', { state: 'DELIVERING' })
    expect(await r.act(B + '/handover', { state: 'WAITING_CLIENT' })).toContain('Сфотографируйте все пакеты')
    expect(await r.act(B + '/handover', { state: 'WAITING_CLIENT', door: '1' })).toContain('№ 1843 вручён')
    expect(await r.act(B + '/handover', { state: 'WAITING_CLIENT', door: '1' })).toContain('Статус заказа уже изменился')
    const log = r.store.db.query("SELECT COUNT(*) n FROM journal WHERE subject='order 1843' AND action='deliver'").get() as any
    expect(log.n).toBe(1)
  })

  test('ветка заказов: другие кнопки и полный возврат', async () => {
    const r = await onShift('orders'), P = '/tasks/501/orders/1842'
    expect(await r.get(P)).not.toContain('Забрать заказ')
    for (const code of ['201', '202', '203']) await r.act(P + '/pickup', { code })
    expect(await r.act(P + '/depart', { state: 'READY' })).toContain('только со всем рейсом')
    r.demo(d => { d.tasks[0]!.orders[1]!.state = 'CANCELED' })
    await r.act(P + '/depart', { state: 'READY' })
    expect(await r.get(P)).toContain('Иду от машины')
    await r.act(P + '/arrive', { state: 'DELIVERING' })
    expect(await r.act(P + '/return', { all: '1' })).toContain('Полный возврат оформлен')
    expect(await r.get(P)).toContain('Ожидать приёма возврата')
  })

  test('неоплаченный и отменённый заказ блокируются', async () => {
    const r = await onShift()
    r.demo(d => { d.tasks[0]!.orders[0]!.paid = false; d.tasks[0]!.orders[1]!.state = 'CANCELED' })
    expect(await r.act(A + '/take', { state: 'READY' })).toContain('Доставка приостановлена')
    expect(await r.fresh(A)).not.toContain('/take"')
    expect(await r.fresh(B)).toContain('Заказ отменён')
  })

  test('B2B: документы до выезда и при вручении', async () => {
    const r = await onShift(), P = '/tasks/504/orders/1844'
    r.demo(d => { d.tasks[3]!.showAt = 0 })
    await r.act(P + '/take', { state: 'READY' })
    expect(await r.act(P + '/depart', { state: 'LOADING' })).toContain('взяли документы')
    await r.act(P + '/depart', { state: 'LOADING', docs: '1' })
    await r.act(P + '/arrive', { state: 'DELIVERING' })
    expect(await r.act(P + '/handover', { state: 'WAITING_CLIENT', copy: '1' })).toContain('Проверьте документы')
    expect(await r.act(P + '/handover', { state: 'WAITING_CLIENT', copy: '1', sign: '1' })).toContain('№ 1844 вручён')
  })

  for (const branch of ['tasks', 'orders'] as const) test('довоз и возврат, ветка ' + branch, async () => {
    const r = await onShift(branch)
    for (const p of ['/rework/redelivery/71', '/rework/return/72']) {
      await r.act(p, { state: 'ACCEPTED' })
      expect(await r.act(p, { state: 'ACCEPTED' })).toContain('уже изменился')
      expect(await r.act(p, { state: 'DELIVERING' })).toContain('У клиента')
      await r.act(p, { state: 'WAITING_CLIENT' })
    }
    expect(await r.get('/tasks')).not.toContain('/rework/')
  })

  test('комментарий отмечен точкой в списках, текст только в карточке', async () => {
    for (const branch of ['tasks', 'orders'] as const) {
      const r = await onShift(branch)
      const pages = await Promise.all(['/tasks', '/tasks/501', A].map(r.get))
      for (const page of pages.slice(0, 2)) {
        expect(page).toContain('aria-label="Есть комментарий" data-listed="1"')
        expect(page).not.toContain('Подъезд со двора')
      }
      expect(pages[2]!).toContain('Подъезд со двора')
      expect(pages[2]!).toContain('Код домофона 15К')
      expect(pages[2]!).not.toContain('Бананы')
      expect(pages[2]!.indexOf('Код домофона')).toBeGreaterThan(pages[2]!.indexOf('aria-label="Маршрут"'))
    }
    expect(m.order({ id: 1, comment: ' Тест ', comments: { courierComment: 'Тест' } }, null, '1').comment).toBe('Тест')
  })

  for (const branch of ['tasks', 'orders'] as const) test('ячейки не загрузились: выезд только с подтверждением, ' + branch, async () => {
    const d = demoState(branch); await startShift(demoCall(d), { end: '23:59' })
    const r = rig({ write: true, fetch: (x, p) => x === 'authTokenGet' ? { token: 'T' } : x === 'getCell' ? { error: { message: 'сбой' } } : demoCall(d)(x, p) })
    for (const o of d.tasks[0]!.orders) { o.state = branch === 'tasks' ? 'EXTRACTING_FINISHED' : 'READY'; o.cells = [] }
    if (branch === 'tasks') for (const o of d.tasks[0]!.orders) o.state = 'LOADING'
    const state = d.tasks[0]!.orders[0]!.state
    expect(await r.get(A)).toContain('К рейсу'); expect(await r.get('/tasks/501')).toContain('name="bags"')
    expect(await r.act(A + '/depart', { state })).toContain('Подтвердите, что все пакеты у вас')
    expect(await r.act('/tasks/501/depart')).toContain('Подтвердите, что все пакеты у вас')
    expect(d.tasks[0]!.orders.map(o => o.state)).toEqual([state, state])
    await r.act(A + '/depart', { state, bags: '1' }); expect(d.tasks[0]!.orders[0]!.state).toBe(state)
    await r.act('/tasks/501/depart', { bags: '1', docs: '1' }); expect(d.tasks[0]!.orders.map(o => o.state)).toEqual(['DELIVERING', 'DELIVERING'])
  })

  test('снятый с курьера заказ не принимает команды', async () => {
    const d = demoState('orders'); await startShift(demoCall(d), { end: '23:59' })
    let away = false; const writes: string[] = []
    const r = rig({ write: true, fetch: async (x, p) => {
      if (x === 'authTokenGet') return { token: 'T' }
      if (['orderUpdate', 'orderReturnall', 'extractPackage'].includes(x)) writes.push(x)
      const res: any = await demoCall(d)(x, p)
      return away && x === 'orderDeliveryTaskList' ? { ...res, tasks: [] } : res
    } })
    expect(await r.get(A)).toContain('Изъять из ячеек')
    away = true
    const page = await r.get(A); expect(page).toContain('больше нет в вашем рейсе'); expect(page).not.toContain('Изъять из ячеек')
    for (const [path, body] of [['/depart', { state: 'READY', bags: '1' }], ['/pickup', { code: '201' }], ['/return', { all: '1' }], ['/handover', {}]] as const) expect(await (await r.req('POST', A + path, body as any)).text()).toContain('больше нет в вашем рейсе')
    expect(writes).toEqual([])
  })

  test('версия файлов есть в странице и в каждом ответе', async () => {
    const r = await onShift(), res = await r.req('GET', '/tasks'), v = res.headers.get('x-app')!, page = await res.text()
    expect(v).toMatch(/^[0-9a-f]{12}$/); expect(page).toContain(`data-v="${v}"`); expect(page).toContain('/app.css?v=' + v)
    expect((await r.req('POST', '/shift/stop')).headers.get('x-app')).toBe(v)
  })

  test('одновременное двойное нажатие даёт одну запись', async () => {
    const r = await onShift()
    await Promise.all([r.req('POST', A + '/take', { state: 'READY' }), r.req('POST', A + '/take', { state: 'READY' })])
    expect((r.store.db.query("SELECT COUNT(*) n FROM journal WHERE action='take'").get() as any).n).toBe(1)
  })

  test('экраны открываются, запрос с чужого сайта отклонён', async () => {
    const r = await onShift()
    for (const p of ['/tasks', '/tasks?tab=way', '/tasks/501', '/shift', '/shift/past', '/shift/past?shift=9001&start=2026-01-01&end=2026-01-07', '/profile']) expect((await r.req('GET', p)).status).toBe(200)
    expect((await r.req('POST', A + '/take', { state: 'READY' }, 'https://evil.test')).status).toBe(403)
  })
})

describe('контракт Ленты', () => {
  const record = (tasks: boolean, result: any = {}) => { const calls: any[] = []; const call: Call = async (method, params) => { calls.push([method, params]); return result }; return { calls, c: new Courier(call, tasks) } }
  const o = m.order({ id: 'X1', state: 'ORDER_COURIER_TASK_STATE_READY' }, null, 'T1'), n = m.order({ id: 15, statusInfo: { alias: 'ASSEMBLE_COMPLETE' } }, null, '7')

  test('параметры записи в обеих ветках', async () => {
    const t = record(true), b = record(false), item = { sku: '9', sampleId: 4 } as m.Item
    await t.c.setState(o, 'take'); await t.c.setState(o, 'arrive'); await t.c.setCount(o, item, 3); await t.c.returnAll(o)
    await b.c.setState(n, 'depart'); await b.c.setCount(n, item, 3); await b.c.returnAll(n)
    expect(t.calls).toEqual([
      ['updateCourierTaskOrderState', { taskId: 'T1', orderId: 'X1', state: 'ORDER_COURIER_TASK_STATE_LOADING', returnFullOrders: true }],
      ['updateCourierTaskOrderState', { taskId: 'T1', orderId: 'X1', state: 'ORDER_COURIER_TASK_STATE_WAITING_CLIENT', returnFullOrders: false }],
      ['courierTaskOrderUpdate', { taskId: 'T1', orderId: 'X1', item: { sku: '9', count: 3 } }],
      ['courierTaskOrderReturnAll', { taskId: 'T1', orderId: 'X1' }],
    ])
    expect(b.calls).toEqual([
      ['orderUpdate', { order: { id: '15', status: 'DELIVERING' } }],
      ['orderUpdate', { order: { id: '15', items: [{ sku: '9', count: 3, sampleId: 4 }] } }],
      ['orderReturnall', { orderId: '15' }],
    ])
  })
  test('итоги: номер смены уходит списком, отказ не ломает экран', async () => {
    const r = await onShift('orders'), url = '/shift/past?start=2026-01-01&end=2026-01-07&shift=9001'
    expect(await r.get(url)).toContain('Вручено заказов')
    expect(await r.get('/tasks/501/orders/1842/pickup')).toContain('в заказе 3 пакета')
    const bad = rig({ write: false, fetch: (x, p) => x === 'authTokenGet' ? { token: 'T' } : x === 'getWorkshiftStatistics' ? { error: { message: 'сбой' } } : demoCall(demoState('orders'))(x, p) })
    const page = await bad.get(url)
    expect(page).toContain('Показатели не загрузились'); expect(page).toContain('2026-01-01')
  })
  test('частичный выезд в ветке заказов не повторяет успешные', async () => {
    const c = new Courier(async (_m, p: any) => { if (p.order.id === '2') throw new RpcError('rpc', 'нет'); return {} }, false)
    const mk = (id: number) => m.order({ id, statusInfo: { alias: 'ASSEMBLE_COMPLETE' }, paymentInfo: { needToPay: false } }, null, '1')
    expect(await c.departAll({ id: '1', orders: [mk(1), mk(2), mk(3)] } as any)).toEqual(['2'])
  })
  test('неизвестный статус, скрытый номер, длинный id, повтор SKU', () => {
    expect(m.state('ORDER_COURIER_TASK_STATE_NEW_ONE')).toBe('UNKNOWN')
    expect(m.allowed(m.order({ id: 1, state: 'x' }, null, '1'), true)).toEqual([])
    expect(m.order({ id: 1, customerInfo: { phone: '+7 *** 12', cleanPhone: '+79990000012' } }, null, '1').client.phone).toBe('')
    const tel = (customerInfo: any) => m.order({ id: 1, customerInfo }, null, '1').client.phone
    expect([tel({ phone: '+7 (999) 000-00-12' }), tel({ phone: '79990000012#345' }), tel({ phone: '89990000012', phoneExtension: '12' })]).toEqual(['+79990000012', '+79990000012,345', '89990000012,12'])
    expect(mapUrl({ address: 'Невский, 1', lat: 59.9, lon: 30.3 })).toEndWith('rtext=~59.9%2C30.3')
    expect(mapUrl({ address: 'Невский, 1', lat: null, lon: null })).toEndWith('rtext=~' + encodeURIComponent('Невский, 1'))
    expect(() => m.id(12345678901234567890)).toThrow()
    expect(m.order({ id: 1, itemsList: [{ sku: 'a', count: 1 }, { sku: 'a', count: 2 }] }, null, '1').items.some(i => i.editable)).toBe(false)
  })
  test('шаги смены идут по одному и останавливаются на неподдержанном', async () => {
    const d = demoState(), calls: any[] = [], base = demoCall(d)
    const s = await startShift(async (x, p: any) => { calls.push(p.key); return base(x, p) }, { transport: '4', number: 'A1', end: '23:59' })
    expect(calls).toEqual(['transport', 'transport_number', 'workshift_end', 'enable'])
    expect(s.active).toBe(true)
    expect(shift({ workshift: { resourceType: 'courier' }, step: { key: 'selfie', message: 'Нужно селфи' } }).unsupported).toBe('Нужно селфи')
  })
  test('длительность: от открытия, не позже закрытия; машина уже в профиле', () => {
    const w = { resourceType: 'courier', transport: 'car', transportNumber: 'A1', workShiftPeriods: { 2: '2 часа', 6: '6 часов', 8: '8 часов', 12: 'Весь день' }, availableTransport: [{ name: '4', title: 'car', hasTransportNumber: true }], hubInfo: { openTime: '09:00:00', closeTime: '22:00:00', workshiftEndList: { '10:00': '10:00', '20:00': '20:00' } } }
    const at = (t: string) => shift({ workshift: w }, Date.parse(`2026-12-25T${t}:00+03:00`))
    expect(at('02:00').durations.map(d => d.end)).toEqual(['11:00', '15:00', '17:00', '21:00'])
    expect(at('15:30').durations.map(d => d.end)).toEqual(['17:30', '21:30', '22:00'])
    expect(at('15:30').ends.map(e => e.value)).toEqual(['20:00'])
    expect(at('22:10').durations).toEqual([])
    expect(at('15:30').isCar).toBe(true)
  })
  test('выбор магазина: поиск, запись ключа, запрет во время смены', async () => {
    const calls: any[] = [], d = demoState(), r = rig({ write: true, fetch: (x, p) => { if (x === 'authTokenGet') return { token: 'T' }; if (p.key) calls.push([p.key, p.value]); return demoCall(d)(x, p) } })
    expect(await r.get('/shift')).toContain('Выбрать другой')
    expect(await r.get('/shift/store?q=250')).toContain('ТК2501')
    expect(await r.act('/shift/store', { id: 'нет' })).toContain('нет в списке')
    expect(calls).toEqual([])
    expect(await r.act('/shift/store', { id: '6001' })).toContain('Магазин: ТК250')
    expect(calls).toEqual([['tk', '6001']])
    await r.act('/shift', { end: 'h2', number: 'а1' })
    expect(await r.act('/shift/store', { id: '7' })).toContain('Во время смены')
    expect(calls.filter(x => x[0] === 'tk')).toHaveLength(1)
    const all = ['ТК1250', 'ТК2501', 'ТК250', 'ТК5'].map((name, i) => ({ id: String(i), name }))
    for (const q of ['250', 'тк 250', '№250']) expect(findStores(all, q).map(x => x.name)).toEqual(['ТК250', 'ТК2501', 'ТК1250'])
    const w = { workshift: { workShiftPeriods: { 2: '2 часа' }, hubInfo: { openTime: '09:00', closeTime: '22:00' } } }
    expect(shift(w, Date.parse('2026-12-25T12:00:00Z'), 'Asia/Novosibirsk').durations[0]!.end).toBe('21:00')
  })
  test('досрочное окончание смены', async () => {
    const sent: any[] = [], d = demoState(); let stuck = true
    const r = rig({ write: true, fetch: (x, p) => { if (x === 'authTokenGet') return { token: 'T' }; if (p.key === 'enable') { sent.push(p.value); if (p.value === false && stuck) return demoCall(d)(x, {}) } return demoCall(d)(x, p) } })
    expect(await r.get('/shift')).not.toContain('/shift/stop')
    expect(await r.act('/shift/stop')).toContain('Смена уже закончена')
    expect(sent).toEqual([])
    await r.act('/shift', { end: 'h2', number: 'а1' })
    expect(await r.get('/shift')).toContain('/shift/stop')
    expect(await r.act('/shift/stop')).toContain('всё ещё идёт')
    stuck = false
    const page = await r.act('/shift/stop')
    expect(page).toContain('Смена закончена'); expect(page).toContain('Начать смену')
    expect(sent).toEqual(['true', false, false])
  })
  test('транспорт: HTML 403, ошибка RPC, обрыв, чужой метод, режим чтения', async () => {
    const kind = async (res: () => any, method = 'orderGet', write = true) => liveCall({ url: 'x', device: 'd', write, fetch: (async () => res()) as any })(method).then(() => 'ok', e => e.kind)
    expect(await kind(() => new Response('<html>', { status: 403 }))).toBe('blocked')
    expect(await kind(() => Response.json({ error: { code: 1, message: 'x' } }))).toBe('rpc')
    expect(await kind(() => { throw Error() })).toBe('network')
    expect(await kind(() => Response.json({ result: {} }), 'pickerTasks')).toBe('bad')
    expect(await kind(() => Response.json({ result: {} }), 'orderUpdate', false)).toBe('readonly')
  })
})

describe('рабочее подключение', () => {
  test('403 при входе не выдаётся за неверный пароль', async () => {
    const r = rig({ write: false, fetch: () => new Response('<html>secret', { status: 403 }) })
    const page = await r.get('/tasks')
    expect(page).toContain('HTTP 403')
    expect(page).not.toContain('<html>secret')
    expect(r.store.db.query('SELECT * FROM session').all()).toHaveLength(0)
  })
  test('режим чтения показывает заказы и не отправляет записей', async () => {
    const d = demoState(); await startShift(demoCall(d), { end: '23:59' })
    const seen: string[] = []
    const r = rig({ write: false, fetch: (method, p, token) => { seen.push(method); if (method === 'authTokenGet') return { token: 'T' }; expect(token).toBe('T'); return demoCall(d)(method, p) } })
    expect(await r.get('/tasks')).toContain('1842')
    expect(await r.act(A + '/take', { state: 'READY' })).toContain('режиме чтения')
    await r.get('/shift')
    expect(seen.some(x => /^update|Update|Start/.test(x))).toBe(false)
    expect(JSON.stringify(r.session())).not.toContain('p-secret')
  })
  test('обрыв после записи: одна попытка, затем чтение', async () => {
    const d = demoState(); await startShift(demoCall(d), { end: '23:59' })
    let writes = 0
    const r = rig({ write: true, fetch: async (method, p) => {
      if (method === 'authTokenGet') return { token: 'T' }
      const res = await demoCall(d)(method, p)
      if (method === 'updateCourierTaskOrderState') { writes++; throw Error('обрыв') }
      return res
    } })
    const page = await r.act(A + '/take', { state: 'READY' })
    expect(page).toContain('Связь прервалась'); expect(page).toContain('Погрузка')
    expect(writes).toBe(1)
  })
  test('потеря сессии останавливает работу, обрыв показывает прошлый список', async () => {
    const d = demoState(); await startShift(demoCall(d), { end: '23:59' })
    let mode = 'ok'
    const r = rig({ write: true, fetch: (method, p) => { if (method === 'authTokenGet') return { token: 'T' }; if (mode === 'down') throw Error(); if (mode === 'auth') return new Response('', { status: 401 }); return demoCall(d)(method, p) } })
    await r.get('/tasks')
    mode = 'down'; expect(await r.get('/tasks')).toContain('Нет связи с Лентой')
    mode = 'auth'; expect(await r.get('/tasks')).toContain('Лента не приняла вход')
  })
})

describe('вход из env', () => {
  test('вход один, истёкшая сессия обновляется сама, повторные входы ограничены', async () => {
    const d = demoState(), realNow = Date.now; let logins = 0, valid = '', creds: any
    const r = rig({ write: true, fetch: (x, p, token) => { if (x === 'authTokenGet') { creds = p; valid = 'T' + ++logins; return { token: valid } } return token === valid ? demoCall(d)(x, p) : new Response('', { status: 401 }) } })
    await Promise.all([r.get('/tasks'), r.get('/shift')])
    expect(logins).toBe(1); expect(creds).toEqual({ username: 'u', password: 'p-secret' })
    const device = r.session().device; r.store.subscribe('me', SUB)
    valid = 'другой'
    expect(await r.get('/shift')).toContain('Лента не приняла вход'); expect(await r.get('/shift')).toContain('Повторите через минуту')
    expect(logins).toBe(1)
    try {
      Date.now = () => realNow() + 61e3
      expect(await r.get('/shift')).toContain('Выход на смену'); expect(logins).toBe(2)
      expect(r.session().device).toBe(device); expect(r.store.subs('me')).toHaveLength(1)
      valid = 'снова'; Date.now = () => realNow() + 130e3
      const again = await r.req('GET', '/shift?x=1'); expect([again.status, again.headers.get('location')]).toEqual([303, '/shift?x=1'])
      expect(await r.get('/shift')).toContain('Выход на смену'); expect(logins).toBe(3)
      valid = 'фон'; Date.now = () => realNow() + 200e3
      await r.watch('me'); expect(logins).toBe(4); expect(r.sent).toEqual([])
    } finally { Date.now = realNow }
  })
  test('прежняя сессия и подписка сохраняются', () => {
    const file = `/tmp/pickgo-${crypto.randomUUID()}.sqlite`, a = new Store(file)
    a.save({ id: 'старая', token: 'T', device: 'D', dead: false, seen: 5, last: '', snapshot: null }); a.subscribe('старая', SUB); a.db.close()
    const b = new Store(file)
    expect(b.byId('me')).toMatchObject({ id: 'me', token: 'T', device: 'D' }); expect(b.subs('me')).toHaveLength(1); expect(b.byId('старая')).toBeNull()
    b.db.close(); require('fs').rmSync(file)
  })
})

describe('уведомления', () => {
  test('событие магазина приходит один раз, своё действие не уведомляет', async () => {
    const r = await onShift(), id = r.session().id
    r.demo(d => { d.tasks[0]!.orders[1]!.readyAt = Date.now() + 1e6 })
    r.store.subscribe(id, SUB); await r.get('/tasks')
    await r.act(A + '/take', { state: 'READY' })
    await r.watch(id); expect(r.sent).toEqual([])
    r.demo(d => { d.tasks[0]!.orders[1]!.readyAt = 1; d.tasks[3]!.showAt = 0 })
    await r.watch(id); await r.watch(id)
    expect(r.sent.map(n => n.title)).toEqual(['Заказ собран', 'Новый заказ'])
    expect(r.sent[0].url).toBe(B)
    expect(JSON.stringify(r.sent)).not.toMatch(/Садовая|Игорь|\+7/)
  })
  test('отмена, приостановка, снятие и приём возврата', () => {
    const s = (state: m.State, held = false) => ({ 'a/1': { state, held, number: '1', url: '/' } })
    const t = (a: any, b: any) => diff(a, b).map(n => n.title)
    expect(t(null, s('READY'))).toEqual([])
    expect(t(s('DELIVERING'), s('CANCELED'))).toEqual(['Заказ отменён'])
    expect(t(s('DELIVERING'), s('DELIVERING', true))).toEqual(['Доставка приостановлена'])
    expect(t(s('DELIVERING'), {})).toEqual(['Заказ снят с вас'])
    expect(t(s('RETURNED'), {})).toEqual(['Заказ с возвратом пропал из списка'])
    expect(t(s('RETURNED'), s('FINISHED'))).toEqual(['Возврат принят'])
    expect(t(s('DELIVERED'), {})).toEqual([])
    expect(snapshot({ ready: [], way: [], hub: null })).toEqual({})
  })
  test('отозванная подписка удаляется, чужой адрес не принимается', async () => {
    const store = new Store(':memory:'), push = new Push(store, ORIGIN, async () => { throw Object.assign(Error(), { statusCode: 410 }) })
    store.subscribe('s', SUB)
    expect(await push.notify('s', [{ title: '', body: '', url: '', tag: '' }])).toBe(0)
    expect(store.subs('s')).toEqual([])
    expect(validSub(SUB)).toBe(true)
    for (const endpoint of ['http://web.push.apple.com/x', 'https://localhost/x', 'https://web.push.apple.com.evil.test/x']) expect(validSub({ ...SUB, endpoint })).toBe(false)
  })
  test('web-push шифрует и подписывает запрос под Bun', async () => {
    const webpush = (await import('web-push')).default, { createECDH, randomBytes } = await import('node:crypto')
    const e = createECDH('prime256v1'); e.generateKeys()
    const auth = randomBytes(16), v = webpush.generateVAPIDKeys()
    const d = webpush.generateRequestDetails({ endpoint: SUB.endpoint, keys: { p256dh: e.getPublicKey('base64url'), auth: auth.toString('base64url') } }, 'привет', { vapidDetails: { subject: ORIGIN, publicKey: v.publicKey, privateKey: v.privateKey } })
    const ece = (await import('http_ece' as any)).default
    expect(ece.decrypt(d.body, { version: 'aes128gcm', privateKey: e, authSecret: auth.toString('base64url') }).toString()).toBe('привет')
    expect(d.headers.Authorization).toStartWith('vapid t=')
  })
})

test('orderGet uses distinct hubOrderId strings even when all list ids are zero', async () => {
  const d = demoState('orders'), call = demoCall(d)
  await startShift(call, { end: '23:59' })
  const cr = new Courier(call, false)
  const task = (await cr.lists()).ready[0]!
  expect(task.orders.length).toBeGreaterThan(1)
  expect(task.orders.map(o => o.id)).toEqual(d.tasks[0]!.orders.map(o => String(o.id)))
  for (const o of task.orders) expect((await cr.order(task.id, o.id)).id).toBe(o.id)
  for (const orderId of ['0', 0, d.tasks[0]!.orders[0]!.id]) await expect(call('orderGet', { orderId })).rejects.toThrow()
})

test('tracking rounds heading and speed while keeping fractional coordinates', async () => {
  const call = demoCall(demoState()), point = { lat: 55.123, lon: 37.456 }
  for (const [direction, speed] of [[332.9296875, 1], [1, 1.8]])
    await expect(call('courierTrackingUpdate', { point, direction, speed })).rejects.toThrow()
  const cr = new Courier(async (method, p) => {
    expect(p).toEqual({ point, direction: 333, speed: 2 })
    return call(method, p)
  }, false)
  await cr.position({ ...point, direction: 332.9296875, speed: 1.8 })
})

test('короткий номер в интерфейсе и push, полный в ссылке и для поддержки', async () => {
  expect(m.shortNumber('123')).toBe('123')
  expect(m.shortNumber('1-2345-670012')).toBe('0012')
  const r = await onShift('orders'), number = '123456780012', url = '/tasks/501/orders/' + number
  r.demo(d => {
    d.tasks[0]!.orders[0]!.id = Number(number)
    d.tasks[0]!.title = 'Заказ № ' + number
  })
  const visible = (s: string) => s.replace(/<[^>]*>/g, '')
  for (const path of ['/tasks', '/tasks/501', url + '/pickup']) {
    const page = await r.get(path)
    expect(visible(page)).toContain('№ 0012')
    expect(visible(page)).not.toContain(number)
    expect(page).toContain(url)
  }
  const card = await r.get(url)
  expect(card).toContain('<h1>№ 0012</h1>')
  expect(card).toContain('<small>Для поддержки — № ' + number + '</small>')
  expect(visible(card).split(number)).toHaveLength(2)
  expect(card).not.toContain('Молоко')
  expect(card).toContain('Оплачен онлайн')
  expect(card).toContain('заморозка')
  r.demo(d => { d.tasks[0]!.orders[0]!.state = 'WAITING_CLIENT' })
  expect(await r.get(url + '/return')).toContain('Молоко')
  const handover = visible(await r.get(url + '/handover'))
  expect(handover).toContain('№ 0012')
  expect(handover.split(number)).toHaveLength(2)
  expect(handover).not.toContain('Молоко')
  const snap = { [number]: { number, url, state: 'READY' as const, held: false } }
  expect(diff({}, snap)[0]!.url).toBe(url)
  for (const n of [...diff({}, snap), ...diff(snap, {})]) {
    expect(n.body).toContain('№ 0012')
    expect(n.body).not.toContain(number)
  }
})

describe('общая выдача', () => {
  const row = { key: 'CELL_TYPE_NORMAL/2/14', count: '2', total: '2' }
  const path = A + '/pickup/row'
  async function setup() {
    const d = demoState('orders')
    await startShift(demoCall(d), { end: '23:59' })
    const [a, b] = d.tasks[0]!.orders
    a!.cells.forEach(c => { c.codes = null })
    b!.state = 'READY'
    b!.cells[0]!.type = 'CELL_TYPE_NORMAL'
    b!.cells.push({ ...b!.cells[0]!, type: 'CELL_TYPE_CHILLED', rack: 5 })
    const calls: string[] = []
    const hook = { write: async (p: any) => demoCall(d)('extractCellPackages', p), offline: false }
    const r = rig({ write: true, fetch: async (x, p) => {
      calls.push(x)
      if (x === 'authTokenGet') return { token: 'T' }
      if (x === 'extractCellPackages') return hook.write(p)
      if (hook.offline) throw Error('offline')
      return demoCall(d)(x, p)
    } })
    const page = await r.get('/tasks/501/pickup')
    calls.length = 0
    const post = async (body = row) => (await r.req('POST', path, body)).json() as Promise<any>
    return { d, r, page, post, hook, calls }
  }

  test('сначала зона, затем ячейка, учёт остатков после обновления', async () => {
    const { r, page, post } = await setup()
    const parts = ['Сухое', '1-2', 'Заказ № 1843', '2-14', 'Заказ № 1842', 'Холод', '5-2', 'Заморозка', '7-3']
    let pos = -1
    for (const part of parts) {
      pos = page.indexOf(part, pos + 1)
      expect(pos).toBeGreaterThan(-1)
    }
    await post()
    const updated = await r.get(B + '/pickup')
    expect(updated).toContain('изъято 2 из 3')
    expect(updated).toContain('изъято 0 из 4')
    expect(updated).toContain('Забрано')
  })

  test('два нажатия во время медленной записи, соседняя строка проходит сразу', async () => {
    const { hook, calls, post } = await setup()
    const started = Promise.withResolvers<void>(), finish = Promise.withResolvers<void>(), write = hook.write
    hook.write = async p => {
      if (p.cell.rack_number === 2) { started.resolve(); await finish.promise }
      return write(p)
    }
    const first = post()
    await started.promise
    expect(calls.sort()).toEqual(['extractCellPackages', 'getCell', 'orderDeliveryTaskList'])
    const second = post()
    expect(await post({ key: 'CELL_TYPE_FROZEN/7/3', count: '1', total: '1' })).toEqual({ left: 0 })
    finish.resolve()
    expect(await Promise.all([first, second, post()])).toEqual([{ left: 0 }, { left: 0 }, { left: 0 }])
    expect(calls.filter(x => x === 'extractCellPackages')).toHaveLength(2)
  })

  test('явный отказ оставляет остаток и разрешает повтор', async () => {
    const { post, hook } = await setup(), write = hook.write
    hook.write = async () => ({ error: { message: 'Отказ' } })
    expect(await post()).toMatchObject({ left: 2, message: 'Не забрано. Отказ' })
    hook.write = write
    expect(await post()).toEqual({ left: 0 })
  })

  test('потерянный ответ подтверждается чтением, без второй записи', async () => {
    const { post, hook, calls } = await setup(), write = hook.write
    hook.write = async p => { await write(p); throw Error('offline') }
    expect(await post()).toEqual({ left: 0 })
    expect(calls.slice(-2)).toEqual(['extractCellPackages', 'getCell'])
    expect(calls.filter(x => x === 'extractCellPackages')).toHaveLength(1)
  })

  test('проверка без отправки и защита ячеек с обязательным QR', async () => {
    const { r, d, calls, post } = await setup()
    expect(await (await r.req('POST', path, { ...row, check: '1' })).json()).toMatchObject({ left: 2 })
    d.tasks[0]!.orders[0]!.cells[0]!.codes = ['201', '202']
    expect(await post()).toHaveProperty('message')
    expect(calls).not.toContain('extractCellPackages')
  })

  test('обрыв после записи, сверка без повтора даже при недоступности чтения', async () => {
    const { post, calls, hook, r } = await setup(), write = hook.write
    hook.write = async p => { await write(p); hook.offline = true; throw Error('offline') }
    expect(await post()).toEqual({ unknown: true })
    expect(calls.at(-1)).toBe('getCell')
    hook.offline = false
    expect(await (await r.req('POST', path, { ...row, check: '1' })).json()).toEqual({ left: 0 })
    expect(await post()).toEqual({ left: 0 })
    expect(calls.filter(x => x === 'extractCellPackages')).toHaveLength(1)
  })

  test('единый список включает одиночный заказ в пути и заказы на выдаче', async () => {
    const { d, r } = await setup()
    d.tasks[3]!.showAt = 0
    d.tasks[3]!.orders[0]!.state = 'DELIVERING'
    const page = await r.get('/tasks')
    expect(page).not.toContain('tab=way')
    expect(page).toContain(A)
    expect(page).toContain(B)
    expect(page).toContain('/tasks/504/orders/1844')
    expect(page.indexOf('/tasks/504/orders/1844')).toBeLessThan(page.indexOf(A))
    const { ready } = await new Courier(demoCall(d), false).lists()
    const t = ready[0]!
    const merged = m.deliveries({ ready: [t], way: [{ ...t, orders: t.orders.slice(1) }], hub: null })
    expect(merged).toHaveLength(1)
    expect(merged[0]!.orders).toHaveLength(2)
  })
})

describe('обновление и раздел смены', () => {
  test('три подписанные иконки и доступная команда обновления на каждом экране', async () => {
    const r = await onShift('orders')
    for (const [path, label] of [['/tasks', 'Заказы'], [A + '/pickup', 'Заказы'], ['/shift', 'Смена'], ['/shift/past', 'Смена'], ['/profile', 'Профиль']] as const) {
      const page = await r.get(path), nav = page.match(/<nav[^>]*>(.*?)<\/nav>/s)![1]!
      expect(nav.match(/<svg /g)).toHaveLength(3)
      expect(nav.match(/aria-current="page"/g)).toHaveLength(1)
      expect(nav).toContain(`aria-label="${label}" aria-current="page"`)
      expect(page).toContain('class="sr-refresh"')
      expect(page).toContain('id="pull" role="status"')
      expect(page).not.toContain('>Обновить<')
    }
  })

  test('переход со старого адреса сохраняет период, данные запрашиваются по вкладке', async () => {
    const d = demoState('orders'), calls: string[] = []
    const r = rig({ write: true, fetch: (method, p) => {
      calls.push(method)
      return method === 'authTokenGet' ? { token: 'T' } : demoCall(d)(method, p)
    } })
    const current = await r.get('/shift')
    expect(current).toContain('aria-current="page">Текущее')
    expect(calls).not.toContain('getWorkshiftList')
    expect(calls).not.toContain('getWorkshiftStatistics')
    expect(await r.get('/shift/store')).toContain('class="back" href="/shift"')
    calls.length = 0
    const query = '?start=2026-01-01&end=2026-01-07&shift=9001'
    const old = await r.req('GET', '/statistics' + query)
    expect(old.status).toBe(303)
    expect(old.headers.get('location')).toBe('/shift/past' + query)
    expect(calls).toEqual([])
    const past = await r.get('/shift/past')
    expect(past).toContain('aria-current="page">Прошлое')
    expect(calls).toContain('getWorkshiftList')
    expect(calls).not.toContain('getWorkshiftStatistics')
    const selected = await r.get('/shift/past' + query)
    expect(selected).toContain('class="back" href="/shift/past?start=2026-01-01&amp;end=2026-01-07"')
    expect(calls).toContain('getWorkshiftStatistics')
    expect(calls).not.toContain('staffWorkshiftStart_v2')
  })

  test('журнал показывает только успешные вручения за период и короткие номера', async () => {
    const r = await onShift('orders')
    r.store.log('me', 'order 12345670045', 'deliver', 'ok')
    r.store.db.run("UPDATE journal SET at=at-86400000 WHERE action='deliver'")
    r.store.log('me', 'order 12345670046', 'deliver', 'network')
    r.store.log('me', 'order 12345670047', 'arrive', 'ok')
    const page = await r.get('/shift/past')
    expect(page).toContain('№ 0045')
    expect(page).not.toContain('12345670045')
    expect(page).not.toContain('№ 0046')
    expect(page).not.toContain('№ 0047')
    expect(await r.get('/shift/past?start=2020-01-01&end=2020-02-01')).not.toContain('№ 0045')
  })
})

describe('маршрут и комментарии', () => {
  test('полный адрес выделяется отдельно от кнопки маршрута, без копирования', async () => {
    const r = await onShift('orders')
    const address = 'Учебный проспект, 12, кв. 21, подъезд 3, этаж 5, домофон 21'
    r.demo(d => { d.tasks[0]!.orders[0]!.address = address })
    const page = await r.fresh(A)
    expect(page).toContain('<p>' + address + '</p>')
    expect(page).toContain('aria-label="Маршрут" hx-boost="false"')
    expect(page).toContain('rtext=~59.913%2C30.297')
    expect(page).toContain('target="_blank" rel="noopener noreferrer"')
    expect(page).not.toContain('Скопировать адрес')
    expect(page).not.toContain('data-copy')
    expect(mapUrl({ address, lat: null, lon: 30 })).toEndWith('~' + encodeURIComponent('Учебный проспект, 12'))
    expect(await r.get('/rework/return/72')).not.toContain('data-copy')
  })

  test('список и рейс без адреса, две отдельные ссылки, без текста заметки', async () => {
    const r = await onShift('orders')
    r.demo(d => { d.tasks[0]!.title = 'Адрес из названия' })
    for (const path of ['/tasks', '/tasks/501']) {
      const page = await r.get(path)
      expect(page).not.toContain('Адрес из названия')
      expect(page).not.toContain('Измайловский')
      expect(page).not.toContain('Адрес в карточке')
      expect(page).toContain('aria-label="Маршрут для заказа № 1842"')
      expect(page).toContain('rtext=~59.913%2C30.297')
      expect(page).toMatch(/<a class="row" href="[^"]+">[^]*?<\/a><a class="route"/)
    }
  })
})

describe('предзагрузка', () => {
  async function setup() {
    const d = demoState('orders')
    await startShift(demoCall(d), { end: '23:59' })
    const calls: string[] = []
    const hook = { read: async (p: any) => demoCall(d)('orderGet', p) }
    const r = rig({ write: true, fetch: async (x, p) => {
      if (x === 'authTokenGet') return { token: 'T' }
      calls.push(x)
      if (x === 'orderGet') return hook.read(p)
      const result = await demoCall(d)(x, p)
      if (x === 'orderDeliveryTaskList') for (const t of result.tasks) for (const o of t.orders) {
        delete o.comment; delete o.comments
        o.deliveryAddress = ''; o.latitude = 0; o.longitude = 0
      }
      return result
    } })
    const previews = async () => (await r.req('GET', '/order-previews')).json() as Promise<any[]>
    return { d, calls, hook, r, previews }
  }

  test('список не ждёт, одновременные чтения объединяются, точка и маршрут появляются без открытия', async () => {
    const { r, calls, hook, previews } = await setup()
    const gate = Promise.withResolvers<void>(), read = hook.read
    hook.read = async p => { await gate.promise; return read(p) }
    const page = await r.get('/tasks')
    expect(page).toContain('data-pending="1"')
    expect(page).toContain(A + '/route')
    await r.get('/tasks')
    expect(calls.filter(x => x === 'orderGet')).toHaveLength(2)
    expect((await previews()).every(x => x.pending)).toBe(true)
    gate.resolve()
    await Bun.sleep(5)
    expect((await previews()).find(x => x.url === A)).toMatchObject({ comment: true, route: 'https://yandex.ru/maps/?rtt=auto&rtext=~59.913%2C30.297' })
    expect((await r.req('GET', A + '/route')).status).toBe(302)
    const preview = await r.get(A)
    expect(preview).toContain('data-card-refresh')
    expect(preview).not.toContain('action="' + A + '/depart')
    expect(calls.filter(x => x === 'orderGet')).toHaveLength(2)
    expect(await r.fresh(A)).toContain('Изъять из ячеек')
    expect(calls.filter(x => x === 'orderGet')).toHaveLength(3)
    expect((await r.req('GET', '/order-previews')).headers.get('cache-control')).toBe('no-store')
    expect(JSON.stringify(r.session())).not.toContain('Код домофона')
  })

  test('ошибка изолирована, автоматический повтор после паузы, изменения и исчезновение', async () => {
    const { r, d, calls, hook, previews } = await setup(), read = hook.read
    const now = Date.now
    try {
      hook.read = async p => p.orderId === '1842' ? { error: { message: 'сбой' } } : read(p)
      await r.get('/tasks'); await Bun.sleep(5)
      expect((await previews()).find(x => x.url === B).route).toContain('yandex')
      await r.get('/tasks')
      expect(calls.filter(x => x === 'orderGet')).toHaveLength(2)
      hook.read = read
      Date.now = () => now() + 16_000
      await r.get('/tasks'); await Bun.sleep(5)
      expect(calls.filter(x => x === 'orderGet')).toHaveLength(3)
      d.tasks[0]!.orders[0]!.state = 'DELIVERING'
      d.tasks[0]!.orders.pop()
      await r.get('/tasks'); await Bun.sleep(5)
      expect(await previews()).toHaveLength(1)
      expect(calls.filter(x => x === 'orderGet')).toHaveLength(4)
      Date.now = () => now() + 79_000
      await r.get('/tasks')
      expect(calls.filter(x => x === 'orderGet')).toHaveLength(5)
    } finally { Date.now = now }
  })

  test('перед действием оплата, статус и ячейки проверяются заново, после записи кеш сброшен', async () => {
    const { r, d, calls, previews } = await setup()
    await r.get('/tasks'); await Bun.sleep(5)
    const o = d.tasks[0]!.orders[0]!
    o.paid = false
    expect(await r.act(A + '/depart', { state: 'READY' })).toContain('Доставка приостановлена')
    o.paid = true
    expect(await r.act(A + '/depart', { state: 'READY' })).toContain('В ячейках остались пакеты')
    o.cells = []
    o.state = 'CANCELED'
    await r.req('POST', A + '/depart', { state: 'READY' })
    expect(calls).not.toContain('orderUpdate')
    o.state = 'READY'
    d.tasks[0]!.orders[1]!.state = 'CANCELED'
    await r.req('POST', A + '/depart', { state: 'READY' })
    expect(calls.filter(x => x === 'orderUpdate')).toHaveLength(1)
    expect((await previews()).some(x => x.url === A)).toBe(false)
  })

  test('не более трёх фоновых чтений, сброшенная карточка не возвращается из старого запроса', async () => {
    const cache = new CardCache(), gate = Promise.withResolvers<void>()
    let running = 0, peak = 0
    const cr = new Courier(async (_method, p: any) => {
      peak = Math.max(peak, ++running)
      await gate.promise
      running--
      return { order: { id: p.orderId } }
    }, false)
    const task = m.task({ taskId: 'T', orders: Array.from({ length: 7 }, (_, i) => ({ id: i + 1, state: 'READY' })) })
    cache.sync(cr, [task])
    const jobs = cache.previews().map(x => x.pending)
    expect(cache.read(cr, 'T', '1')).toBe(jobs[0]!)
    cache.invalidate('order 1')
    gate.resolve()
    await Promise.allSettled(jobs)
    expect(peak).toBe(3)
    expect(cache.get('T', '1')).toBeUndefined()
    expect(cache.previews().filter(x => x.order)).toHaveLength(6)
  })
})

test('одновременные открытия и сверки одной карточки делят запрос, POST не использует результат', async () => {
  const d = demoState('orders')
  await startShift(demoCall(d), { end: '23:59' })
  let reads = 0
  const r = rig({ write: true, fetch: async (method, p) => {
    if (method === 'authTokenGet') return { token: 'T' }
    if (method === 'orderGet') { reads++; await Bun.sleep(5) }
    return demoCall(d)(method, p)
  } })
  const pages = await Promise.all([r.fresh(A), r.fresh(A)])
  expect(pages[0]).toBe(pages[1])
  expect(reads).toBe(1)
  await r.req('POST', A + '/depart', { state: 'READY' })
  expect(reads).toBe(2)
})

describe('подтверждение рейса', () => {
  for (const branch of ['tasks', 'orders'] as const) {
    test(branch + ' не переходить к соседнему заказу, когда после вручения не удалось перечитать заказ', async () => {
      const d = demoState(branch); await startShift(demoCall(d), { end: '23:59' })
      d.tasks[0]!.orders[0]!.state = 'WAITING_CLIENT'
      d.tasks[0]!.orders[1]!.state = 'DELIVERING'
      let written = false
      const r = rig({ write: true, fetch: async (method, p) => {
        if (method === 'authTokenGet') return { token: 'T' }
        if (written && ['orderGet', 'getCourierTaskOrder'].includes(method)) throw Error('обрыв')
        if (['orderUpdate', 'updateCourierTaskOrderState'].includes(method)) written = true
        return demoCall(d)(method, p)
      } })
      const res = await r.req('POST', A + '/handover', { state: 'WAITING_CLIENT' })
      expect(written).toBe(true)
      expect(res.headers.get('location')).toBe(A)
    })
    test(branch + ' RETURNING не блокирует общий выезд погруженных заказов', async () => {
      const r = await onShift(branch)
      r.demo(d => {
        const [a, b] = d.tasks[0]!.orders
        a!.state = 'RETURNING'
        b!.state = branch === 'tasks' ? 'EXTRACTING_FINISHED' : 'READY'
        b!.cells = []
      })
      expect(await r.get('/tasks/501')).toContain('/tasks/501/depart')
      const result = await r.act('/tasks/501/depart')
      expect(result).toContain('Вы начали доставку')
    })
  }
})

for (const branch of ['tasks', 'orders'] as const) describe('экран рейса ' + branch, () => {
  test('старт на первом незавершённом, точный ID, назад в список, отмена и исчезновение', async () => {
    const r = await onShift(branch)
    r.demo(d => {
      const [a, b] = d.tasks[0]!.orders
      a!.state = 'DELIVERED'; b!.state = 'WAITING_CLIENT'
    })
    expect((await r.req('GET', '/')).headers.get('location')).toBe(B)
    expect(await r.get('/tasks')).toContain('Мои заказы')
    const page = await r.fresh(B)
    expect(page).toContain('data-trip="1"')
    expect(page).not.toContain('<nav')
    expect(page).toContain('Вручить · № 1843')
    expect(page).toContain('class="phone" aria-label="Позвонить клиенту · № 1843"')
    expect(page).not.toContain('>Позвонить</a>')
    expect(page).toContain('name="door"')
    expect(page).toContain('>Отказ</a>')
    expect(page.indexOf('class="dock"')).toBeGreaterThan(page.lastIndexOf('class="slide"'))
    expect(await r.fresh(A + '99')).toContain('больше нет в вашем рейсе')
    r.demo(d => { d.tasks[0]!.orders[0]!.state = 'DELIVERING'; d.tasks[0]!.orders[1]!.state = 'CANCELED' })
    const cancel = await r.fresh(B)
    expect(cancel).not.toContain('Вручить · № 1843')
    expect(cancel).toContain('Заказ отменён')
    expect(await r.fresh(A)).toContain(branch === 'tasks' ? 'Я на месте' : 'Иду от машины')
  })
  test('вручение последнего ведёт к первому, двойная отправка меняет статус один раз', async () => {
    const r = await onShift(branch)
    r.demo(d => {
      const [a, b] = d.tasks[0]!.orders
      a!.state = 'DELIVERING'; b!.state = 'WAITING_CLIENT'
    })
    const deliver = () => r.req('POST', B + '/handover', { state: 'WAITING_CLIENT', door: '1' })
    const [first, second] = await Promise.all([deliver(), deliver()])
    expect(first.headers.get('location')).toBe(A)
    expect(second.headers.get('location')).not.toBe(A)
    expect(r.store.db.query("SELECT COUNT(*) n FROM journal WHERE action='deliver'").get()).toEqual({ n: 1 })
    r.demo(d => { d.tasks[0]!.orders.splice(1) })
    expect(await r.fresh(A)).not.toContain('class="pager"')
  })
  test('сверка состава перед выездом и возврат из карточки к ячейке', async () => {
    const r = await onShift(branch)
    r.demo(d => { for (const o of d.tasks[0]!.orders) o.state = branch === 'tasks' ? 'LOADING' : 'READY' })
    const page = await r.get('/tasks/501')
    expect(page).toContain('?row=cell-1842-0')
    expect(page).toContain('data-slider="depart"')
    expect(await r.fresh(A + '?row=cell-1842-0')).toContain('/tasks/501#cell-1842-0')
    expect(await r.act('/tasks/501/depart', { manifest: '[]' })).toContain('Состав рейса изменился')
  })
})

for (const branch of ['tasks','orders'] as const) test('текущее и настройка аренды без записи в Ленту · ' + branch, async () => {
  const r = await onShift(branch)
  r.demo(d => { d.tasks[0]!.orders[0]!.state = 'DELIVERED' })
  const page = await r.get('/shift')
  expect(page).toContain('<strong>1</strong>Вручено')
  expect(page).not.toContain('1842')
  expect(page).not.toContain('НДС')
  expect(page).toContain('≈ -601 ₽')
  const from = page.match(/name="from" value="(\d+)"/)![1]!
  expect(await r.act('/shift/rental', { from, key: 'none' })).toContain('≈ 240 ₽')
  expect(await r.get('/shift/estimate')).toContain('240 ₽')
  expect(await r.act('/shift/rental', { from, key:'6/50', mileage:'-1' })).toContain('Проверьте смену')
  expect(await r.act('/shift/rental', { from, key:'8/50', mileage:'51,5' })).toContain('-16,05 ₽')
  expect(await r.get('/shift/past')).not.toContain('shift=9003')
})

for (const branch of ['tasks','orders'] as const) {
  for (const state of ['ACCEPTED','PICKING','READY','LOADING','EXTRACTING_STARTED','EXTRACTING_FINISHED','DELIVERING','WAITING_CLIENT','RETURNING','RETURNED'] as const) {
    test(branch + ' основной звонок · ' + state, async () => {
      const r = await onShift(branch)
      r.demo(d => { d.tasks[0]!.orders[0]!.state = state })
      const html = await r.fresh(A)
      const main = html.match(/data-primary-call[^>]*>(.*?)<\/div>/s)![1]!
      const extra = html.match(/<details class="card">(.*?)<\/details>/s)![1]!
      const client = state === 'DELIVERING' || state === 'WAITING_CLIENT'
      expect(main).toContain(client ? 'Позвонить клиенту · № 1842' : 'Позвонить сборщику · № 1842')
      expect(main).toContain(client ? 'tel:+70000000001' : 'tel:+70000000002')
      expect(main).not.toContain(client ? 'tel:+70000000002' : 'tel:+70000000001')
      expect(extra).toContain(client ? 'Сборщик' : 'Клиент')
      expect(extra).toContain(client ? 'tel:+70000000002' : 'tel:+70000000001')
    })
  }
  test(branch + ' телефоны сборщиков при погрузке, без подстановки клиента', async () => {
    const d = demoState(branch)
    await startShift(demoCall(d), { end: '23:59' })
    const r = rig({ write: true, fetch: async (method, p) => {
      if (method === 'authTokenGet') return { token:'T' }
      const result = await demoCall(d)(method,p)
      for (const t of result.tasks || []) for (const o of t.orders) delete o.pickerStaffInfo
      for (const o of result.task?.orders || (result.order ? [result.order] : [])) {
        if (o.hubOrderId === '1842') delete o.pickerStaffInfo
      }
      return result
    } })
    const page = await r.get('/tasks/501')
    expect(page).toContain('Нет номера сборщика')
    expect(page).toContain('Позвонить сборщику · № 1843')
    expect(page).not.toContain('tel:+70000000001')
    expect((await r.fresh(A)).split('<details')[0]).toContain('Нет номера сборщика')
  })
}

test('прогноз не пишет в журнал, не меняет пакет и не обращается к Ленте', async () => {
  const d = demoState('orders')
  await startShift(demoCall(d), { end: '23:59' })
  d.started = Date.now() - 460 * 60000
  let calls = 0
  const r = rig({ write: true, fetch: (method, p) => {
    calls++
    return method === 'authTokenGet' ? { token: 'T' } : demoCall(d)(method, p)
  } })
  const page = await r.get('/shift')
  const from = page.match(/name="from" value="(\d+)"/)![1]!
  expect(page).toContain('Остаться ещё?')
  const before = calls
  const path = '/shift/forecast?from=' + from + '&orders=1&minutes=90&km=50'
  const f = JSON.parse(await r.get(path))
  expect(f.gain).toContain('-98,8')
  expect(f.paid).toContain('Пробег не учтён')
  expect(f.compare).toContain('12/100')
  expect(JSON.parse(await r.get(path.replace('orders=1', 'orders=-1'))).error).toBeDefined()
  expect(calls).toBe(before)
  expect(r.store.rental(Number(from))).toEqual({ key: '8/50', mileage: null })
  expect(r.store.db.query('SELECT COUNT(*) n FROM journal').get()).toEqual({ n: 0 })
})
