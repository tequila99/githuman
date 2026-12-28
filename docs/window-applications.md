# Window applications

The window panel uses a public TypeScript API for trusted modules in this application. It does not load external code.

Register an application through `useApplicationRegistry()` after Pinia is available. The panel reads its title, availability, badge and active state through reactive callbacks. `activate()` opens the application or restores its existing window. It can return a Promise; the panel prevents concurrent activation and displays errors.

```ts
import { useApplicationRegistry } from '@/stores/windows/application-registry'
import { useWindowStore } from '@/stores/windows/window-store'
import ClockWindow from './ClockWindow.vue'

const windows = useWindowStore()
const unregister = useApplicationRegistry().register({
  id: 'clock',
  component: ClockWindow,
  title: () => 'Clock',
  icon: 'schedule',
  availability: () => ({ enabled: true }),
  badge: () => null,
  active: () => windows.isActive('clock'),
  activate: () => windows.focus('clock')
})
```

`WindowHost` mounts registered components. The component uses `FloatingWindow` with a stable `windowId`, title, header slot and content slot. `useWindowGeometry(windowId)` supplies drag and resize behavior. `useWindowStore().ensure(windowId)` supplies the window state. Save changes with `remember()` after a resize or mode change. `FloatingWindow` accepts an optional `minimum` size for its resize handles.

An application can manage several windows with different IDs. Its own callbacks define the badge and activation policy. A dock-only widget can omit `component` and show a compact panel through its activation action. No changes to `WindowDock` or `window-store` are required.

Call the returned `unregister()` function when the module is removed. It removes the panel entry and its component and stops its persistence watcher. Close the application's windows before removal if their state must no longer be active.

## Application state

An optional `persistence` adapter has `version`, `serialize()` and `restore(saved, version)`. The registry stores its JSON data through `safeStorage`. The adapter must validate unknown data and migrate or reject older versions. Keep documents, rendered HTML, SVG, image bytes, functions and components out of saved state. Save source locators and view preferences instead.

Window geometry and panel preferences use a separate versioned store. Invalid preferences and unavailable browser storage do not prevent normal use. Browser origins separate instances on different ports.

## Built-in applications

Terminal sessions remain in `terminal-store`; the shared window store manages their window geometry. Reload reconnects to live server sessions. A server restart does not restart lost shell commands.

Preview tabs store file refs or chat/message locators. MD, Mermaid and image tabs share one window. Inactive tabs load or refresh when activated. Missing sources retain their tabs with an explanation. Diagram matching uses a content fingerprint, then its previous position; changing both order and content can select a different diagram at that position.

The file API accepts `strict=true` for previews. It returns 404 for missing files and keeps empty files distinct. Reads without this option keep the previous empty-content behavior used by diff views.

Project file links in assistant messages open in this window, independently of the agent. Relative paths start at the repository root; links in a file preview resolve from that file's directory and retain its ref. Absolute paths and local `file:///` URIs must be inside the repository. Same-origin URLs with an absolute repository path, and loopback URLs advertised by this server, resolve to the same files. Other origins remain ordinary web links. The renderer rewrites only recognized file links to the router's `/files/open` route, including its hash/history prefix. Ctrl/Cmd-click, middle click and Open in new tab therefore open a working app page. The stored Markdown is unchanged.

WORKTREE Markdown, PDF, passive raster images and UTF-8 text use the project-file API. Text links can select a `:line` or `:line:column`; encoded colons remain part of filenames. The column counts UTF-16 code units. The scroll to the line is a one-shot request: it is not saved, so a restored tab keeps the reader's own scroll position. Links with a query (`?`) and with invalid percent-encoding are rejected. Schemes such as `tel:` and `sms:` stay ordinary links, but `host:port` without a scheme is read as `file:line`. Markdown heading fragments retain their existing behavior. Preview buffers are limited to 2 MB for text, 10 MB for images and 100 MB for PDF (decimal MB). Unsupported formats and larger files download through a streaming attachment response. HTML and SVG are download-only. Download responses use `nosniff` and attachment disposition. The existing Markdown preview at other Git refs is unchanged; binary previews at those refs are explicitly unsupported.

