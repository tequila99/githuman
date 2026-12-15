import { createApp, h } from 'vue'
import { Quasar } from 'quasar'
// The standalone host must load Quasar styles.
// eslint-disable-next-line import/no-unassigned-import
import 'quasar/dist/quasar.css'
import { A2uiSurface, createA2uiSurfaceController } from '../src/index.ts'
const controller = createA2uiSurfaceController({
  locale: 'ru',
  dense: true,
  flat: true,
  onAction: payload => {
    document.getElementById('result')!.textContent = JSON.stringify(payload)
  }
})
controller.applyMessages({
  version: '1.0',
  createSurface: {
    surfaceId: 'example',
    catalogId:
      'https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json',
    components: [
      {
        id: 'root',
        component: 'Column',
        children: ['input', 'text', 'button']
      },
      {
        id: 'input',
        component: 'TextField',
        label: 'Имя',
        value: { '@path': '/x' }
      },
      { id: 'text', component: 'Text', text: { '@path': '/x' } },
      {
        id: 'button',
        component: 'Button',
        child: 'label',
        action: {
          event: { name: 'save', context: { name: { '@path': '/x' } } }
        }
      },
      { id: 'label', component: 'Text', text: 'Сохранить' }
    ],
    dataModel: { x: 'Привет' }
  }
})
createApp({
  render: () =>
    h('main', { style: 'max-width:640px;margin:32px auto' }, [
      h(A2uiSurface, { controller, surfaceId: 'example' }),
      h('pre', { id: 'result' })
    ])
})
  .use(Quasar)
  .mount('#app')
