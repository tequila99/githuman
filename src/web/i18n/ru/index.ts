import enUS from '../en-US'

// Keep existing messages available while Russian translations are added incrementally.
export default {
  ...enUS,
  wiki: {
    title: 'Вики',
    graph: {
      toggle: 'Граф',
      toggleCaption: 'Показать граф связей этой вики',
      index: 'Оглавление',
      isolated: 'Статьи без связей',
      fit: 'Показать весь граф',
      loading: 'Загрузка графа…',
      error: 'Граф не загрузился: {message}',
      refreshError: 'Граф не обновился: {message}',
      retry: 'Повторить',
      empty: 'В этой вики нет статей для показа.',
      filtered: 'Все статьи скрыты фильтрами.',
      legend: {
        entity: 'Сущность',
        concept: 'Понятие',
        index: 'Оглавление'
      }
    },
    view: 'Посмотреть',
    operations: 'Работа библиотекаря',
    chooseOperation: 'Выбор операции библиотекаря',
    operation: 'Операция',
    cancelNamed: 'Отменить: {name}',
    activity: {
      ingest: 'Библиотекарь: {name}',
      route: 'Библиотекарь: {name}',
      routing: 'Выбор вики: {name}',
      query: 'Поиск ответа: {name}',
      save_answer: 'Сохранение ответа: {name}',
      lint: 'Проверка вики: {name}'
    },
    started: {
      ingest: 'Библиотекарь обрабатывает заметку',
      route: 'Библиотекарь обрабатывает заметку',
      routing: 'Библиотекарь выбирает вики для заметки',
      query: 'Библиотекарь ищет ответ',
      save_answer: 'Библиотекарь сохраняет ответ',
      lint: 'Библиотекарь проверяет вики'
    },
    waiting: {
      awaiting_choice: 'Выберите библиотекаря, чтобы продолжить',
      awaiting_targets: 'Библиотекарь предложил вики. Подтвердите цели.',
      answer: 'Ответ готов'
    },
    answer: {
      notices: {
        completed: 'Ответ сохранён в вики',
        partial: 'Ответ сохранён не во все вики',
        failed: 'Не удалось сохранить ответ',
        interrupted: 'Сохранение ответа прервано',
        cancelled: 'Сохранение ответа отменено'
      }
    },
    choose: 'Выберите вики',
    empty: 'Вики пока нет. Создайте первую.',
    select: 'Вики',
    new: 'Новая вики',
    edit: 'Редактировать вики',
    editNamed: 'Редактировать вики {name}',
    deleteNamed: 'Удалить вики {name}',
    none: 'Вики пока нет',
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
    titlesFixed: 'Заголовок восстановлен из H1: {pages}.',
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
    lint: {
      start: 'Проверить вики (lint)',
      report: 'Последняя проверка',
      reportTitle: 'Последняя проверка',
      none: 'Для этой вики проверок ещё не было.',
      stale: 'Вики изменилась после этого отчёта. Запустите проверку снова.',
      kind: { structure: 'Проверка структуры', semantic: 'Полная проверка' },
      changed: 'Страницы изменены',
      unchanged: 'Страницы не менялись',
      semantic: {
        none: 'Библиотекарь не участвовал.',
        incomplete:
          'Библиотекарь не прислал отчёт. Показаны только факты, записанные сервером.',
        complete: 'Отчёт библиотекаря'
      },
      editsTitle: 'Правки, которые применил сервер',
      edits: {
        link_replaced: 'Ссылка перенаправлена',
        see_also_added: 'Добавлены ссылки в «См. также»',
        pages_merged: 'Страницы объединены',
        link_rewritten: 'Ссылки переписаны',
        title_restored: 'Заголовок восстановлен',
        index_rebuilt: 'Оглавление перестроено'
      },
      remaining: 'Оставшиеся находки',
      before: 'Находки до проверки',
      shown: 'Показано {shown} из {total}',
      more: 'Показать ещё',
      notices: {
        completed: 'Проверка вики завершена',
        failed: 'Не удалось проверить вики',
        interrupted: 'Проверка вики прервана',
        cancelled: 'Проверка вики отменена'
      }
    },

    folderIngest: {
      title: 'Внести папку в вики',
      wiki: 'Вики',
      saved:
        'Будут использованы сохранённые версии заметок в этой папке и её подпапках.',
      starting: 'Внести в вики {count} из {total} заметок',
      allPublished: 'Все заметки уже внесены в эту вики',
      empty: 'В папке нет заметок',
      finished:
        'Создано операций: {created}. Отклонено: {rejected}. Без подтверждения: {uncertain}.'
    },
    ingest: {
      needsDecision: 'Нужно ваше решение',
      cancelConfirm:
        'Отменить работу библиотекаря? До начала публикации черновик будет отброшен. Уже принятый пакет сервер доведёт до конца.',
      openReport: 'Открыть отчёт',
      reportExpired: 'Срок хранения отчёта истёк',
      noReport: 'Отчёта нет',
      notices: {
        completed: 'Библиотекарь завершил обработку заметки',
        partial: 'Библиотекарь обработал заметку частично',
        failed: 'Не удалось обработать заметку',
        interrupted: 'Обработка заметки прервана',
        cancelled: 'Обработка заметки отменена'
      },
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
        'Библиотекарь ответит на языке вики и честно укажет недостаток данных.',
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
      },
      notices: {
        completed: 'Вопрос завершён без ответа',
        partial: 'Вопрос завершён без ответа',
        failed: 'Не удалось получить ответ',
        interrupted: 'Вопрос прерван',
        cancelled: 'Вопрос отменён'
      }
    }
  },
  notes: {
    ...enUS.notes,
    confirmMove: 'Подтверждение переноса',
    moveNoteToRoot:
      'Вы действительно хотите перенести заметку «{path}» в корневую папку заметок?',
    moveFolderToRoot:
      'Вы действительно хотите перенести папку «{path}» в корневую папку заметок?',
    moveYes: 'Да',
    moveNo: 'Нет',
    move: 'Переместить',
    rename: 'Переименовать',
    delete: 'Удалить',
    root: 'Корень',
    newName: 'Новое имя',
    destinationFolder: 'Целевая папка',
    cancelRename: 'Отмена',
    confirmDeletion: 'Подтверждение удаления',
    chooseDestination: 'Выберите доступную целевую папку.',
    entryUnavailable: 'Элемент больше недоступен.',
    deleteFolderConfirm:
      'Удалить папку {path}? Файлы сохранятся в скрытом архиве.',
    deleteNonemptyFolderConfirm:
      'Папка {path} не пуста: заметок — {count}. Удалить её вместе с содержимым?',
    deleteFailed: 'Не удалось удалить элемент',
    moveFailed: 'Не удалось переместить элемент',
    noteMoved: 'Заметка перемещена или изменена. Попробуйте снова.',
    invalidName: 'Введите имя без слешей и точки в начале.',
    deleteNoteConfirm: 'Удалить заметку {path}?',
    copyNoteName: 'Скопировать имя заметки',
    copyNoteTitle: 'Скопировать заголовок заметки',
    addToWiki: 'Добавить в вики'
  },
  agent: {
    ...enUS.agent,
    ui: {
      chatClosed: 'Чат закрыт или закрывается.',
      conflict: 'Чат занят или недоступен. Дождитесь готовности чата.',
      busy: 'Агент отвечает. Дождитесь окончания хода.',
      handoff: 'Чат передан другому агенту.',
      reserved: 'Чат зарезервирован для передачи.',
      sending: 'Действие отправляется. Дождитесь подтверждения.',
      heading: 'Интерфейс от агента',
      closed: 'Интерфейс закрыт агентом',
      action: 'Действие: {name}',
      unavailable:
        'Действия доступны в свободном открытом чате без блокировки передачи.',
      stale:
        'Форма устарела или удалена. Проверьте текущую версию формы перед отправкой.',
      chip: 'Действие интерфейса: {id}',
      openUrl: 'Открыть этот адрес в новой вкладке?',
      confirm: 'Открыть',
      cancel: 'Отмена'
    },
    systemRequest: {
      heading: 'Запрос приложения',
      goToChat: 'Перейти',
      resolvedElsewhere: 'Уже решено в другом месте или запрос изменился.',
      stale: 'Варианты изменились. Выберите заново.',
      failed: 'Не удалось отправить ответ.',
      agent: 'Агент',
      agentText: 'Текст от агента',
      newWikiFromAgent: 'Новая вики от агента',
      pickAgent: 'Выберите агента.',
      pickWiki: 'Выберите хотя бы одну вики.',
      reject: 'Отклонить',
      cancel: 'Отменить',
      validator: { start: 'Запустить' },
      librarian: {
        info: 'Выберите библиотекаря для операции.',
        start: 'Запустить'
      },
      targets: {
        title: 'Библиотекарь предложил вики',
        wikis: 'Вики',
        confirm: 'Подтвердить',
        openNewWiki: 'Создать новую вики…'
      },
      answer: {
        title: 'Сохранить ответ в вики',
        wikis: 'Вики',
        save: 'Сохранить'
      },
      waitingToast: 'Чат «{name}» ждёт вашего ответа'
    },
    chats: {
      ...enUS.agent.chats,
      missing: 'Чат был закрыт, пока элемент добавлялся.',
      rename: 'Переименовать',
      renameTitle: 'Переименовать чат',
      renameSave: 'Сохранить',
      renameUnique: 'Это имя уже занято. Чат будет называться «{name}».',
      renameFailed: 'Не удалось переименовать чат',
      clear: 'Очистить',
      clearTitle: 'Очистить чат?',
      clearMessage:
        '«{name}» начнёт новый разговор с тем же агентом, моделью, уровнем рассуждения и задачей. Лента и контекст агента будут удалены.',
      clearFailed: 'Не удалось очистить чат'
    },
    tasks: {
      ...enUS.agent.tasks,
      renameTitle: 'Изменить заголовок чата?',
      renameMessage: 'Переименовать «{current}» в «{name}»?',
      renameFirst: 'У чата несколько задач. Заголовок берётся из первой.',
      renameYes: 'Переименовать',
      renameNo: 'Оставить',
      renameFailed: 'Не удалось переименовать чат'
    },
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