The API reads regular files, including untracked and ignored files, only inside the real repository root. Symlinks outside it, traversal and directories are rejected. Metadata and content each validate the file independently; a text candidate up to the preview limit is read completely and must be valid UTF-8 without NUL. Content also enforces the preview limit while reading. A file can still change between these checks, and the client then replaces invalid bytes with U+FFFD. Local and paired-device access use the existing API access policy. Missing files show an error. Runtime File/Blob objects and object URLs are not saved in preferences, and closing tabs cancels pending reads and releases their resources.

The Subscription limits widget has no window: its activation opens a dialog. It is
enabled while an open agent reports limits. See [agent-limits.md](agent-limits.md).

## Module layout

Window modules are grouped by responsibility: `constants/windows`, `types/windows`, `stores/windows`, `composables/windows`, and `utils/windows`. The shared shell components live in `components/windows`. Terminal transport remains in `stores/terminal-store`; terminal and preview components retain their own directories. Tests mirror the source directories.

## Local files and PDF

The empty preview offers Open file; the header retains the action when tabs are open. The picker and file drop accept Markdown, browser-supported images and PDF. Every local file opens an active tab. Local File objects remain in browser memory, are never uploaded and are not saved in preferences. Reopen local files after a page reload. Image Blob URLs are revoked when their last tab closes.

PDF.js and its worker load only when a PDF tab is visible. One canvas renders the selected page; its bitmap is capped at four million pixels (about 16 MiB). This cap applies to the bitmap, not total document memory. Fonts, CMaps and image decoders are served locally on demand. Page changes cancel earlier renders and clean the previous page. Switching tabs, minimizing or closing destroys the PDF document and worker. Returning restores the selected page and scale. This viewer provides page navigation and zoom; text selection, forms and annotations are outside this implementation.

## Window commands and motion

`window-store` owns `toggleMode(id, mode)`, `minimize(id)` and `minimizeAll()`.
Modes are `normal`, `maximized`, `left` and `right`. Position and windowSize describe
normal geometry; special modes derive their rectangles from the current viewport.
Repeating a mode restores normal geometry. The legacy maximized accessor remains writable.
Dragging a half-screen window restores its normal size; resizing exits the half-screen mode.

`WindowHost` installs one Quasar `useKeyboardShortcut` listener on window in the capture phase.
Ctrl+Meta+ArrowLeft/Right/Up/Down selects halves, toggles maximization or minimizes the active window.
When no window is active, Ctrl+Meta+ArrowUp restores the last minimized open window
and focuses it without changing its mode or normal geometry.
Ctrl+Meta+KeyM minimizes every open window. The terminal application's optional `create()`
callback creates a session for Ctrl+Meta+KeyT. Letter codes work across keyboard layouts.
Ctrl+Shift+Backquote retains its terminal toggle action. Modal dialogs block all these commands.
On Linux and Windows, Meta is the Win/Super key; on macOS it is Command.

`FloatingWindow` animates opening, restoring, minimizing and closing through the application's
registered dock target. Layout changes use the same transition: one Web Animations API
transform of the visual copy, with `WINDOW_ANIMATION_DURATION_MS`. Motion from the dock
decelerates, motion to the dock accelerates, and the copy fades near the dock.
Visual copies are inert, have no IDs and copy canvas pixels and scroll positions explicitly.
The live content receives only the final size. New commands finish the preceding transition;
resize, teardown and hidden documents clean up pending motion. Reduced motion skips animation.
Restored windows do not animate on initial page load.

DOM references, visual copies and transition promises stay in memory. When releasing a Blob URL
on close, use `afterWindowTransition(id, release)` so the visual copy retains its source until
completion. PDF renderers and workers follow the live component's visibility lifecycle; the
visual copy owns canvas pixels and does not retain a worker or document.

Markdown links to GitHuman artifacts (`/#/artifacts?storeId=…&selectedId=…` or
`githuman://artifact/<storeId>/<artifactId>`) open in the existing preview window.
The preview stores the artifact identity, reads verified content through the artifact
API, and displays the Markdown body with the current title. Reopening the same
artifact activates its existing tab. Ctrl/Meta/Shift clicks retain browser behavior.
External web links are not fetched into the preview. Project Markdown, PDF and image
links continue to use the existing project-file preview and access checks.
