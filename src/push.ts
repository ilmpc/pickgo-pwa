import webpush from 'web-push'
import type { Store } from './db'
import type { Notice } from './watch'

// Подписку присылает браузер, поэтому сервер стучится только к известным push-службам.
const HOSTS = [/^web\.push\.apple\.com$/, /\.push\.apple\.com$/, /^fcm\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/, /\.notify\.windows\.com$/]
export function validSub(s: any): s is { endpoint: string, keys: { p256dh: string, auth: string } } {
  try {
    const u = new URL(s.endpoint)
    return u.protocol === 'https:' && !u.port && HOSTS.some(h => h.test(u.hostname)) && typeof s.keys.p256dh === 'string' && typeof s.keys.auth === 'string'
  } catch { return false }
}

export type Send = (sub: any, body: string) => Promise<unknown>

export class Push {
  key: string
  private send: Send
  constructor(private store: Store, origin: string, send?: Send) {
    const vapid = JSON.parse(store.setting('vapid', () => JSON.stringify(webpush.generateVAPIDKeys())))
    this.key = vapid.publicKey
    this.send = send || ((sub, body) => webpush.sendNotification(sub, body, {
      TTL: 900, urgency: 'high', timeout: 10000,
      vapidDetails: { subject: origin.startsWith('https:') ? origin : 'https://localhost.invalid', publicKey: vapid.publicKey, privateKey: vapid.privateKey },
    }))
  }
  /** Возвращает число доставленных push-службе уведомлений. */
  async notify(session: string, notices: Notice[]): Promise<number> {
    let ok = 0
    for (const sub of this.store.subs(session)) for (const n of notices) {
      try { await this.send(sub, JSON.stringify(n)); ok++ } catch (e: any) {
        if (e?.statusCode === 404 || e?.statusCode === 410) { this.store.unsubscribe(sub.endpoint); break }
        console.error('push', e?.statusCode ?? e?.message)
      }
    }
    return ok
  }
}
