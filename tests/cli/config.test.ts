import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  parseServeArgs,
  resolveDbPrefix,
  DEFAULT_DB_PREFIX
} from '../../src/cli/config.ts'

test('parseServeArgs returns defaults when no flags given', () => {
  const options = parseServeArgs([])

  assert.deepEqual(options, {
    port: 3847,
    host: 'localhost',
    open: true,
    dbPrefix: DEFAULT_DB_PREFIX,
    apiDocs: false,
    debugValidation: false,
    allowedHosts: []
  })
})

test('parseServeArgs accepts only loopback or wildcard hosts', () => {
  for (const host of ['localhost', '127.0.0.1', '::1', '0.0.0.0', '::']) {
    assert.equal(parseServeArgs(['--host', host]).host, host)
  }
  for (const host of ['192.168.1.10', 'example.com', '[::1]', '127.0.0.2']) {
    assert.throws(() => parseServeArgs(['--host', host]), /--host/, host)
  }
})

test('parseServeArgs reads repeated --allowed-host as exact names', () => {
  assert.deepEqual(
    parseServeArgs([
      '--allowed-host',
      'Machine.tailnet.ts.net',
      '--allowed-host',
      '10.0.0.5'
    ]).allowedHosts,
    ['machine.tailnet.ts.net', '10.0.0.5']
  )
  for (const value of [
    '*.ts.net',
    'http://machine.ts.net',
    'machine.ts.net:443',
    'user@machine.ts.net',
    'machine.ts.net/path',
    '-bad.example',
    '',
    'localhost',
    'app.localhost',
    '127.0.0.1',
    'fd00::5'
  ]) {
    assert.throws(
      () => parseServeArgs(['--allowed-host', value]),
      /--allowed-host/,
      value
    )
  }
})

test('parseServeArgs reads --api-docs', () => {
  assert.equal(parseServeArgs(['--api-docs']).apiDocs, true)
})

test('parseServeArgs reads --debug-validation', () => {
  assert.equal(parseServeArgs([]).debugValidation, false)
  assert.equal(parseServeArgs(['--debug-validation']).debugValidation, true)
})

test('parseServeArgs reads --db-prefix', () => {
  const options = parseServeArgs(['--db-prefix', 'custom-'])
  assert.equal(options.dbPrefix, 'custom-')
})

test('parseServeArgs treats --db-prefix "" as an explicit override, not unset', () => {
  const options = parseServeArgs(['--db-prefix', ''])
  assert.equal(options.dbPrefix, '')
})

test('resolveDbPrefix: explicit value wins over env var and default', () => {
  const original = process.env.GITHUMAN_DB_PREFIX
  process.env.GITHUMAN_DB_PREFIX = 'from-env-'
  try {
    assert.equal(resolveDbPrefix('from-flag-'), 'from-flag-')
  } finally {
    if (original === undefined) {
      delete process.env.GITHUMAN_DB_PREFIX
    } else {
      process.env.GITHUMAN_DB_PREFIX = original
    }
  }
})

test('resolveDbPrefix: env var wins over default when no explicit value', () => {
  const original = process.env.GITHUMAN_DB_PREFIX
  process.env.GITHUMAN_DB_PREFIX = 'from-env-'
  try {
    assert.equal(resolveDbPrefix(), 'from-env-')
  } finally {
    if (original === undefined) {
      delete process.env.GITHUMAN_DB_PREFIX
    } else {
      process.env.GITHUMAN_DB_PREFIX = original
    }
  }
})

test('resolveDbPrefix: an explicit empty string is a valid override (interop with the original mcollina/githuman filenames)', () => {
  const original = process.env.GITHUMAN_DB_PREFIX
  process.env.GITHUMAN_DB_PREFIX = 'from-env-'
  try {
    assert.equal(resolveDbPrefix(''), '')
  } finally {
    if (original === undefined) {
      delete process.env.GITHUMAN_DB_PREFIX
    } else {
      process.env.GITHUMAN_DB_PREFIX = original
    }
  }
})

test('resolveDbPrefix: falls back to DEFAULT_DB_PREFIX when nothing is set', () => {
  const original = process.env.GITHUMAN_DB_PREFIX
  delete process.env.GITHUMAN_DB_PREFIX
  try {
    assert.equal(resolveDbPrefix(), DEFAULT_DB_PREFIX)
  } finally {
    if (original !== undefined) process.env.GITHUMAN_DB_PREFIX = original
  }
})

test('parseServeArgs reads --port and --host', () => {
  const options = parseServeArgs(['--port', '4000', '--host', '0.0.0.0'])

  assert.equal(options.port, 4000)
  assert.equal(options.host, '0.0.0.0')
})

test('parseServeArgs reads --no-open', () => {
  const options = parseServeArgs(['--no-open'])

  assert.equal(options.open, false)
})

test('parseServeArgs accepts port 0 (OS assigns a free port)', () => {
  const options = parseServeArgs(['--port', '0'])

  assert.equal(options.port, 0)
})

test('parseServeArgs throws on non-numeric port', () => {
  assert.throws(() => parseServeArgs(['--port', 'abc']), /port/i)
})

test('parseServeArgs throws on out-of-range port', () => {
  assert.throws(() => parseServeArgs(['--port', '70000']), /port/i)
})

test('notes directory flag overrides environment and remains relative until server startup', () => {
  const previous = process.env.GITHUMAN_NOTES_DIR
  process.env.GITHUMAN_NOTES_DIR = 'from-env'
  try {
    assert.equal(parseServeArgs([]).notesDir, 'from-env')
    assert.equal(parseServeArgs(['--notes-dir', './notes']).notesDir, './notes')
  } finally {
    if (previous === undefined) {
      delete process.env.GITHUMAN_NOTES_DIR
    } else {
      process.env.GITHUMAN_NOTES_DIR = previous
    }
  }
})

test('wiki directory: flag, then environment, then the default of the server', () => {
  const previous = process.env.GITHUMAN_WIKI_DIR
  delete process.env.GITHUMAN_WIKI_DIR
  try {
    assert.equal(parseServeArgs([]).wikiDir, undefined)
    process.env.GITHUMAN_WIKI_DIR = '/tmp/wiki-env'
    assert.equal(parseServeArgs([]).wikiDir, '/tmp/wiki-env')
    assert.equal(parseServeArgs(['--wiki-dir', './wiki']).wikiDir, './wiki')
  } finally {
    if (previous === undefined) {
      delete process.env.GITHUMAN_WIKI_DIR
    } else {
      process.env.GITHUMAN_WIKI_DIR = previous
    }
  }
})

test('parseServeArgs rejects a --db-prefix that is unsafe in file names', () => {
  for (const prefix of ['a/b', 'a\\b', 'a:b', 'x'.repeat(101), 'a\nb']) {
    assert.throws(
      () => parseServeArgs(['--db-prefix', prefix]),
      /Invalid --db-prefix/
    )
  }
})

test('parseServeArgs rejects an unsafe GITHUMAN_DB_PREFIX', t => {
  const previous = process.env.GITHUMAN_DB_PREFIX
  process.env.GITHUMAN_DB_PREFIX = 'a/b'
  t.after(() => {
    if (previous === undefined) {
      delete process.env.GITHUMAN_DB_PREFIX
    } else {
      process.env.GITHUMAN_DB_PREFIX = previous
    }
  })
  assert.throws(() => parseServeArgs([]), /Invalid --db-prefix/)
})
