import { Store } from './db'
import { Push } from './push'
import { createApp } from './app'

const origin = process.env.ORIGIN || 'http://localhost:3000'
const store = new Store(process.env.DB || '/data/pickgo.sqlite')
const { app, watchAll } = createApp(store, new Push(store, origin), {
  origin, api: process.env.LENTA_API || '', write: process.env.LENTA_WRITE === '1',
  login: process.env.LOGIN, pass: process.env.PASS,
  meta: {
    userAgent: process.env.LENTA_UA, partnerId: process.env.LENTA_PARTNER_ID,
    partnerKey: process.env.LENTA_PARTNER_KEY, client: process.env.LENTA_CLIENT,
    appVersion: process.env.LENTA_APP_VERSION, qratorKey: process.env.LENTA_QRATOR_KEY,
  },
})

const every = Math.max(15, Number(process.env.WATCH_SECONDS) || 30) * 1000
const loop = async () => { await watchAll().catch(console.error); setTimeout(loop, every) }
loop()
store.purge()
setInterval(() => store.purge(), 3600e3)
// В контейнере это PID 1: без обработчика остановка ждёт 10 секунд.
process.on('SIGTERM', () => process.exit(0))

export default {
  port: Number(process.env.PORT) || 3000,
  // Ленту ждём до 12 секунд, а за страницу бывает несколько запросов.
  idleTimeout: 60, fetch: app.fetch,
}
