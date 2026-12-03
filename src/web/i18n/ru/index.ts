import enUS from '../en-US'

// Keep existing messages available while Russian translations are added incrementally.
export default {
  ...enUS,
  agent: {
    ...enUS.agent,
    config: {
      ...enUS.agent.config,
      subscriptionOnly: 'Только модели по подписке'
    },
    templates: {
      ...enUS.agent.templates,
      noLevel: 'Без уровня',
      levelNone: 'Эта модель запускается без уровня рассуждения.',
      levelUnknown:
        'Уровни этой модели пока неизвестны. Нажмите «Обновить», чтобы загрузить их.',
      checkedAtLaunch:
        'Агент подтверждает модель и выбор уровня при запуске. Недоступные значения останавливают запуск без подмены.'
    }
  }
}
