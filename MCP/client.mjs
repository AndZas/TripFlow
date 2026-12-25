import { fileURLToPath } from 'node:url'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'

export async function connect(env = { TRIPFLOW_DEMO: '1' }, args = []) {
  const client = new Client({ name: 'tripflow-example', version: '0.1.0' })
  await client.connect(new StdioClientTransport({
    command: process.execPath,
    args: [fileURLToPath(new URL('./src/server.ts', import.meta.url)), ...args],
    env,
  }))
  const call = async (name, args) => {
    const result = await client.callTool({ name, arguments: args })
    const text = result.content[0].text
    if (result.isError) throw new Error(text)
    return JSON.parse(text).data
  }
  return { client, call, execute: code => call('execute', { code }) }
}
