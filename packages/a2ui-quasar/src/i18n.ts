// Host locale controls every package-owned label.
const LABELS = {
  en: {
    invalid: 'Check the value',
    close: 'Close',
    show: 'Show image',
    unsupported: 'Not supported',
    play: 'Play',
    pause: 'Pause',
    seek: 'Position',
    speed: 'Playback speed',
    volume: 'Volume',
    mute: 'Mute',
    load: 'Load'
  },
  ru: {
    invalid: 'Проверьте значение',
    close: 'Закрыть',
    show: 'Показать изображение',
    unsupported: 'Не поддерживается',
    play: 'Воспроизвести',
    pause: 'Пауза',
    seek: 'Позиция',
    speed: 'Скорость воспроизведения',
    volume: 'Громкость',
    mute: 'Выключить звук',
    load: 'Загрузить'
  }
}
export type A2uiLabels = (typeof LABELS)['en']
export function labels(locale?: 'ru' | 'en') {
  return LABELS[locale ?? 'en']
}
