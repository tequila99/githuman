// This is just an example,
// so you can safely delete all default props below

export default {
  journal: {
    context: {
      prompt: 'Request',
      response: 'Agent response',
      model: 'Model',
      reasoning: 'Reasoning',
      session: 'Session',
      turn: 'Response ID',
      unknown: 'Not reported',
      noSession: 'No agent session',
      chatUnavailable: 'Chat is no longer available',
      noResponse: 'No response text was captured.',
      missing: 'Context was not saved for this entry.',
      truncated: 'Only the first 64 KiB of this text was saved.'
    },
    usage: {
      title: 'Usage',
      missing: 'No usage data for this response.',
      unknown: 'No data',
      byModel: 'Tokens by model',
      total: 'Tokens',
      input: 'Input',
      output: 'Output',
      thought: 'Reasoning',
      cachedRead: 'Cache read',
      cachedWrite: 'Cache write',
      model: 'Model {model}',
      cost: 'Equivalent cost at API prices',
      sessionCost: 'Session total at API prices',
      context: 'Context',
      contextValue: '{used} of {size} ({percent}%)'
    },
    project: {
      title: 'Journal',
      entry: 'Journal entry',
      noTask: 'No task',
      search: 'Search journal entries',
      empty: 'No journal entries match your search and filters.',
      agentName: 'Agent name',
      author: 'Author',
      authors: { user: 'User', agent: 'Agent', system: 'GitHuman' },
      updates: 'Journal changed. Refresh entries',
      optionsError: 'Agent and model lists did not load: {message}',
      invalidRange: 'Choose a valid date range with the start before the end.'
    },
    showData: 'Show event data',
    hideData: 'Hide event data',
    title: 'Journal',
    kind: 'Entry kind',
    entry: 'Decision, result or next step',
    append: 'Add entry',
    empty: 'No journal entries yet.',
    error: 'Journal request failed.',
    older: 'Earlier entries',
    refresh: 'Refresh',
    cancel: 'Cancel',
    correct: 'Correct',
    correcting: 'Correcting an earlier entry',
    correctsAt: 'Corrects the entry of {time}',
    correctsId: 'Corrects entry {id}',
    superseded: 'Corrected',
    bytes: '{bytes} of {max} bytes',
    tooLong: 'The entry is longer than 8 KiB in UTF-8.',
    actors: {
      server: 'GitHuman',
      agent: 'Agent',
      agentNamed: 'Agent {name}',
      local: 'You',
      device: 'Paired device'
    },
    events: {
      agent_event: 'Agent activity (details)',
      bus_message: 'Agent message sent:',
      turn_finished: 'Agent response finished.',
      turn_cancelled: 'Agent response cancelled.',
      turn_failed: 'Agent response failed.',
      handoff_completed: 'Task continued in a new chat:',
      handoff_failed: 'Handoff failed after it was recorded:'
    },
    kinds: {
      done: 'Done',
      decision: 'Decision',
      open: 'Open question',
      next: 'Next step',
      note: 'Note',
      system: 'System fact'
    }
  },
  handoff: {
    continue: 'Continue in a new chat',
    agent: 'Harness',
    name: 'New chat name',
    preview: 'Preview context',
    withoutPreview: 'Continue without preview',
    create: 'Transfer and continue',
    sourceHint:
      'The new agent receives the original request and recent session history, summarizes the current state, and continues automatically. Older entries remain available in the session journal. Your draft stays here; this chat becomes read-only until its successor is closed.',
    taskHint:
      'Start a new chat with this task, its journal, artifact references and a bounded repository snapshot. Review the context before creating the chat. No message is sent automatically.',
    readOnly:
      'This chat is read-only while {chat} is open. Closing that chat restores this one.',
    preparing: 'Preparing a handoff. New commands are temporarily disabled.',
    openTarget: 'Open successor',
    slotsFull:
      'Close one of the open chats, then select Create chat again. The preview is kept.',
    states: {
      preview: 'Preview',
      preparing: 'Starting the agent',
      ready: 'Ready',
      failed: 'Failed',
      interrupted: 'Interrupted'
    },
    initialContext:
      'The task handoff context will be attached to your first message.'
  },
  workspace: {
    selectLines: 'Select comment lines',
    extendSelection: 'Tap another line number to extend the selection',
    commentRange: 'Comment lines {start}–{end}',
    cancelSelection: 'Cancel',
    selectionChanged: 'The selected lines changed. Select them again.',
    list: 'Files',
    note: 'Note',
    file: 'File',
    back: 'Back to workspace',
    fullscreen: 'Fullscreen',
    exitFullscreen: 'Exit fullscreen',
    fullscreenFailed: 'Could not enter fullscreen'
  },
  artifacts: {
    export: {
      menu: 'Download artifact',
      original: 'Original Markdown file',
      history: 'Metadata and full history (JSON)'
    },
    addToAgent: 'Add artifact to agent chat',
    content: {
      loading: 'Reading the artifact…',
      failed: 'Could not read the artifact text',
      integrity: 'The stored artifact failed its integrity check',
      hint: 'The metadata and the history stay available. Retry or Refresh reads the text again; background updates do not.',
      foreign: 'The server answered with another type. Your input is kept.',
      retry: 'Retry',
      verifying: 'Checking the artifact text',
      blocked: 'Unavailable: the stored artifact failed its integrity check'
    },
    transition: {
      button: 'Status: {status}. Change status',
      menuTitle: 'Change status to',
      none: 'No status changes available',
      dialogTitle: 'Change status',
      question: 'Change “{title}” from {from} to {to}?',
      changes: 'Status changes',
      change: '{title}: {from} → {to}',
      loading: 'Loading consequences…',
      blocked: 'This change cannot start',
      blockedHint:
        'Resolve the active supplements first. This screen cannot choose their decisions.',
      template: 'Template (optional)',
      validatorFromTemplate:
        'The template sets the agent. Clear it to choose by hand.',
      validator: 'Validator',
      validatorHint:
        'The validator checks the change first. The status changes only after it passes.',
      validatorSelected: 'Validator: {name}',
      validatorChange: 'Change',
      validatorNone: 'No validator agent is available.',
      yes: 'Yes',
      no: 'No',
      refresh: 'Refresh consequences',
      refreshed: 'The artifacts changed, so the consequences were refreshed.',
      expired: 'This preview expired. Refresh the consequences.',
      startFailed: 'Could not start the change',
      stages: {
        preparing: 'Preparing',
        validating: 'Validating',
        applying: 'Applying',
        succeeded: 'Status changed',
        failed: 'Not changed',
        cancelled: 'Cancelled',
        interrupted: 'Interrupted'
      },
      progressLabel: 'Status change to {to}',
      readingProgress: 'Read {read} of {total} documents',
      cancel: 'Cancel',
      cancelRequested: 'Cancelling…',
      retry: 'Retry',
      dismiss: 'Dismiss',
      report: 'Open the validation report artifact',
      loadFailed: 'Could not load the status menu',
      loadingMenu: 'Loading status menu…',
      reload: 'Reload',
      result: 'Validation result',
      resultLoading: 'Loading the validation result…',
      resultFailed: 'Could not load the validation result',
      resultEmpty: 'The validator saved no findings.',
      reportText: 'Report text',
      reportTextFailed: 'Could not load the report text',
      findings: 'Findings',
      resolutions: 'Resolutions',
      close: 'Close'
    },
    validatorChoice: {
      title: 'Choose a validator',
      package: 'Package {id}, version {version}',
      requester: 'Requested by {name}',
      start: 'Start validation'
    },
    actions: {
      empty: 'No pending requests.',
      version: 'Version {version}',
      digest: 'Change digest',
      proposedBy: 'Proposed by',
      subjects: 'Command subjects',
      expectedVersions: 'Expected metadata versions',
      dispositions: 'Decisions for active supplements',
      verdict: 'Verdict',
      validator: 'Validator',
      queueUntil: 'until {time}',
      queueDocuments: '{count} artifact | {count} artifacts',
      applied:
        'Applied: the change was committed and this authorization is consumed.',
      confirmScope:
        'I reviewed this exact action, its affected artifacts and supplement decisions.',
      approve: 'Authorize this action',
      apply: 'Apply approved action',
      queueTitle: 'Artifact action requests',
      queueCount: '{count} pending',
      queueLoadFailed: 'Could not load action requests',
      queueRetry: 'Retry',
      queueClose: 'Close requests',
      back: 'Back to requests',
      sourceChat: 'Requested by chat',
      reason: 'Reason',
      timeLeft:
        'The request expires at {time}. The permission shares this deadline and is not extended.',
      expired: 'This request expired. Ask the agent for a new one.',
      changes: 'Artifacts that change: {count}',
      checkedOnly: 'Artifacts checked without a status change: {count}',
      relationChanges: 'Relationship lists replaced: {count}',
      details: 'Technical details',
      scopeFailed: 'Could not read the request',
      unavailable: 'This request is no longer available.',
      blocked: 'The server blocks this request: {problem}',
      granted:
        'Permission passed to the agent. The agent applies it in its own session. You can still revoke it while it exists.',
      grantedRefreshFailed:
        'The permission was granted, but the result could not be read back: {error}',
      revokedNote: 'Request rejected. No artifacts changed.',
      refreshScope: 'Refresh',
      reject: 'Reject',
      reportTitle: 'Validation report',
      noSession: 'Session {id}',
      selectRequest: 'Select a request to review its exact package.',
      emptyHint: 'Requests from agents appear here.',
      states: {
        prepared: 'Prepared',
        running: 'Running',
        pass: 'Pass',
        conflict: 'Conflict',
        incomplete: 'Incomplete',
        cancelled: 'Cancelled'
      },
      commands: {
        return_to_draft: 'Return to draft',
        reject: 'Reject',
        accept: 'Accept',
        archive: 'Archive',
        delete: 'Delete',
        restore: 'Restore to draft',
        update_relations: 'Update relationships'
      }
    },
    definitions: {
      task: 'Task',
      type: 'Artifact type',
      closed: 'Closed',
      inactive: 'Inactive',
      noMatches: 'No matching entries.',
      unavailable: 'This definition is unavailable. Its ID is preserved.'
    },
    types: {
      title: 'Artifact types',
      open: 'Manage artifact types',
      close: 'Close artifact types',
      search: 'Search types',
      newType: 'New type',
      empty: 'No types found.',
      loadMore: 'Load more',
      refresh: 'Refresh list',
      listFailed: 'Could not load the type list',
      back: 'Back to the type list',
      createTitle: 'New type',
      editTitle: 'Edit type',
      id: 'ID',
      idHint:
        'Lowercase letters, digits, "_" and "-"; starts with a letter. The ID cannot change after creation.',
      idInvalid:
        'Use lowercase letters, digits, "_" and "-", starting with a letter (up to 100 characters).',
      label: 'Name',
      labelEmpty: 'Enter a name.',
      labelTooLong: 'Use at most {max} characters.',
      active: 'Active',
      activeHint:
        'Inactive types stay on existing documents but are not offered for new ones.',
      genericActive: 'The default type always stays active.',
      create: 'Create',
      save: 'Save',
      idTaken:
        'The ID "{id}" is already in use. Change the ID. Your input is kept.',
      versionConflict:
        'Someone changed this type. Reload it to continue. Your input stays until you reload.',
      reload: 'Reload',
      network:
        'The server did not answer. The type may already be saved; Retry checks this first.',
      retry: 'Retry',
      staleRemote:
        'A newer version of this type exists. Saving now can fail with a conflict.',
      serverMessage: 'Server message: {message}',
      unsaved: {
        title: 'Discard changes?',
        message: 'The type form has changes that are not saved.',
        stay: 'Keep editing',
        discard: 'Discard'
      }
    },
    details: {
      metadata: 'Current metadata',
      currentTitle: 'Current title',
      tasks: 'Tasks',
      none: 'None',
      version: 'Metadata version',
      sourcePath: 'Original path (informational)',
      created: 'Created at',
      updated: 'Metadata updated at',
      bytes: 'Original size (bytes)',
      outgoing: 'Outgoing relationships',
      incoming: 'Incoming relationships',
      lineage: 'Revision ancestry',
      history: 'Metadata history',
      eventVersion: 'Version {version}',
      recordedMetadata: 'Recorded metadata',
      noHistory: 'No recorded metadata events.',
      stale: 'These details are out of date. Refresh before reading more.',
      kinds: {
        parent: 'Parent',
        replaces: 'Replaces',
        supplements: 'Supplements',
        references: 'References'
      },
      actions: { created: 'Created', metadata_updated: 'Metadata updated' }
    },
    title: 'Artifacts',
    activeStatuses: 'All except archived and deleted',
    allStatuses: 'All statuses',
    document: 'Artifact',
    search: 'Search artifacts',
    status: 'Status',
    type: 'Type ID',
    task: 'Task ID',
    tag: 'Tag',
    createdFrom: 'Created from',
    createdTo: 'Created to',
    group: 'Group loaded results',
    groupByTask: 'Group by task',
    typos: 'Include typo matches',
    refresh: 'Refresh',
    more: 'Load more',
    select: 'Select an artifact to read it.',
    empty: 'No matching artifacts.',
    agentCreates: 'Ask an agent to create an artifact.',
    currentMetadata: 'Current metadata.',
    identity: 'Artifact ID',
    store: 'Store ID',
    noTask: 'No task',
    fuzzyMatch: 'Typo match',
    stale: 'These results are out of date. Refresh the list.',
    partial: 'The search budget was reached. Some typo matches may be missing.',
    statuses: {
      draft: 'Draft',
      in_review: 'In review',
      accepted: 'Accepted',
      rejected: 'Rejected',
      superseded: 'Superseded',
      archived: 'Archived',
      deleted: 'Deleted'
    },
    groups: { none: 'No grouping', type: 'Type', task: 'Task' }
  },
  markdown: {
    unsupported: 'This text cannot be edited visually and is shown read-only.',
    insertLink: 'Insert link to a note or artifact',
    findLink: 'Find a note or artifact to link',
    noMatches: 'No matching notes or artifacts'
  },
  tasks: {
    title: 'Tasks',
    search: 'Search tasks',
    refresh: 'Refresh tasks',
    empty: 'No tasks.',
    more: 'Load more',
    new: 'New task',
    create: 'Create',
    cancel: 'Cancel',
    choose: 'Choose a task',
    loading: 'Loading the task…',
    titleField: 'Title',
    description: 'Description',
    addToAgent: 'Add task to agent chat',
    copyId: 'Copy task ID',
    idCopied: 'Task ID copied',
    reload: 'Reload',
    filter: { all: 'All', open: 'Open', closed: 'Closed' },
    state: { label: 'State', open: 'Open', closed: 'Closed' },
    transition: {
      button: 'Task state: {state}. Change state',
      menuTitle: 'Change state'
    },
    status: {
      saved: 'Saved',
      dirty: 'Unsaved changes',
      saving: 'Saving…',
      error: 'Not saved',
      conflict: 'Conflict',
      emptyTitle: 'Enter a title to save',
      conflictHint:
        'The task changed elsewhere. Reload to see the new version; your unsaved edits will be replaced.'
    },
    links: {
      title: 'External links',
      none: 'No links.',
      url: 'URL',
      label: 'Label',
      add: 'Add link',
      remove: 'Remove link'
    },
    artifacts: {
      title: 'Artifacts',
      tab: 'Artifacts',
      none: 'No artifacts are linked to this task.',
      count: 'Artifacts: {count}',
      add: 'Add artifact',
      remove: 'Unlink artifact',
      removeHint: 'Unlink from this task. The artifact itself is kept.',
      searchWithinTask: 'Search artifacts in this task',
      search: 'Search artifacts',
      noCandidates: 'No matching artifacts.',
      activeHint:
        'An accepted artifact needs a validated change set to change its tasks.',
      closedHint: 'A closed task cannot get new artifacts.'
    },
    close: {
      action: 'Close task',
      title: 'Close this task?',
      hint: 'A closed task cannot be reopened. Create a new task and link the artifacts to it if work continues.',
      required: 'Artifacts used only by this task — archive them first',
      requiredDone: 'All artifacts of this task are archived.',
      optional: 'Artifacts also used by other tasks',
      optionalHint: 'Archive these only if you want to.',
      confirm: 'Close task'
    }
  },
  notes: {
    deleteItemsConfirm:
      'Delete the selected items ({count})? Files will be kept in the archive.',
    deleteItemsContentsConfirm:
      'The selected folders contain {count} notes. Delete them with their contents?',
    moveItemsToRoot: 'Move the selected items ({count}) to the notes root?',
    confirmMove: 'Confirm move',
    moveNoteToRoot:
      'Do you really want to move the note “{path}” to the notes root folder?',
    moveFolderToRoot:
      'Do you really want to move the folder “{path}” to the notes root folder?',
    moveYes: 'Yes',
    moveNo: 'No',
    copyNoteName: 'Copy note name',
    copyNoteTitle: 'Copy note title',
    writerLockTitle: 'Recover notes storage?',
    writerLockWarning:
      'The notes lock file is empty, so its owner cannot be identified. Remove it only if no other instance is writing to this notes storage. Your pending operation will be retried.',
    writerLockPath: 'Lock file',
    writerLockConfirm: 'Remove lock',
    writerLockCancel: 'Cancel',
    writerLockRetryHint:
      'Close this dialog and select Retry to check the lock again.',

    externalAssets: {
      title: 'Download external attachments',
      empty: 'Document contains no external attachments',
      unknownSize: 'Size unknown',
      size: '{size} MB',
      occurrences: '{count} occurrences',
      limits:
        'Images: up to 10 MB. PDFs: up to 50 MB, or 100 MB with confirmation. Up to 200 MB per operation.',
      selectAll: 'Select all',
      selectNone: 'Deselect all',
      download: 'Download selected',
      close: 'Close',
      stop: 'Stop and keep completed downloads',
      restore: 'Restore external links',
      result: 'Replaced {count} links',
      largeWarning: 'This PDF exceeds 50 MB. Download it with a 100 MB limit?',
      confirmLarge: 'Download large PDF',
      skip: 'Skip',
      previewFailed:
        'Preview is unavailable. It loads again when you scroll back.',
      states: {
        pending: 'Ready',
        loading: 'Downloading…',
        confirmation: 'Confirmation required',
        stored: 'Downloaded',
        done: 'Link replaced',
        error: 'Failed',
        skipped: 'Skipped'
      },
      errors: {
        'operation-limit': 'The operation exceeds its 200 MB budget.',
        'file-too-large': 'The file exceeds its size limit.'
      }
    },
    delete: 'Delete',
    deleteFailed: 'Could not delete the entry',
    moveFailed: 'Could not move the entry',
    noteMoved: 'The note moved or changed. Try again.',
    parentFolder: 'Parent folder',
    noteNameHint:
      'Create in {folder}. Enter a file name; .md is added automatically.',
    folderNameHint: 'Create in {folder}. Enter a folder name without a path.',

    addToAgent: 'Add to agent',
    addToWiki: 'Add to wiki',
    back: 'Back',
    forward: 'Forward',
    absentNote: 'The file is missing. It may have been deleted or moved.',
    deletedNote: 'This note was deleted.',
    backlinks: 'Linked from',
    previousNote: 'This is the previous note',
    newIdentity: 'This is a new note',
    repairLinks: 'Retry link repairs',
    later: 'Later',
    selectedHidden: 'The selected note is hidden by the current filter.',

    movedFile: 'Moved file',
    confirmDeletion: 'Confirm deletion',
    moreIssues: 'More issues',
    move: 'Move',
    chooseDestination: 'Choose an available destination folder.',
    entryUnavailable: 'The entry is no longer available.',
    deleteFolderConfirm:
      'Delete folder {path}? Its files will be kept in a hidden archive.',
    deleteNonemptyFolderConfirm:
      'Folder {path} is not empty (one note). Delete it and its contents? | Folder {path} is not empty ({count} notes). Delete it and its contents?',
    deleteNoteConfirm: 'Delete note {path}?',
    destinationFolder: 'Destination folder',
    rename: 'Rename',
    cancelRename: 'Cancel',
    newName: 'New name',
    invalidName: 'Enter a name without slashes or a leading dot.',
    title: 'Notes',
    unsupported:
      'This note uses Markdown that is not supported by the visual editor. Edit the source to keep its content.',
    retryVisual: 'Open in the visual editor again',
    tags: 'Tags',
    properties: 'Properties',
    addProperty: 'Add property',
    propertyName: 'Property name',
    propertyType: 'Type',
    removeProperty: 'Remove property',
    removePropertyValue: 'Remove {value}',
    editProperty: 'Edit property',
    propertyEmpty: 'Empty',
    propertySource: 'Edit in Markdown source',
    propertyTypes: {
      text: 'Text',
      list: 'List',
      number: 'Number',
      boolean: 'Checkbox',
      date: 'Date'
    },
    done: 'Done',
    newNote: 'New note',
    defaultName: 'Untitled',
    copyName: '{name} copy',
    newFolder: 'New folder',
    root: 'Notes root',
    folderEmpty:
      'This folder is empty. Create a note or folder to get started.',
    search: 'Find a note',
    noMatches: 'No matching notes',
    empty: 'No notes yet. Create a note to get started.',
    choose: 'Choose a note or create a new one.',
    loading: 'Loading…',
    findLink: 'Find a note to link',
    insertLink: 'Link to note',
    view: 'View',
    visual: 'Edit',
    source: 'Markdown source',
    retry: 'Retry',
    loadDisk: 'Load disk version',
    saveCopy: 'Save draft as a new note',
    compare: 'Compare versions',
    draft: 'Your draft',
    disk: 'On disk',
    missing: 'The disk version is unavailable.',
    pathHint: 'Path relative to notes, for example: plans/next.md',
    discard: 'Discard your draft and load the current file from disk?',
    unsaved: {
      title: 'The note is not saved',
      message: 'The changes in "{path}" could not be saved.',
      keepHint:
        'Keep the draft to continue with other work. The draft stays in this tab until you save it or close the tab.',
      stay: 'Stay',
      discard: 'Discard changes',
      keep: 'Keep draft and leave'
    },
    status: {
      saved: 'Saved',
      dirty: 'Unsaved changes',
      saving: 'Saving…',
      error: 'Save failed',
      conflict: 'Conflict'
    }
  },
  windows: {
    downloadFile: 'Download file',
    fileDownloading: 'Download started.',
    fileLinkFailed:
      'Cannot open this link. Choose a file inside the current repository.',
    panel: 'Window panel',
    newTerminalShortcut: 'New terminal tab: Ctrl+Win+T',
    layoutShortcuts: 'Window layout: Ctrl+Win+← / → / ↑ / ↓',
    minimizeAllShortcut: 'Minimize all: Ctrl+Win+M',
    movePanel: 'Move window panel',
    preview: 'Preview',
    minimize: 'Minimize window',
    closeAll: 'Close all previews',
    closeTab: 'Close preview',
    closeAllTitle: 'Close all previews?',
    closeAllMessage: 'Are you sure you want to close all preview tabs?',
    closeTitle: 'Close this preview?',
    closeMessage: 'Are you sure you want to close this preview tab?',
    cancel: 'Cancel',
    empty: 'Open a Markdown file, image or PDF.',
    openFile: 'Open file',
    dropFiles: 'Drop Markdown, images or PDF files here',
    unsupportedFile:
      'Unsupported file: {name}. Choose Markdown, an image or PDF.',
    imageFailed:
      'Could not display this image. Choose a browser-supported image format.',
    pdfPrevious: 'Previous page',
    pdfNext: 'Next page',
    pdfPage: 'Page {page}',
    retry: 'Retry',
    zoomIn: 'Zoom in',
    zoomOut: 'Zoom out',
    diagram: 'diagram',
    missing: {
      file: 'The file was deleted or moved.',
      message: 'The original message is no longer available.',
      attachment: 'The attachment is no longer available.',
      diagram: 'The diagram is no longer available.',
      binary: 'This file cannot be previewed.',
      answer: 'This wiki answer has expired. Ask again to save it.'
    }
  },
  terminal: {
    empty: 'No terminal sessions. Use + to create one.',
    keys: {
      title: 'Terminal keys',
      escape: 'Escape',
      tab: 'Tab',
      up: 'Arrow up',
      down: 'Arrow down',
      left: 'Arrow left',
      right: 'Arrow right'
    },
    maximize: 'Maximize',
    restore: 'Restore window',
    menu: 'Terminal menu',
    closeAll: 'Close all terminals',
    closeAllTitle: 'Close all terminals?',
    closeAllMessage:
      'All terminal sessions and their running processes will be stopped.',
    title: 'Terminal',
    command: 'Command (limited mode)',
    send: 'Send command',
    closeTab: 'Close terminal',
    add: 'New terminal',
    closeTitle: 'Close this terminal?',
    closeMessage: 'The shell and its running commands will be stopped.',
    cancel: 'Cancel',
    minimize: 'Minimize terminal',
    originalColors: 'Use original colors (disable minimum contrast)',
    unavailable: 'Terminal connection is unavailable.',
    reconnecting:
      'Reconnecting… Input is disabled until the connection returns.',
    limited:
      'Limited mode: interactive programs are unavailable. Enter commands in the field below; Ctrl+C interrupts, Ctrl+D closes the shell.'
  },
  failed: 'Action failed',
  success: 'Action was successful',

  wiki: {
    title: 'Wiki',
    graph: {
      toggle: 'Graph',
      toggleCaption: 'Show the link graph of this wiki',
      index: 'Index',
      isolated: 'Pages without links',
      fit: 'Show the whole graph',
      zoomOut: 'Zoom out',
      zoomIn: 'Zoom in',
      zoom: 'Zoom',
      zoomReset: 'Reset the zoom to 100%',
      loading: 'Loading the graph…',
      error: 'The graph did not load: {message}',
      refreshError: 'The graph did not refresh: {message}',
      retry: 'Retry',
      empty: 'This wiki has no pages to show.',
      filtered: 'Every page is hidden by the filters.',
      legend: {
        entity: 'Entity',
        concept: 'Concept',
        index: 'Index'
      }
    },
    view: 'View',
    operations: 'Librarian work',
    librariansOf: 'Librarian work: {name}',
    chooseOperation: 'Choose a librarian operation',
    operation: 'Operation',
    cancelNamed: 'Cancel: {name}',
    activity: {
      ingest: 'Librarian: {name}',
      route: 'Librarian: {name}',
      routing: 'Choosing wikis: {name}',
      query: 'Answering: {name}',
      save_answer: 'Saving the answer: {name}',
      lint: 'Checking the wiki: {name}'
    },
    started: {
      ingest: 'The librarian is processing the note',
      route: 'The librarian is processing the note',
      routing: 'The librarian is choosing wikis for the note',
      query: 'The librarian is looking for the answer',
      save_answer: 'The librarian is saving the answer',
      lint: 'The librarian is checking the wiki'
    },
    waiting: {
      awaiting_choice: 'Choose a librarian to continue',
      awaiting_targets: 'The librarian proposed wikis. Confirm the targets.',
      answer: 'The answer is ready'
    },
    answer: {
      notices: {
        completed: 'The answer is saved to the wiki',
        partial: 'The answer is saved to some of the wikis',
        failed: 'Could not save the answer',
        interrupted: 'Saving the answer was interrupted',
        cancelled: 'Saving the answer was cancelled'
      }
    },
    choose: 'Choose a wiki',
    empty: 'No wikis yet. Create the first one.',
    select: 'Wiki',
    new: 'New wiki',
    edit: 'Edit wiki',
    editNamed: 'Edit wiki {name}',
    deleteNamed: 'Delete wiki {name}',
    none: 'No wikis yet',
    settings: 'Wiki settings',
    check: 'Check structure',
    root: 'Wiki root: {path}',
    name: 'Name',
    description: 'Description',
    language: 'Language',
    languages: { en: 'English', ru: 'Russian' },
    languageFixed: 'The language cannot change after creation.',
    instructions: 'Librarian instructions',
    newPageLimit: 'New pages per operation',
    save: 'Save',
    saved: 'Wiki settings saved',
    delete: 'Delete wiki',
    deleteTitle: 'Delete wiki “{name}”',
    deleteHint:
      'This removes the directory {dir} with every page and snapshot. Type the wiki name to confirm.',
    deleteConfirm: 'Wiki name',
    deleted: 'Wiki deleted',
    search: 'Search pages',
    scope: { wiki: 'This wiki', all: 'All wikis' },
    noResults: 'Nothing found.',
    clearSearch: 'Clear search',
    pages: 'Pages',
    noPages: 'No pages yet.',
    system: 'System pages',
    invalid: 'Invalid page',
    types: {
      source: 'Sources',
      concept: 'Concepts',
      entity: 'Entities',
      synthesis: 'Syntheses',
      answer: 'Answers'
    },
    type: {
      source: 'source',
      concept: 'concept',
      entity: 'entity',
      synthesis: 'synthesis',
      answer: 'answer'
    },
    noPage: 'Choose a page',
    pageMissing: 'This page does not exist in the wiki.',
    invalidBanner:
      'The frontmatter of this page is invalid. The page is not in search or in the index.',
    created: 'Created',
    updated: 'Updated',
    tags: 'Tags',
    sources: 'Sources',
    sourceMissing: 'missing',
    backlinks: 'Linked from',
    noBacklinks: 'No pages link here.',
    snapshotMissingNote: 'The note of this snapshot no longer exists.',
    snapshotChanged: 'The snapshot was changed outside the application.',
    checkTitle: 'Structure check',
    checkClean: 'No structural problems found.',
    indexRebuilt: 'The index was rebuilt.',
    titlesFixed: 'Title restored from H1: {pages}.',
    findings: {
      invalid_page: 'Invalid page',
      broken_link: 'Broken link',
      orphan: 'Orphan page',
      missing_provenance: 'No sources',
      invalid_provenance: 'Invalid source',
      raw_integrity: 'Changed snapshot',
      date_order: 'Wrong dates',
      merge_candidate: 'Merge candidate'
    },
    severity: { error: 'Error', warning: 'Warning' },
    lint: {
      start: 'Lint the wiki',
      report: 'Last check report',
      reportTitle: 'Last check report',
      none: 'No check has run for this wiki yet.',
      stale: 'The wiki changed after this report. Run the check again.',
      kind: { structure: 'Structure check', semantic: 'Full lint' },
      changed: 'Pages changed',
      unchanged: 'No page changed',
      semantic: {
        none: 'No librarian took part.',
        incomplete:
          'The librarian sent no report. Only the facts that the server recorded are shown.',
        complete: 'Librarian report'
      },
      editsTitle: 'Edits that the server applied',
      edits: {
        link_replaced: 'Link retargeted',
        see_also_added: 'See Also links added',
        pages_merged: 'Pages merged',
        link_rewritten: 'Links rewritten',
        title_restored: 'Title restored',
        index_rebuilt: 'Index rebuilt'
      },
      remaining: 'Findings that remain',
      before: 'Findings before',
      shown: 'Showing {shown} of {total}',
      more: 'Show more',
      notices: {
        completed: 'The lint finished',
        failed: 'The lint failed',
        interrupted: 'The lint was interrupted',
        cancelled: 'The lint was cancelled'
      }
    },

    folderIngest: {
      title: 'Add folder to wiki',
      wiki: 'Wiki',
      saved:
        'Saved versions of notes in this folder and its subfolders will be used.',
      planned: 'Notes to add to the wiki: {count} of {total}.',
      truncated:
        'One run adds at most {max} notes. Run the action for this folder again to add the rest.',
      confirm: 'Add ({count})',
      progress: 'Sent {sent} of {count}',
      allPublished: 'All notes are already in this wiki',
      empty: 'This folder contains no notes',
      finished:
        'Operations created: {created}. Rejected: {rejected}. Unconfirmed: {uncertain}.'
    },
    ingest: {
      needsDecision: 'Your decision is needed',
      cancelConfirm:
        'Cancel the work of the librarian? Drafts will be discarded before publication. The server will finish any package already accepted for publication.',
      openReport: 'Open report',
      reportExpired: 'The report has expired',
      noReport: 'No report is available',
      notices: {
        completed: 'The librarian finished processing the note',
        partial: 'The librarian processed the note partially',
        failed: 'The note could not be processed',
        interrupted: 'Note processing was interrupted',
        cancelled: 'Note processing was cancelled'
      },
      title: 'Add note to wiki',
      start: 'Start ingest',
      targets: 'Target wikis',
      auto: 'Let the librarian choose',
      autoHint:
        'The librarian reads the note and proposes wikis. You confirm the targets before anything is published.',
      librarian: 'Librarian',
      chooseLibrarian: 'Choose a librarian',
      confirmTargets: 'Confirm targets',
      proposed: 'Proposed targets',
      newWiki: 'Create a new wiki',
      progress: 'Ingest progress',
      transcript: 'Librarian progress',
      report: 'Report',
      done: 'The note was added to the wiki.',
      failedNotice: 'The wiki ingest did not finish.',
      cancel: 'Cancel operation',
      close: 'Close',
      noTargets: 'Choose at least one wiki.',
      states: {
        awaiting_choice: 'Waiting for the librarian choice',
        awaiting_targets: 'Waiting for target confirmation',
        queued: 'Queued',
        running: 'Running',
        completed: 'Completed',
        failed: 'Failed',
        cancelled: 'Cancelled',
        interrupted: 'Interrupted'
      },
      targetStates: {
        pending: 'Pending',
        running: 'Running',
        committed: 'Published',
        skipped: 'Already ingested',
        failed: 'Failed',
        cancelled: 'Cancelled',
        recovery_required: 'Repair required'
      }
    },
    query: {
      title: 'Ask the wiki',
      question: 'Question',
      questionHint:
        'The librarian answers in the language of the wiki and states missing data.',
      scope: 'Wikis',
      scopeHint: 'Nothing selected means every active wiki at the start.',
      ask: 'Ask',
      working: 'The librarian is reading the wikis…',
      cancel: 'Cancel query',
      close: 'Close',
      save: 'Save answer',
      saving: 'Saving the answer',
      saveTargets: 'Save the answer to wikis',
      inPreview: 'The answer is open in the preview window.',
      expires: 'The answer can be saved until {at}.',
      expired: 'This answer has expired. Ask again to save it.',
      states: {
        awaiting_choice: 'Waiting for the librarian choice',
        queued: 'Queued',
        running: 'The librarian is working',
        completed: 'Answer ready',
        failed: 'Query failed',
        cancelled: 'Query cancelled',
        interrupted: 'Query interrupted'
      },
      notices: {
        completed: 'The query ended without an answer',
        partial: 'The query ended without an answer',
        failed: 'The query failed',
        interrupted: 'The query was interrupted',
        cancelled: 'The query was cancelled'
      }
    }
  },

  common: {
    close: 'Close',
    create: 'Create',
    cancel: 'Cancel',
    copyPath: 'Copy file path',
    filters: {
      title: 'Filters',
      reset: 'Reset filters',
      done: 'Done',
      close: 'Close',
      tags: 'Tags',
      tagMode: 'Match tags',
      allTags: 'All tags',
      anyTag: 'Any tag',
      noTags: 'No tags yet.'
    }
  },

  app: {
    title: 'GitHuman'
  },
  nav: {
    agent: 'Agent chat',
    menu: 'Toggle menu',
    artifactActions: 'Artifact action requests',
    changes: 'Changes',
    files: 'Files',
    reviews: 'Reviews'
  },
  theme: {
    switchToLight: 'Light theme',
    switchToDark: 'Dark theme'
  },
  access: {
    title: 'Access from the local network',
    noAccess: 'This device has no access to GitHuman on this computer.',
    nameLabel: 'Device name (optional)',
    request: 'Request access',
    pending:
      'Approve this device on the computer, in a GitHuman tab opened on localhost. Check that the code there is the same:',
    expiresIn: 'The request expires in {time}.',
    ended:
      'The request was rejected or expired. Keep a GitHuman tab open on localhost on the computer, then request access again.',
    unavailable: 'The server is not available.',
    retry: 'Retry',
    requestFailed: 'Could not request access',
    httpWarning:
      'The connection uses plain HTTP. Use it only in a network that you trust.'
  },
  devices: {
    menu: 'Devices',
    title: 'Devices',
    connect: 'Connect a device',
    connectHint:
      'Open this address on the device, or scan the code. The server must listen on the network: githuman serve --host 0.0.0.0',
    noAddresses: 'This computer has no network address.',
    address: 'Network address',
    trusted: 'Trusted devices',
    none: 'No trusted devices.',
    lastSeen: 'Last activity {time}, {address}',
    rename: 'Rename',
    renameTitle: 'Rename device',
    revoke: 'Revoke access',
    revokeTitle: 'Revoke access?',
    revokeMessage:
      '{name} loses access at once. Its open terminal and chats close.',
    cancel: 'Cancel',
    save: 'Save',
    actionFailed: 'Could not change the device',
    request: {
      title: 'A device requests access',
      from: '{name} — {address}, opened as {host}',
      code: 'Code shown on the device',
      expiresIn: 'Expires in {time}',
      expired: 'The request has expired.',
      warning:
        'A trusted device can use the terminal and the agents of this computer. The connection uses plain HTTP.',
      approve: 'Approve',
      reject: 'Reject',
      failed: 'Could not answer the request',
      postponed: 'The request from {name} waits for an answer.',
      answer: 'Answer'
    }
  },
  changes: {
    listMode: {
      tree: 'Tree view',
      folder: 'Folder {path}'
    },
    staged: 'Staged',
    unstaged: 'Unstaged',
    filterPlaceholder: 'Filter files...',
    emptyFileList: 'No changed files',
    emptyDiffPanel: 'No changes to display',
    filesChanged: '{count} file | {count} files',
    additions: 'additions',
    deletions: 'deletions',
    added: 'added',
    modified: 'modified',
    deletedPlural: 'deleted',
    renamed: 'renamed',
    expandAll: 'Expand all',
    expandAllHint:
      'Double-click to expand all files. Keyboard: Enter or Space.',
    collapseAllHint:
      'Double-click to collapse all files. Keyboard: Enter or Space.',
    collapseAll: 'Collapse all',
    binaryFile: 'Binary file not shown',
    fullFileDeleted: 'The file no longer exists on disk',
    fullFileLoadError: 'Could not read the file from disk',
    noTextChanges: 'No text changes',
    hunksLoading: 'Loading the changes of this file',
    hunksLoadError: 'Could not load the changes of this file',
    showFullFile: 'Show full file',
    fileActions: 'File actions',
    previewMarkdown: 'Preview markdown',
    closePreview: 'Close preview',
    previewBinary: 'This file cannot be previewed.',
    wrapLines: 'Wrap long lines',
    loadError: 'Could not load changes',
    retry: 'Retry',
    fileStatus: {
      added: 'Added',
      modified: 'Modified',
      deleted: 'Deleted',
      renamed: 'Renamed'
    },
    actions: {
      stage: 'Stage file',
      unstage: 'Unstage file',
      discard: 'Discard changes',
      stageUnresolvedTitle: 'Unresolved comments',
      stageUnresolvedMessage:
        '{path} has {count} unresolved comment(s) in the active review. Stage it anyway?',
      stageUnresolvedOk: 'Stage anyway',
      discardConfirmTitle: 'Discard changes?',
      discardConfirmMessage:
        'This will permanently discard changes to "{path}". This cannot be undone.',
      discardConfirmOk: 'Discard',
      discardConfirmCancel: 'Cancel',
      stageError: 'Failed to stage file',
      unstageError: 'Failed to unstage file',
      discardError: 'Failed to discard changes'
    }
  },
  browse: {
    toggle: 'Browse full codebase',
    locked: 'Always on: this directory has no Git repository.',
    gitUnavailable:
      'Git is not available, so the directory is shown without a repository. See the server log.',
    allFiles: 'All files',
    searchPlaceholder: 'Search files...',
    noFiles: 'No files to display',
    treeLoadError: 'Could not load the file tree',
    noMatchingFiles: 'No matching files',
    selectFile: 'Select a file to view its contents'
  },
  reviews: {
    startReview: 'New review',
    status: {
      in_progress: 'In progress',
      approved: 'Approved',
      changes_requested: 'Changes requested'
    },
    confirmStatusChange: {
      title: 'Change review status?',
      message: 'Do you really want to change the review status to "{status}"?',
      ok: 'Change',
      cancel: 'Cancel'
    },
    list: {
      unnamed: 'Unnamed review',
      unknownBranch: 'Unknown branch',
      empty: 'No reviews yet on this branch.',
      emptyAction: 'Go to Changes to start one'
    },
    filters: {
      searchPlaceholder: 'Search by name...',
      from: 'From',
      to: 'To',
      files: 'Files',
      filesHint: 'Type a file path and press Enter'
    },
    create: {
      title: 'New review',
      nameLabel: 'Name (optional)',
      nameHint: 'Auto-generated from the source and current time if left blank',
      submit: 'Create'
    },
    detail: {
      notFound: 'Review not found',
      back: 'Back to reviews',
      noComments: 'No commented files in this review yet',
      download: 'Download review',
      downloadError: 'Failed to download review'
    },
    comments: {
      count: '{count} comments',
      line: 'Line {line}',
      lineRange: 'Lines {start}-{end}',
      placeholder: 'Leave a comment...',
      submit: 'Comment',
      save: 'Save',
      cancel: 'Cancel',
      edit: 'Edit',
      delete: 'Delete',
      deleteConfirmTitle: 'Delete comment?',
      deleteConfirmMessage:
        'This will permanently delete this comment. This cannot be undone.',
      deleteConfirmOk: 'Delete',
      deleteConfirmCancel: 'Cancel',
      resolve: 'Resolve',
      unresolve: 'Unresolve',
      resolved: 'Resolved',
      error: 'Failed to save comment'
    }
  },
  toolContent: {
    result: 'Result',
    arguments: 'Arguments',
    formatted: 'Formatted',
    structured: 'Structured result',
    block: 'Content {index}',
    event: 'Event',
    source: 'Original output',
    text: 'Text',
    wrap: 'Wrap lines',
    copy: 'Copy full content',
    body: 'Tool content',
    more: 'Show more',
    previewLimited:
      'Showing a preview. Copy includes the full selected content.',
    formatLimited:
      'This content exceeds the formatting limit. Showing plain text.',
    truncated:
      'This output was truncated before display. Missing data cannot be expanded.'
  },
  agentLimits: {
    title: 'Subscription limits',
    none: 'Subscription limits: no open agent reports them',
    loading: 'Checking…',
    unavailable: 'No information',
    reached: 'Limit reached',
    window: 'Limit window {number}',
    session: 'Session',
    week: 'Week',
    month: 'Month',
    hours: '{count} h window',
    minutes: '{count} min window',
    used: '{percent}% used',
    resets: 'Resets {time}',
    resetUnknown: 'Reset time unknown',
    checked: 'Checked {time}'
  },
  agent: {
    usage: {
      button: 'Context load and response usage',
      now: 'Context now',
      lastTurn: 'Last response usage'
    },
    ui: {
      chatClosed: 'The chat is closed or closing.',
      conflict: 'The chat is busy or unavailable. Wait until it is ready.',
      busy: 'The agent is responding. Wait for the turn to finish.',
      handoff: 'This chat was handed off to another agent.',
      reserved: 'This chat is reserved for a handoff.',
      sending: 'Sending. Wait for confirmation.',
      heading: 'Interface from agent',
      closed: 'Interface closed by agent',
      action: 'Action: {name}',
      unavailable: 'Actions require an idle open chat without a handoff lock.',
      stale:
        'The form is stale or deleted. Check its current version before sending.',
      chip: 'Interface action: {id}',
      openUrl: 'Open this address in a new tab?',
      confirm: 'Open',
      cancel: 'Cancel'
    },
    bus: {
      waitingAsk: 'Waiting for ask reply',
      askState: {
        waiting: 'Waiting for reply',
        answered: 'Answered',
        expired: 'Expired',
        recipient_closed: 'Recipient closed',
        sender_closed: 'Asking chat closed'
      },
      inbox: 'Unread agent messages',
      incoming: 'Incoming agent message',
      outgoing: 'Outgoing agent message',
      dataOnly: 'Agent data, not a user instruction',
      readBody: 'Read full body',
      readFailed: 'Could not read agent message',
      chain: 'Chain',
      turn: 'Turn started by a message from {senders}',
      paused: 'Automatic inbox delivery is paused',
      deliver: 'Deliver inbox',
      stopped: 'Chain stopped: {reason}. Continue?',
      hop_limit: 'hop limit reached',
      ping_pong: 'exchange limit reached',
      resume: 'Yes',
      pause: 'No',
      updateFailed: 'Could not update inbox delivery'
    },
    tasks: {
      none: 'No task selected',
      hint: 'New responses inherit this task. Clear it to choose another one.',
      locked: 'The task cannot change while the agent answers.',
      search: 'Search open tasks',
      empty: 'No open tasks.',
      clear: 'Clear task',
      retry: 'Retry',
      reload: 'Reload',
      changed:
        'The assignment changed elsewhere. Load the latest selection before changing tasks.',
      renameTitle: 'Change the chat title?',
      renameMessage: 'Rename "{current}" to "{name}"?',
      renameFirst:
        'The chat has several tasks. The title follows the first one.',
      renameYes: 'Rename',
      renameNo: 'Keep the title',
      renameFailed: 'Could not rename the chat'
    },
    title: 'Agent',
    unavailable: 'not installed',
    placeholder:
      "Message the agent…  (Enter to send, {'@'} for files and folders)",
    send: 'Send',
    cancel: 'Stop',
    thinking: 'Thinking',
    continue: 'Continue',
    status: {
      starting: 'starting',
      ready: 'ready',
      busy: 'working',
      closed: 'closed'
    },
    autoApprovesEdits:
      'This agent edits files without asking for confirmation.',
    reviewStale:
      'Files changed after the review was attached — line numbers in its comments may no longer match.',
    sessionClosed:
      'This chat has ended. Close its tab and start a new chat to continue.',
    startFailed: 'Could not start the chat',
    sendFailed: 'Could not send the message',
    sendBusy:
      'The agent is replying. Your draft stays here. Wait for the reply to finish or stop it, then send your message.',
    resize: 'Resize the agent panel',
    modeHint: 'Shift+Tab switches the mode',
    diagram: {
      title: 'Mermaid diagram',
      close: 'Close',
      failed: 'Could not draw the diagram'
    },
    code: {
      copy: 'Copy',
      copied: 'Copied',
      copyFailed: 'Could not copy to the clipboard'
    },
    config: {
      failed: 'Could not change "{name}"',
      noMatch: 'No matches',
      filter: 'Filter',
      subscriptionOnly: 'Subscription models only',
      more: 'More settings'
    },
    attach: {
      menu: 'Add',
      uploadFile: 'Upload file',
      mentionFile: 'Mention a file or folder',
      download: 'Download',
      downloadTitle: 'Download this file?',
      downloadMessage: '"{name}" will be saved to your computer.',
      tooLarge: '"{name}" is larger than {mb} MB',
      readFailed: 'Could not read the file'
    },
    voice: {
      hold: 'Hold to talk',
      privacy: "The browser's speech service processes the audio.",
      screenReader:
        'Hold Space or Enter to talk. In screen reader browse mode, activate once to start and once to stop.',
      listening: 'Listening',
      finishing: 'Finishing voice input',
      shortcut: 'Hold Win+Alt+Space for voice input',
      inserted: 'Inserted: {text}',
      busy: 'Voice input is busy. Try again in a moment.',
      language: 'Voice input language: {name}',
      error: {
        'not-allowed':
          'Microphone access is blocked. Allow it in the browser and hold the button again.',
        'service-not-allowed':
          'The browser does not allow speech recognition here.',
        'audio-capture': 'No microphone was found.',
        network: "The browser's speech service is not available.",
        'language-not-supported':
          'The speech service does not support this language.',
        other: 'Voice input failed.'
      }
    },
    commands: {
      list: 'Slash commands'
    },
    mention: {
      list: 'Files and folders',
      noFiles: 'No matching files or folders',
      remove: 'Remove {name}'
    },
    permission: {
      title: 'Permission requested',
      cancel: 'Cancel',
      showChanges: 'Show changes'
    },
    autoApprove: {
      tooltipOff: 'Approve the agent’s requests automatically',
      tooltipOn: 'Approving automatically — click to ask again',
      confirmTitle: 'Stop asking for confirmation?',
      confirmMessage:
        'The agent will edit files and run commands in this repository without waiting for your answer. Instructions hidden in the code or diff it reads can steer it. Only do this for work you are ready to review and revert.',
      confirmOk: 'Approve automatically',
      banner: 'This chat approves every request without asking.',
      turnOff: 'Ask again',
      approved: 'Approved automatically: {title}',
      failed: 'Could not change the confirmation setting'
    },
    emptyState: {
      title: 'Add a new chat with an agent',
      hint: 'Attach a diff, a file or a review and ask the agent to act on it.',
      add: 'Add chat'
    },
    templates: {
      defaultValidator: 'Default validator',
      defaultLibrarian: 'Default librarian',
      createTitle: 'New template',
      editTitle: 'Edit template',
      name: 'Template name',
      model: 'Model',
      noModels: 'No models yet. Press Refresh to read them from the agent.',
      loadModels: 'Refresh models',
      loadingModels: 'Reading models from the agent…',
      loadModelsHint:
        'Starts the agent for a moment and reads its models and levels.',
      notListed: '{value} (not listed by the agent)',
      level: 'Reasoning level',
      levelUnknown:
        'The levels of this model are not known yet. Press Refresh to read them.',
      noLevel: 'No level',
      levelNone: 'This model starts without a reasoning level.',
      checkedAtLaunch:
        'The agent confirms the model and its level selection at launch. A launch with a value that is gone is stopped; nothing is replaced.',
      save: 'Save',
      create: 'New template',
      edit: 'Edit template',
      editNamed: 'Edit template {name}',
      delete: 'Delete template',
      menuTitle: 'Templates',
      deleteNamed: 'Delete template {name}',
      deleteFailed: 'Could not delete the template',
      deleteDefaultTitle: 'Delete the default validator?',
      deleteDefaultMessage:
        'This template is the default validator. Choose a replacement, continue without a default validator, or cancel.',
      noReplacement: 'Continue without a default validator',
      deleteTitle: 'Delete this template?',
      deleteMessage:
        '"{name}" disappears from the lists and its name is free again. Agents that already started keep their settings.',
      keep: 'Keep',
      refresh: 'Refresh templates',
      pickerHint: 'Saved agent, model and reasoning level.',
      none: 'No templates yet. Use + to add one.',
      limitReached: 'At most {max} templates can be saved. Delete one first.'
    },
    newChat: {
      title: 'New chat',
      name: 'Chat name',
      agent: 'Agent',
      template: 'Template (optional)',
      agentFromTemplate:
        'The template sets the agent. Clear it to choose by hand.',
      context: 'Will be attached to the first message',
      create: 'Create',
      cancel: 'Cancel'
    },
    systemRequest: {
      heading: 'Application request',
      goToChat: 'Go to chat',
      resolvedElsewhere: 'Already decided elsewhere, or the request changed.',
      stale: 'The options changed. Choose again.',
      failed: 'The answer was not sent.',
      agent: 'Agent',
      agentText: 'Text from the agent',
      newWikiFromAgent: 'New wiki from the agent',
      pickAgent: 'Choose an agent.',
      pickWiki: 'Choose at least one wiki.',
      reject: 'Reject',
      cancel: 'Cancel',
      validator: { start: 'Start' },
      librarian: {
        info: 'Choose a librarian for the operation.',
        start: 'Start'
      },
      targets: {
        title: 'The librarian proposed wikis',
        wikis: 'Wikis',
        confirm: 'Confirm',
        openNewWiki: 'Create a new wiki…'
      },
      answer: {
        title: 'Save the answer to wikis',
        wikis: 'Wikis',
        save: 'Save'
      },
      lifecycle: {
        verdict: 'Validator',
        documents: 'Documents that change: {count}',
        more: 'and {count} more. Open the full scope to review them.',
        blocked: 'The package cannot be confirmed now. Open the full scope.',
        confirm: 'I reviewed this exact scope and confirm it',
        approve: 'Allow the agent to apply it',
        open: 'Open full scope',
        pick: 'Confirm the scope first.',
        partial:
          'The card cannot show the full scope of this package. Open the full scope to decide.',
        expired: 'The request expired or the chat was closed.',
        granted: 'The permission went to the agent.',
        rejected: 'The request was rejected.'
      },
      waitingToast: 'Chat "{name}" waits for your answer'
    },
    chats: {
      title: 'Chats',
      add: 'New chat',
      empty: 'No chats yet',
      limitReached:
        'At most {max} chats can be open at once. Close one to add another.',
      close: 'Close chat',
      closeTitle: 'Close this chat?',
      closeMessage:
        '"{name}" will be closed and its agent stopped. The conversation cannot be restored.',
      closeBusy:
        '"{name}" is still working. Closing it stops the agent and discards the answer in progress.',
      keep: 'Keep open',
      closeFailed: 'Could not close the chat',
      rename: 'Rename',
      renameTitle: 'Rename chat',
      renameSave: 'Save',
      renameUnique:
        'Another chat has this name. This chat will be called "{name}".',
      renameFailed: 'Could not rename the chat',
      clear: 'Clear',
      clearTitle: 'Clear this chat?',
      clearMessage:
        '"{name}" starts a new conversation with the same agent, model, reasoning level and task. The transcript and the agent context are removed.',
      clearFailed: 'Could not clear the chat',
      needsAnswer: 'waiting for your answer',
      missing: 'The chat was closed while the item was being added.'
    },
    context: {
      artifact: 'Artifact: {name}',
      task: 'Task: {name}',
      add: 'Add to agent chat',
      file: 'File: {path}',
      directory: 'Folder: {path}/',
      diff: 'Diff: {source}',
      diffFile: 'Diff ({source}): {path}',
      review: 'Review with comments',
      attachment: 'File: {name}',
      addFile: 'Add file to chat',
      addDiff: 'Add diff to chat',
      addReview: 'Add review to chat',
      remove: 'Remove'
    },
    tool: {
      failed: 'failed',
      output: 'Output',
      diffTruncated:
        'The diff is cut here: the file is larger than the chat shows.'
    },
    source: {
      staged: 'staged',
      unstaged: 'unstaged'
    }
  }
}
