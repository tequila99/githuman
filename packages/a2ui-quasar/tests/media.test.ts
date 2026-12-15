import { test } from 'node:test'
import assert from 'node:assert/strict'
import { getValue } from '@a2ui/web_core/reactivity'
import { ResolvedBinding, type ComponentNode } from '@a2ui/web_core/resolution'
import {
  classifyAudio,
  classifyImage,
  classifyVideo
} from '../src/media-policy.ts'
import { createA2uiSurfaceController } from '../src/controller.ts'
import { CATALOG_ID } from '../src/catalog.ts'

test('audio and video classification follows the image rules', () => {
  const wav = 'data:audio/wav;base64,' + 'A'.repeat(32) + '=='
  assert.deepEqual(classifyAudio(wav), { kind: 'inline', url: wav })
  const mp4 = 'data:video/mp4;base64,' + 'B'.repeat(32)
  assert.deepEqual(classifyVideo(mp4), { kind: 'inline', url: mp4 })
  assert.equal(classifyAudio('data:video/mp4;base64,' + 'B'.repeat(32)), null)
  assert.equal(classifyVideo('data:audio/wav;base64,' + 'A'.repeat(32)), null)
  assert.deepEqual(classifyAudio('https://example.com/a.mp3'), {
    kind: 'external',
    url: 'https://example.com/a.mp3',
    domain: 'example.com'
  })
  assert.deepEqual(classifyVideo('http://example.org/v.mp4'), {
    kind: 'external',
    url: 'http://example.org/v.mp4',
    domain: 'example.org'
  })
  // Data URLs with credentials or exotic mimes stay out.
  assert.equal(classifyAudio('https://user:pass@example.com/a.mp3'), null)
  assert.equal(classifyAudio('data:audio/x-wav;base64,'), null)
  assert.equal(classifyVideo('javascript:alert(1)'), null)
  assert.equal(classifyAudio(123), null)
  assert.equal(classifyVideo(undefined), null)
  // The shared image size bound applies to media as well.
  const huge = 'data:audio/wav;base64,' + 'A'.repeat(24 * 1024 + 1)
  assert.equal(classifyAudio(huge), null)
  const hugeImage = 'data:image/png;base64,' + 'A'.repeat(24 * 1024 + 1)
  assert.equal(classifyImage(hugeImage), null)
})

test('audio and video components resolve from the basic catalog', () => {
  const controller = createA2uiSurfaceController()
  controller.applyMessages({
    version: '1.0',
    createSurface: {
      surfaceId: 'media',
      catalogId: CATALOG_ID,
      components: [
        { id: 'root', component: 'Column', children: ['audio', 'video'] },
        {
          id: 'audio',
          component: 'AudioPlayer',
          url: { '@path': '/audioUrl' },
          description: 'Episode 1'
        },
        {
          id: 'video',
          component: 'Video',
          url: { '@path': '/videoUrl' },
          posterUrl: { '@path': '/posterUrl' }
        }
      ],
      dataModel: {
        audioUrl: 'data:audio/wav;base64,AAAA',
        videoUrl: 'https://example.com/v.mp4',
        posterUrl: 'https://example.com/p.jpg'
      }
    }
  })
  const root = getValue(controller.resolver('media')!.rootNode)!
  assert.equal(root.type, 'Column')
  const nodes = getValue(root.props).children as ComponentNode[]
  assert.equal(nodes[0].type, 'AudioPlayer')
  assert.equal(nodes[1].type, 'Video')
  const audioProps = getValue(nodes[0].props) as Record<string, unknown>
  assert.equal(
    (audioProps.url as ResolvedBinding<string>).value,
    'data:audio/wav;base64,AAAA'
  )
  assert.equal(
    (audioProps.description as ResolvedBinding<string>).value,
    'Episode 1'
  )
  controller.dispose()
})
