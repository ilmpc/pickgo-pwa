import { readFileSync } from 'node:fs'
// type: file кладёт содержимое внутрь исполняемого файла, при запуске из исходников это обычный путь.
import css from '../public/app.css' with { type: 'file' }
import js from '../public/app.js' with { type: 'file' }
import sw from '../public/sw.js' with { type: 'file' }
import icon from '../public/icon.png' with { type: 'file' }
import offline from '../public/offline.html' with { type: 'file' }
import manifest from '../public/manifest.webmanifest' with { type: 'file' }
import htmx from '../node_modules/htmx.org/dist/htmx.min.js' with { type: 'file' }
import jsqr from '../node_modules/jsqr/dist/jsQR.js' with { type: 'file' }

export const STATIC = {
  'app.css': css, 'app.js': js, 'sw.js': sw, 'icon.png': icon, 'offline.html': offline, 'manifest.webmanifest': manifest, 'htmx.js': htmx, 'jsqr.js': jsqr,
} as unknown as Record<string, string>
/** Меняется вместе со стилями и скриптами. Открытое приложение по нему понимает, что пора перезагрузиться. */
export const VERSION = ['app.css', 'app.js', 'sw.js', 'htmx.js']
  .reduce((h, f) => h.update(readFileSync(STATIC[f]!)), new Bun.CryptoHasher('sha256')).digest('hex').slice(0, 12)
