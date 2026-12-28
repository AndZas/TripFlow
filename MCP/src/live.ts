import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { z } from 'zod'

export const website = 'https://tripflow-web-vitaly113.waw0.amvera.dev'
const directory = join(homedir(), '.tripflow-mcp')
const file = join(directory, 'session.dev.json')
const session = z.object({
  origin: z.literal(website),
  accessToken: z.string().min(1),
  expiresAt: z.string().refine(value => Date.parse(value) > Date.now()),
})

// Node's fetch does not automatically inherit the Windows system proxy.
export function configureNetwork() {
  if (process.platform === 'win32' && !process.env.HTTPS_PROXY && !process.env.https_proxy) {
    try {
      const command = `$url=[uri]'${website}'; $proxy=[Net.WebRequest]::DefaultWebProxy; if (!$proxy.IsBypassed($url)) { $proxy.GetProxy($url).AbsoluteUri }`
      const proxy = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command],
        { windowsHide: true, timeout: 3500, encoding: 'utf8', stdio: ['ignore','pipe','ignore'] }).trim()
      if (/^https?:\/\//i.test(proxy)) process.env.HTTPS_PROXY = proxy
    } catch { /* Direct HTTPS remains available without PowerShell. */ }
  }
  if (process.env.HTTPS_PROXY || process.env.https_proxy) {
    if (!('setGlobalProxyFromEnv' in http) || typeof http.setGlobalProxyFromEnv !== 'function') {
      throw new Error('Для системного прокси обновите Node.js до 24.14 или новее')
    }
    http.setGlobalProxyFromEnv()
  }
}

export function saveSession(data: unknown) {
  const parsed = session.safeParse(data)
  if (!parsed.success) throw new Error('Сайт не выдал действующую сессию')
  mkdirSync(directory, { recursive: true, mode: 0o700 })
  const tmp = file + '.' + process.pid
  writeFileSync(tmp, JSON.stringify(parsed.data), { mode: 0o600, flag: 'wx' })
  renameSync(tmp, file)
}

export function liveToken() {
  try {
    return session.parse(JSON.parse(readFileSync(file, 'utf8'))).accessToken
  } catch {
    throw new Error('Войдите на сайт через node src/login.mjs в каталоге MCP. Пароль агенту не передавайте.')
  }
}
