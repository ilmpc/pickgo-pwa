/** Транспорт JSON-RPC. Учебный сервер из demo.ts реализует тот же Call. */
export type Call = (method: string, params?: object) => Promise<any>
export type RpcKind = 'auth' | 'blocked' | 'network' | 'rpc' | 'bad' | 'readonly'

export class RpcError extends Error {
  constructor(public kind: RpcKind, message: string, public trace = '') { super(message) }
}

const READ = new Set([
  'authTokenGet', 'appSettingsGet', 'courierTasksList', 'getCourierTask', 'getCourierTaskOrder',
  'orderDeliveryTaskList', 'orderGet', 'getCell', 'getPackages', 'returningGet', 'redeliveryGet',
  'getWorkshiftList', 'getWorkshiftStatistics',
])
// staffWorkshiftStart_v2 без key/value читает профиль, но это не проверено на сервере, поэтому он среди записей.
const WRITE = new Set([
  'staffWorkshiftStart_v2', 'updateCourierTaskOrderState', 'updateCourierTaskAllOrdersStates',
  'courierTaskOrderUpdate', 'courierTaskOrderReturnAll', 'orderUpdate', 'orderReturnall',
  'extractPackage', 'extractCellPackages', 'foundCellPackages',
  'updateRedeliveryStatus', 'updateReturningStatus', 'courierTrackingUpdate',
])

export type LentaMeta = {
  userAgent?: string, partnerId?: string, partnerKey?: string,
  client?: string, appVersion?: string, qratorKey?: string,
}

export function liveCall(o: {
  url: string, device: string, token?: string, write: boolean, fetch?: typeof fetch, meta?: LentaMeta
}): Call {
  return async (method, params = {}) => {
    if (!READ.has(method) && !WRITE.has(method)) throw new RpcError('bad', 'Метод не разрешён: ' + method)
    if (WRITE.has(method) && !o.write) throw new RpcError('readonly', 'Приложение работает в режиме чтения')
    let res: Response, body: any
    const ts = Date.now().toString()
    try {
      res = await (o.fetch || fetch)(o.url, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(12000),
        headers: {
          'Content-Type': 'application/json',
          ...(o.meta?.userAgent ? { 'User-Agent': o.meta.userAgent } : {}),
          DeviceId: o.device,
          ...(o.meta?.partnerId ? { MarketingPartnerId: o.meta.partnerId } : {}),
          ...(o.meta?.partnerKey ? { MarketingPartnerKey: o.meta.partnerKey } : {}),
          ...(o.meta?.client ? { Client: o.meta.client } : {}),
          ...(o.meta?.appVersion ? { 'App-Version': o.meta.appVersion } : {}),
          Timestamp: ts,
          ...(o.meta?.qratorKey ? { 'Qrator-Token': o.meta.qratorKey + o.url + ts } : {}),
          ...(o.token ? { SessionToken: o.token } : {}),
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: crypto.randomUUID(), method, params }),
      })
      body = await res.text()
    } catch {
      throw new RpcError('network', 'Нет ответа от Ленты')
    }
    if (res.status === 401) throw new RpcError('auth', 'Сессия Ленты закончилась. Войдите снова')
    try { body = JSON.parse(body) } catch { body = null }
    if (!body || typeof body !== 'object') {
      if (res.status >= 500) throw new RpcError('network', `Сервис Ленты временно недоступен (HTTP ${res.status})`)
      throw new RpcError('blocked', `Лента отклонила подключение (HTTP ${res.status}). Пароль при этом мог не проверяться`)
    }
    if (body.error) {
      const e = body.error
      throw new RpcError('rpc', String(e.message || 'Лента вернула ошибку').slice(0, 300), String(e.traceId || e.data?.traceId || ''))
    }
    if (body.result == null) throw new RpcError('bad', 'Неожиданный ответ Ленты')
    return body.result
  }
}
