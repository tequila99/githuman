import assert from 'node:assert/strict'
import { cpus, platform, release } from 'node:os'
import { performance } from 'node:perf_hooks'
import { graphFixture } from '../helpers/wiki-graph.ts'

// Match the agreed graph data volume.
const NODES = 5_000
// Give each graph node six distinct outgoing graph links.
const LINKS_PER_NODE = 6
const fixture = await graphFixture()
try {
  for (let i = 0; i < NODES; i++) {
    fixture.put(
      `page-${String(i).padStart(4, '0')}`,
      Array.from(
        { length: LINKS_PER_NODE },
        (_, offset) =>
          `page-${String((i + offset + 1) % NODES).padStart(4, '0')}`
      )
    )
  }
  const started = performance.now()
  const graph = await fixture.service.graph(fixture.wiki.id)
  const graphMs = performance.now() - started
  const stringifyStarted = performance.now()
  const json = JSON.stringify(graph)
  const stringifyMs = performance.now() - stringifyStarted
  assert.equal(graph.nodes.length, NODES)
  assert.equal(graph.links.length, NODES * LINKS_PER_NODE)
  console.log(
    JSON.stringify(
      {
        node: process.version,
        os: `${platform()} ${release()}`,
        cpu: cpus()[0]?.model,
        nodes: graph.nodes.length,
        links: graph.links.length,
        graphMs,
        stringifyMs,
        bytes: Buffer.byteLength(json)
      },
      null,
      2
    )
  )
} finally {
  await fixture.close()
}
