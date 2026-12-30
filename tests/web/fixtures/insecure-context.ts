// A page on plain HTTP from the network has no `crypto.randomUUID`.
// Quasar `uid` selects its implementation when the module loads.
// Thus a test must import this file before all modules that load `quasar`.
Object.defineProperty(crypto, 'randomUUID', {
  value: undefined,
  configurable: true
})
