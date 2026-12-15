# @tequila99/a2ui-quasar

Независимый рендер A2UI v1.0 на Vue 3 и Quasar. Пакет пока не опубликован.
Хост владеет контейнером, темой Quasar, жизненным циклом и обработкой действий.

```vue
<script setup lang="ts">
import { onBeforeUnmount } from 'vue'
import {
  A2uiSurface,
  createA2uiSurfaceController
} from '@tequila99/a2ui-quasar'
const controller = createA2uiSurfaceController({
  locale: 'ru',
  onAction: console.log
})
controller.applyMessages({
  version: '1.0',
  createSurface: {
    surfaceId: 'example',
    catalogId:
      'https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json',
    components: [{ id: 'root', component: 'Text', text: { '@path': '/x' } }],
    dataModel: { x: 'Привет' }
  }
})
onBeforeUnmount(() => controller.dispose())
</script>
<template>
  <A2uiSurface :controller="controller" surface-id="example" />
</template>
```

Приложение должно установить Quasar и подключить его CSS. Тема задаётся хостом;
пакет использует токены Quasar и переменные `--a2ui-color`, `--a2ui-background`,
`--a2ui-border`. `onOpenUrl` должен показывать настоящий URL перед переходом.
Без обработчика ссылки не открываются. Внешние изображения требуют клика
(политика `imagePolicy: 'allow'` разрешает загрузку сразу). Аудио и видео
следуют той же политике: встроенные data-URL (не больше 24 KiB, как у
изображений) воспроизводятся сразу, внешние HTTP(S) — после клика «Загрузить»
с показом домена. `AudioPlayer` рисует собственный плеер (круговой прогресс,
пауза, перемотка, скорость, громкость); `Video` — нативные элементы
управления браузера. Хост с CSP, запрещающей внешние медиа, должен сообщить
об этом агенту и пользователю.

`applySnapshot(messages)` пересоздаёт состояние из полного списка wire-сообщений.
`setActionsEnabled(false, hint)` блокирует отправку событий, сохраняя ввод.
После удаления хоста вызовите `dispose()`. Пакет не сохраняет состояние.

Проверки: `pnpm test:a2ui-quasar`, `pnpm typecheck:a2ui-quasar` из корня.

Параметр хоста `dense: true` включает компактные компоненты Quasar и уменьшает отступы поверхности. По умолчанию `dense: false`. Агент не управляет плотностью через протокол.

Параметр хоста `flat: true` убирает тени у карточек и кнопок. По умолчанию `flat: false`.

| Параметр       | Поведение                                                                                                                                                                                                                                                                 |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `size`         | `md` по умолчанию. `sm` задаёт основной текст 14 px, подписи 12 px, плотные элементы управления и обычный регистр кнопок и вкладок.                                                                                                                                       |
| `themed`       | При `true` хост задаёт фон рамки, фон карточек и панелей, текст, подписи, границу, ошибки и ссылки через `--a2ui-background`, `--a2ui-raised`, `--a2ui-color`, `--a2ui-muted`, `--a2ui-border`, `--a2ui-error` и `--a2ui-link`. По умолчанию используется палитра Quasar. |
| `locale`       | Язык подписей рендерера (`en` или `ru`, по умолчанию `en`).                                                                                                                                                                                                               |
| `formatLocale` | Язык функций Basic Catalog в формате BCP 47. При отсутствии или неподдерживаемом значении используется `en-US`.                                                                                                                                                           |

Хост может переопределить расстояние между элементами (`--a2ui-gap`), внутренние
отступы (`--a2ui-padding`) и минимальную высоту открытого Modal
(`--a2ui-modal-min-height`, по умолчанию 280 px).
