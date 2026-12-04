import enUS from '../en-US'

// Keep existing messages available while Russian translations are added incrementally.
export default {
  ...enUS,
  wiki: {
    title: 'Вики',
    choose: 'Выберите вики',
    empty: 'Вики пока нет. Создайте первую.',
    select: 'Вики',
    new: 'Новая вики',
    settings: 'Настройки вики',
    check: 'Проверить структуру',
    root: 'Корень вики: {path}',
    name: 'Имя',
    description: 'Описание',
    language: 'Язык',
    languages: { en: 'Английский', ru: 'Русский' },
    languageFixed: 'Язык нельзя изменить после создания.',
    instructions: 'Инструкции библиотекарю',
    newPageLimit: 'Новых страниц за операцию',
    save: 'Сохранить',
    saved: 'Настройки вики сохранены',
    delete: 'Удалить вики',
    deleteTitle: 'Удалить вики «{name}»',
    deleteHint:
      'Будет удалён каталог {dir} со всеми страницами и снимками. Введите имя вики для подтверждения.',
    deleteConfirm: 'Имя вики',
    deleted: 'Вики удалена',
    search: 'Поиск по страницам',
    scope: { wiki: 'Эта вики', all: 'Все вики' },
    noResults: 'Ничего не найдено.',
    clearSearch: 'Очистить поиск',
    pages: 'Страницы',
    noPages: 'Страниц пока нет.',
    system: 'Служебные страницы',
    invalid: 'Некорректная страница',
    types: {
      source: 'Источники',
      concept: 'Понятия',
      entity: 'Сущности',
      synthesis: 'Обобщения',
      answer: 'Ответы'
    },
    type: {
      source: 'источник',
      concept: 'понятие',
      entity: 'сущность',
      synthesis: 'обобщение',
      answer: 'ответ'
    },
    noPage: 'Выберите страницу',
    pageMissing: 'Такой страницы в вики нет.',
    invalidBanner:
      'Frontmatter страницы некорректен. Страница не попадает в поиск и оглавление.',
    created: 'Создана',
    updated: 'Обновлена',
    tags: 'Теги',
    sources: 'Источники',
    sourceMissing: 'нет',
    backlinks: 'Ссылаются',
    noBacklinks: 'На эту страницу никто не ссылается.',
    snapshotMissingNote: 'Заметки этого снимка больше нет.',
    snapshotChanged: 'Снимок изменён вне приложения.',
    checkTitle: 'Проверка структуры',
    checkClean: 'Структурных проблем не найдено.',
    indexRebuilt: 'Оглавление перестроено.',
    findings: {
      invalid_page: 'Некорректная страница',
      broken_link: 'Битая ссылка',
      orphan: 'Страница-сирота',
      missing_provenance: 'Нет источников',
      invalid_provenance: 'Неверный источник',
      raw_integrity: 'Изменённый снимок',
      date_order: 'Неверные даты',
      merge_candidate: 'Кандидат на слияние'
    },
    severity: { error: 'Ошибка', warning: 'Предупреждение' },
    ingest: {
      title: 'Добавить заметку в вики',
      start: 'Запустить ingest',
      targets: 'Целевые вики',
      auto: 'Пусть библиотекарь выберет',
      autoHint:
        'Библиотекарь прочитает заметку и предложит вики. Ничего не публикуется до подтверждения целей.',
      librarian: 'Библиотекарь',
      chooseLibrarian: 'Выберите библиотекаря',
      confirmTargets: 'Подтвердить цели',
      proposed: 'Предложенные цели',
      newWiki: 'Создать новую вики',
      progress: 'Ход ingest',
      transcript: 'Ход работы библиотекаря',
      report: 'Отчёт',
      done: 'Заметка добавлена в вики.',
      failedNotice: 'Ingest не завершён.',
      cancel: 'Отменить операцию',
      close: 'Закрыть',
      noTargets: 'Выберите хотя бы одну вики.',
      states: {
        awaiting_choice: 'Ожидание выбора библиотекаря',
        awaiting_targets: 'Ожидание подтверждения целей',
        queued: 'В очереди',
        running: 'Выполняется',
        completed: 'Завершено',
        failed: 'Ошибка',
        cancelled: 'Отменено',
        interrupted: 'Прервано'
      },
      targetStates: {
        pending: 'Ожидает',
        running: 'Выполняется',
        committed: 'Опубликовано',
        skipped: 'Уже добавлено',
        failed: 'Ошибка',
        cancelled: 'Отменено',
        recovery_required: 'Требует восстановления'
      }
    },
    query: {
      title: 'Спросить вики',
      question: 'Вопрос',
      questionHint:
        'Библиотекарь ответит на языке вопроса и честно укажет недостаток данных.',
      scope: 'Вики',
      scopeHint:
        'Если ничего не выбрано, берутся все активные вики на момент старта.',
      ask: 'Спросить',
      working: 'Библиотекарь читает вики…',
      cancel: 'Отменить вопрос',
      close: 'Закрыть',
      save: 'Сохранить ответ',
      saving: 'Сохранение ответа',
      saveTargets: 'Сохранить ответ в вики',
      inPreview: 'Ответ открыт в окне предпросмотра.',
      expires: 'Ответ можно сохранить до {at}.',
      expired: 'Срок ответа истёк. Спросите снова, чтобы сохранить его.',
      states: {
        awaiting_choice: 'Ожидание выбора библиотекаря',
        queued: 'В очереди',
        running: 'Библиотекарь работает',
        completed: 'Ответ готов',
        failed: 'Ошибка вопроса',
        cancelled: 'Вопрос отменён',
        interrupted: 'Вопрос прерван'
      }
    }
  },
  notes: {
    ...enUS.notes,
    addToWiki: 'Добавить в вики'
  },
  agent: {
    ...enUS.agent,
    config: {
      ...enUS.agent.config,
      subscriptionOnly: 'Только модели по подписке'
    },
    templates: {
      ...enUS.agent.templates,
      defaultLibrarian: 'Библиотекарь по умолчанию',
      noLevel: 'Без уровня',
      levelNone: 'Эта модель запускается без уровня рассуждения.',
      levelUnknown:
        'Уровни этой модели пока неизвестны. Нажмите «Обновить», чтобы загрузить их.',
      checkedAtLaunch:
        'Агент подтверждает модель и выбор уровня при запуске. Недоступные значения останавливают запуск без подмены.'
    }
  }
}
