import { connect } from './client.mjs'
import { website } from './src/live.ts'

const { client, execute, call } = await connect({}, ['--live'])
try {
  const { site } = await call('search', { query: 'listDashboards' })
  if (site !== website) throw new Error('Неожиданный адрес TripFlow')
  const count = await execute('async () => (await tripflow.listDashboards()).length')
  console.log('TripFlow MCP · ' + site + ' · доступных дашбордов: ' + count)
  console.log('Чтение через search и execute успешно. Данные не изменены.')
} finally {
  await client.close()
}
