import { copyFile, mkdir, readdir, rename } from 'node:fs/promises'
import { build } from 'vite'

const outDir = 'portable-dist'
await build({ mode: 'mock', build: { ssr: 'src/portable/server.ts', copyPublicDir: false, outDir, emptyOutDir: true } })
await rename(outDir + '/server.js', outDir + '/server.mjs')
await build({ mode: 'mock', build: { outDir: outDir + '/site' } })
await copyFile('../LICENSE', outDir + '/LICENSE')
await copyFile('src/portable/Start-TripFlow.cmd', outDir + '/Start-TripFlow.cmd')
await copyFile('src/portable/README.txt', outDir + '/README.txt')
await mkdir(outDir + '/licenses')
for (const name of ['react', 'react-dom', 'scheduler', 'react-router', 'react-router-dom', 'cookie', 'set-cookie-parser']) {
  const dir = 'node_modules/' + name
  const file = (await readdir(dir)).find(file => /^LICENSE(\.md)?$/i.test(file))
  if (!file) throw new Error('Missing license for ' + name)
  await copyFile(dir + '/' + file, outDir + '/licenses/' + name + '.txt')
}
