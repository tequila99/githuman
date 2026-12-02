import { mock } from 'node:test'

const original = globalThis.setTimeout
// Shorten only the turn deadline in the isolated bridge process.
mock.method(globalThis, 'setTimeout', (callback, delay, ...args) =>
  original(callback, delay === 300000 ? 1000 : delay, ...args)
)
