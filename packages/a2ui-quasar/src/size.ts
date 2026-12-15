import type { A2uiHostOptions } from './types.ts'

// Separate the package defaults from spacing overrides supplied by the host.
export const SURFACE_SIZES = {
  md: {
    '--a2ui-body-size': '16px',
    '--a2ui-body-line': '24px',
    '--a2ui-caption-size': '12px',
    '--a2ui-caption-line': '20px',
    '--a2ui-field-size': '14px',
    '--a2ui-label-size': '16px',
    '--a2ui-button-size': '14px',
    '--a2ui-icon-size': '1em',
    '--a2ui-default-gap': '8px',
    '--a2ui-default-padding': '8px',
    '--a2ui-panel-padding': '16px',
    '--a2ui-image-icon': '32px',
    '--a2ui-image-avatar': '48px',
    '--a2ui-image-small': '160px',
    '--a2ui-image-medium': '320px',
    '--a2ui-image-large': '640px',
    '--a2ui-audio-ring': '56px'
  },
  sm: {
    '--a2ui-body-size': '14px',
    '--a2ui-body-line': '20px',
    '--a2ui-caption-size': '12px',
    '--a2ui-caption-line': '16px',
    '--a2ui-field-size': '14px',
    '--a2ui-label-size': '14px',
    '--a2ui-button-size': '12px',
    '--a2ui-icon-size': '18px',
    '--a2ui-default-gap': '6px',
    '--a2ui-default-padding': '6px',
    '--a2ui-panel-padding': '6px',
    '--a2ui-image-icon': '24px',
    '--a2ui-image-avatar': '36px',
    '--a2ui-image-small': '96px',
    '--a2ui-image-medium': '192px',
    '--a2ui-image-large': '360px',
    '--a2ui-audio-ring': '48px'
  }
}

export function surfaceClasses(options: A2uiHostOptions) {
  return {
    'a2ui-surface--sm': options.size === 'sm',
    'a2ui-surface--dense': Boolean(options.dense),
    'a2ui-surface--themed': Boolean(options.themed)
  }
}
