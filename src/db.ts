import { defaultRental, type Rental } from './earnings'
import { Database } from 'bun:sqlite'
import type { Snapshot } from './watch'

export type Session = {
  id: string, token: string, device: string, dead: boolean, seen: number
  last: string, snapshot: Snapshot | null
}

export class Store {
  db: Database
  constructor(path: string) {
    this.db = new Database(path, { create: true })
    // demo — таблица прежней версии с одним состоянием на всех
    this.db.run('DROP TABLE IF EXISTS demo')
    this.db.run('CREATE TABLE IF NOT EXISTS session(id TEXT PRIMARY KEY, seen INTEGER NOT NULL, data TEXT NOT NULL)')
    this.db.run('CREATE TABLE IF NOT EXISTS push(endpoint TEXT PRIMARY KEY, session TEXT NOT NULL, sub TEXT NOT NULL)')
    this.db.run('CREATE TABLE IF NOT EXISTS setting(key TEXT PRIMARY KEY, value TEXT NOT NULL)')
    this.db.run('CREATE TABLE IF NOT EXISTS delivered(id TEXT PRIMARY KEY, at INTEGER NOT NULL, kg REAL)')
    // Журнал без адресов, телефонов и тел запросов.
    this.db.run('CREATE TABLE IF NOT EXISTS journal(at INTEGER NOT NULL, session TEXT NOT NULL, subject TEXT NOT NULL, action TEXT NOT NULL, outcome TEXT NOT NULL)')
    // Прежняя версия держала сессию на каждый вход. Последняя становится общей вместе с подпиской на push.
    const old = this.db.query("SELECT data FROM session WHERE id<>'me' ORDER BY seen DESC LIMIT 1").get() as { data: string } | null
    if (old) this.db.transaction(() => {
      if (!this.byId('me')) this.save({ ...JSON.parse(old.data), id: 'me' })
      this.db.run("DELETE FROM session WHERE id<>'me'")
      this.db.run("UPDATE push SET session='me'")
    })()
  }
  save(s: Session) { this.db.run('INSERT OR REPLACE INTO session VALUES(?,?,?)', [s.id, s.seen, JSON.stringify(s)]) }
  byId(id: string): Session | null {
    const row = this.db.query('SELECT data FROM session WHERE id=?').get(id) as { data: string } | null
    return row && JSON.parse(row.data)
  }
  purge(now = Date.now()) {
    this.db.run('DELETE FROM journal WHERE at<?', [now - 30 * 864e5])
    this.db.run('DELETE FROM delivered WHERE at<?', [now - 30 * 864e5])
  }
  saveDelivery(id: string, at: number, kg: number | null) {
    this.db.run('INSERT OR REPLACE INTO delivered VALUES(?,?,?)', [id, at, kg])
  }
  rental(from: number): Rental {
    const row = this.db.query('SELECT value FROM setting WHERE key=?').get('rental:' + from) as { value: string } | null
    return row ? JSON.parse(row.value) : defaultRental
  }
  setRental(from: number, rental: Rental) {
    this.db.run('INSERT OR REPLACE INTO setting VALUES(?,?)', ['rental:' + from, JSON.stringify(rental)])
  }
  shiftEntries(session: string, from: number, until: number) {
    return this.db.query(`SELECT substr(j.subject,7) id, coalesce(d.at,min(j.at)) at, d.kg, d.id IS NOT NULL confirmed
      FROM journal j LEFT JOIN delivered d ON d.id=substr(j.subject,7)
      WHERE j.session=? AND j.subject LIKE 'order %' AND j.action='deliver' AND j.outcome='ok'
      AND j.at BETWEEN ? AND ? AND NOT EXISTS (SELECT 1 FROM journal r WHERE r.subject=j.subject
      AND r.session=j.session AND r.at>=j.at AND r.action IN ('handback','return-all','delivery-return','delivery-unconfirmed') AND r.outcome='ok')
      GROUP BY j.subject`).all(session.slice(0,8), from, until) as { id: string, at: number, kg: number | null, confirmed: number }[]
  }
  log(session: string, subject: string, action: string, outcome: string) {
    this.db.run('INSERT INTO journal VALUES(?,?,?,?,?)', [Date.now(), session.slice(0, 8), subject, action, outcome])
  }
  deliveries(session: string, start: string, end: string, before = Infinity) {
    const from = Date.parse(start + 'T00:00:00+03:00'), until = Date.parse(end + 'T00:00:00+03:00') + 864e5
    if (!Number.isFinite(from) || !Number.isFinite(until) || from >= until) return []
    const rows = this.db.query(`SELECT at, substr(subject, 7) AS number FROM journal
      WHERE session=? AND action='deliver' AND outcome='ok' AND subject LIKE 'order %'
      AND at>=? AND at<? ORDER BY at DESC`).all(session.slice(0, 8), Math.max(from, Date.now() - 30 * 864e5), Math.min(before, until)) as { at: number, number: string }[]
    const format = new Intl.DateTimeFormat('ru-RU', { timeZone: 'Europe/Moscow', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
    return rows.map(row => ({ time: format.format(row.at), number: row.number }))
  }
  setting(key: string, make: () => string): string {
    const row = this.db.query('SELECT value FROM setting WHERE key=?').get(key) as { value: string } | null
    if (row) return row.value
    const value = make()
    this.db.run('INSERT INTO setting VALUES(?,?)', [key, value])
    return value
  }
  subscribe(session: string, sub: { endpoint: string }) {
    this.db.run('INSERT OR REPLACE INTO push VALUES(?,?,?)', [sub.endpoint, session, JSON.stringify(sub)])
  }
  unsubscribe(endpoint: string) { this.db.run('DELETE FROM push WHERE endpoint=?', [endpoint]) }
  subs(session: string): any[] { return (this.db.query('SELECT sub FROM push WHERE session=?').all(session) as { sub: string }[]).map(r => JSON.parse(r.sub)) }
  watched(): string[] { return (this.db.query('SELECT DISTINCT session FROM push').all() as { session: string }[]).map(r => r.session) }
}
