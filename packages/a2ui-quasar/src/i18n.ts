// Host locale controls every package-owned label.
const LABELS = {
  en: { close: 'Close', show: 'Show image', unsupported: 'Not supported' },
  ru: {
    close: 'Закрыть',
    show: 'Показать изображение',
    unsupported: 'Не поддерживается'
  }
}
export function labels(locale?: 'ru' | 'en') {
  return LABELS[locale ?? 'en']
}
