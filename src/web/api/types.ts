/**
 * Re-exported from the domain modules in src/shared, the actual source of truth shared
 * with the backend — this file exists only so web code can import via
 * `@/api/types` instead of a relative path reaching out of src/web/.
 */
export type {
  RepositoryInfo,
  FileTreeNode,
  FileTreeResponse,
  FileContentResponse
} from '../../shared/git/types.ts'
export type { AppInfo, RepositoryReason } from '../../shared/app/types.ts'
export type {
  DiffFileStatus,
  DiffLineType,
  DiffLine,
  DiffHunk,
  DiffFile,
  DiffFileSummary
} from '../../shared/diff/types.ts'
export type { ApiError } from '../../shared/http/types.ts'
export type {
  ReviewStatus,
  ReviewSourceType,
  ReviewSummary,
  Review,
  CreateReviewRequest,
  UpdateReviewRequest
} from '../../shared/reviews/types.ts'
export type {
  Comment,
  CreateCommentRequest,
  UpdateCommentRequest
} from '../../shared/comments/types.ts'
export type { ServerEventType, ServerHello } from '../../shared/events/types.ts'
export type {
  Access,
  AccessStatus,
  Device,
  DeviceState
} from '../../shared/devices/types.ts'
export type {
  AgentCapabilities,
  AgentModelCapability,
  AgentCapabilityChoice
} from '../../shared/agent-capabilities/types.ts'
export type {
  AgentTemplate,
  AgentStartChoice,
  CreateAgentTemplateRequest,
  UpdateAgentTemplateRequest
} from '../../shared/agent-templates/types.ts'
export {
  AGENT_TEMPLATE_NAME_MAX,
  AGENT_TEMPLATE_MODEL_MAX,
  AGENT_TEMPLATE_LEVEL_MAX,
  MAX_AGENT_TEMPLATES,
  DEFAULT_AGENT_LEVELS,
  AGENT_TEMPLATE_ROLES,
  DEFAULT_VALIDATOR_ROLE,
  DEFAULT_LIBRARIAN_ROLE
} from '../../shared/agent-templates/constants.ts'
export type { AgentTemplateRole } from '../../shared/agent-templates/constants.ts'
export type {
  AgentLimits,
  AgentLimitWindow
} from '../../shared/agent-limits/types.ts'
export type { BusMessage, BusPreview } from '../../shared/bus/types.ts'
export type {
  AgentPresetInfo,
  AgentSessionStatus,
  AgentSessionInfo,
  CreateAgentSessionRequest,
  AgentContextItem,
  AgentPromptRequest,
  AgentToolDiff,
  AgentToolStatus,
  AgentPermissionOption,
  AgentChatEvent,
  AgentChatEnvelope,
  AgentSessionState,
  AgentPermissionRequest,
  AgentStreamEnvelope,
  AgentSetAutoApproveRequest,
  RenameAgentSessionRequest,
  AgentChainStopRequest,
  AgentFileSearchResponse,
  AgentPermissionAnswer,
  AgentCommand,
  AgentUsage,
  AgentConfigOption,
  AgentConfigChoice,
  AgentSetConfigRequest
} from '../../shared/agents/types.ts'

// A value export can't keep the .ts extension (only `export type` can).
export {
  SERVER_EVENT_TYPES,
  ARTIFACT_ACTION_EVENT_TYPES,
  ARTIFACT_TRANSITION_EVENT_TYPES,
  ARTIFACT_VALIDATION_EVENT_TYPES
} from '../../shared/events/types'
export {
  CHAT_NAME_MAX_LENGTH,
  MAX_AGENT_SESSIONS
} from '../../shared/agents/constants'
export {
  isTaskChatName,
  sameChatName,
  taskChatName,
  uniqueChatName
} from '../../shared/agents/chat-names'
export { addressUrl } from '../../shared/network/address-url'
export {
  DEVICE_NAME_MAX_LENGTH,
  PAIRING_CODE_LENGTH
} from '../../shared/devices/constants'
export type {
  ProjectFileContext,
  ProjectFileMetadata
} from '../../shared/project-files/types.ts'

export type {
  Artifact,
  ArtifactContent,
  ArtifactSearchInput,
  ArtifactSearchItem,
  ArtifactSearchResult
} from '../../shared/artifacts/types.ts'

export type {
  ArtifactSourceAnchor,
  PendingValidatorChoice
} from '../../shared/artifacts/types.ts'

export type {
  ArtifactEvent,
  ArtifactHistory,
  ArtifactRelation,
  ArtifactGraphEdge,
  ArtifactGraphPage,
  ArtifactAncestry
} from '../../shared/artifacts/types.ts'

export type {
  Task,
  TaskInput,
  TaskLink,
  TaskArtifact,
  TaskArtifacts,
  TaskList,
  ArtifactType,
  ArtifactTypeInput,
  ArtifactTypeCreateRequest,
  ArtifactTypeUpdateRequest,
  ArtifactTypeList
} from '../../shared/tasks/types.ts'

export type {
  ArtifactStoredChangeSet,
  ArtifactValidationView,
  ArtifactReportChunk,
  PendingArtifactAction,
  ArtifactActionInspection,
  ArtifactActionList,
  ArtifactActionListItem,
  ArtifactValidationInspection,
  ArtifactChangeSetPreview,
  ArtifactAuthorizationRequest,
  ArtifactLifecycleCommit,
  ArtifactValidationReport
} from '../../shared/artifacts/types.ts'

export type { ArtifactChangeSet } from '../../shared/artifacts/types.ts'

export type {
  SessionTaskAssignment,
  SessionTaskRequest
} from '../../shared/tasks/types.ts'

export type {
  JournalAppend,
  JournalEntry,
  JournalEventType,
  JournalPage,
  JournalSearchInput,
  JournalFilterOptions,
  JournalFilterOptionsInput,
  JournalSearchEntry,
  JournalSearchPage,
  JournalUsage,
  Handoff,
  HandoffPreview,
  SessionHandoffPreview
} from '../../shared/task-journal/types.ts'

export type {
  ArtifactTransitionStage,
  ArtifactTransitionOptions,
  ArtifactTransitionPreview,
  ArtifactTransitionOperation
} from '../../shared/artifact-transitions/types.ts'
export type {
  Wiki,
  WikiList,
  WikiLanguage,
  WikiPage,
  WikiGraph,
  WikiPages,
  WikiPageSummary,
  WikiPageType,
  WikiSnapshot,
  WikiSearchItem,
  WikiSearchResult,
  WikiCheck,
  WikiCheckOperation,
  WikiLintEdit,
  WikiLintFindingsPage,
  WikiLintReport,
  StartWikiLintInput,
  WikiFinding,
  CreateWikiInput,
  UpdateWikiInput,
  WikiOperation,
  WikiOperationTarget,
  ScanWikiIngestInput,
  WikiIngestScan,
  StartWikiIngestInput,
  WikiAnswer,
  WikiCitation,
  WikiQueryInput,
  WikiSaveAnswerInput,
  WikiSubmitAnswerInput
} from '../../shared/wiki/types.ts'
