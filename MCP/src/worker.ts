import { parentPort, workerData } from 'node:worker_threads'
import { getQuickJS, type QuickJSDeferredPromise } from 'quickjs-emscripten'

// Only JSON strings cross the VM boundary. No Node objects or credentials enter QuickJS.
const port = parentPort!
const vm = (await getQuickJS()).newContext()
vm.runtime.setMemoryLimit(32 * 1024 * 1024)
vm.runtime.setMaxStackSize(512 * 1024)
let deadline = Date.now() + 1500
vm.runtime.setInterruptHandler(() => Date.now() > deadline)
const pending = new Map<number, QuickJSDeferredPromise>()
let seq = 0
vm.newFunction('invoke', (method, input) => {
  const name = vm.getString(method)
  const args = vm.getString(input)
  if (++seq > 24 || args.length > 32768 || name.length > 64) throw new Error('Лимит вызовов или размера аргументов')
  const deferred = vm.newPromise()
  pending.set(seq, deferred)
  port.postMessage({ seq, name, args })
  return deferred.handle
}).consume(fn => vm.setProp(vm.global, 'invoke', fn))

const setup = `
  globalThis.tripflow = Object.freeze(Object.fromEntries(
    ${JSON.stringify(workerData.names)}.map(name => [name, async (...args) => {
      const reply = JSON.parse(await invoke(name, JSON.stringify(args)))
      if (reply.error) throw new Error(reply.error)
      return reply.value
    }])
  ))
`
vm.unwrapResult(vm.evalCode(setup)).dispose()
const result = vm.unwrapResult(vm.evalCode(
  `(async () => JSON.stringify(await (\n${workerData.code}\n)()))()`, 'tripflow.js', { type: 'global' }
))
function pump() {
  vm.unwrapResult(vm.runtime.executePendingJobs())
  const state = vm.getPromiseState(result)
  if (state.type === 'pending') {
    if (!pending.size) throw new Error('Незавершённый Promise без вызова TripFlow')
    return
  }
  if (state.type === 'rejected') {
    const error = vm.dump(state.error)
    throw new Error(String(error?.message ?? error))
  }
  if (pending.size) throw new Error('Используйте await для всех вызовов TripFlow')
  const json = vm.getString(state.value)
  if (!json || json === 'undefined') throw new Error('Верните результат через return')
  if (json.length > 256000) throw new Error('Сократите результат до 256000 символов')
  port.postMessage({ json })
}
port.on('message', ({ seq, reply }) => {
  deadline = Date.now() + 1500
  const deferred = pending.get(seq)!
  pending.delete(seq)
  vm.newString(reply).consume(value => deferred.resolve(value))
  pump()
})
pump()
