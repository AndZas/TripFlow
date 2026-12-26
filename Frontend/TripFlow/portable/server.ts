import { execFile } from 'node:child_process'
import { readFileSync, readdirSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, join, relative, sep } from 'node:path'
import { createDemoHandler } from '../mock/api'

const api = createDemoHandler()
const root = join(import.meta.dirname, 'site')
const types: Record<string, string> = {
  '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript',
  '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.png': 'image/png',
}
// Serve only the assets included in the build. URL paths never become filesystem paths.
const assets = new Map<string, { type: string; data: Buffer }>()
for (const file of readdirSync(root, { recursive: true, withFileTypes: true })) {
  const type = types[extname(file.name)]
  if (!file.isFile() || !type) continue
  const path = join(file.parentPath, file.name)
  assets.set('/' + relative(root, path).split(sep).join('/'), { type, data: readFileSync(path) })
}
const index = assets.get('/index.html')
if (!index) throw new Error('Unpack the complete archive before running TripFlow.')

let origin: string
const server = createServer((req, res) => {
  const path = (req.url || '/').split('?')[0]
  if ('http://' + req.headers.host !== origin || (req.headers.origin && req.headers.origin !== origin)) {
    res.writeHead(403).end()
    return
  }
  if (path.startsWith('/api/')) {
    req.url = req.url!.slice(4)
    api(req, res)
    return
  }
  const asset = assets.get(path) ?? (!extname(path) ? index : undefined)
  if (!asset || !['GET', 'HEAD'].includes(req.method || '')) {
    res.writeHead(404).end()
    return
  }
  res.writeHead(200, { 'Content-Type': asset.type, 'Cache-Control': 'no-store' })
  res.end(asset.data)
})

server.listen(0, '127.0.0.1', () => {
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Cannot start local server')
  origin = 'http://127.0.0.1:' + address.port
  const url = origin + '/dashboards/demo'
  console.log('TripFlow   ' + url + '\nKeep this window open. Ctrl+C stops the demo and clears its data.')
  if (process.platform === 'win32' && !process.argv.includes('--no-browser')) {
    execFile('rundll32.exe', ['url.dll,FileProtocolHandler', url], { windowsHide: true },
      error => { if (error) console.log('Open the link above in your browser.') })
  }
})
