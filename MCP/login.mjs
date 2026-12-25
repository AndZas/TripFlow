import { createInterface } from 'node:readline/promises'
import { Writable } from 'node:stream'
import { configureNetwork, saveSession, website } from './src/live.ts'

async function login() {
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    throw new Error('Выполните node login.mjs вручную в интерактивном терминале.')
  }
  configureNetwork()
  console.log('Вход в TripFlow · ' + website)
  console.log('Используйте аккаунт сайта. Пароль не сохраняется. Вход меняет аккаунт tripflow-live на этом компьютере.')
  let hidden = false
  const output = new Writable({
    write(chunk, _encoding, done) {
      if (hidden) done()
      else process.stdout.write(chunk, done)
    },
  })
  const input = createInterface({ input: process.stdin, output, terminal: true, historySize: 0 })
  let email, password
  try {
    email = (await input.question('Email: ')).trim()
    process.stdout.write('Пароль (ввод скрыт): ')
    hidden = true
    password = await input.question('')
  } finally {
    input.close()
    console.log()
  }
  const res = await fetch(website + '/api/auth/login', {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(25000),
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  })
  if (res.status === 401) throw new Error('Проверьте email и пароль от сайта TripFlow.')
  if (!res.ok) throw new Error('Сайт вернул HTTP ' + res.status)
  const { accessToken, expiresAt } = await res.json()
  saveSession({ origin: website, accessToken, expiresAt })
  console.log('Сессия сохранена локально до ' + new Date(expiresAt).toLocaleString('ru-RU'))
}

login().catch(error => {
  console.error(error.message)
  process.exitCode = 1
})
