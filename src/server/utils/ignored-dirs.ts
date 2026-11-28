/** Directory names that no file list or watcher enters, with or without Git. */
export const IGNORED_DIR_NAMES: ReadonlySet<string> = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  '.venv',
  '.githuman',
  '.cache'
])
