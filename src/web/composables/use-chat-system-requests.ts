import { computed, toValue, watch, type MaybeRefOrGetter } from 'vue'
import { useI18n } from 'vue-i18n'
import { useAgentStore } from '@/stores/agent-store'
import { useAgentTemplateStore } from '@/stores/agent-template-store'
import { useValidatorChoiceStore } from '@/stores/validator-choice-store'
import { useWikiOperationsStore } from '@/stores/wiki-operations-store'
import { useWikiStore } from '@/stores/wiki-store'
import { DEFAULT_LIBRARIAN_ROLE, type AgentStartChoice } from '@/api/types'
import type { WikiOperation } from '@/api/types'
import { templateCaption } from '@/utils/agent-preset-options'
import { requestPlacement } from '@/utils/request-placement'
import {
  AGENT_CHOICE_ACTIONS,
  PRESET_PREFIX,
  TEMPLATE_PREFIX,
  buildAgentChoice,
  readAgentChoice,
  type AgentChoiceOption
} from '@/utils/system-requests/agent-choice'
import {
  SystemRequestStaleError,
  optionsKey,
  type A2uiMessage
} from '@/utils/system-requests/surface'
import { AGENT_REASON_MAX, limitLine } from '@/utils/system-requests/text'
import { buildWikiAnswer } from '@/utils/system-requests/wiki-answer'
import {
  wikiRequestKind,
  type WikiRequestKind
} from '@/utils/system-requests/wiki-request-kind'
import {
  WIKI_TARGETS_ACTIONS,
  buildWikiTargets,
  readWikiTargets,
  type WikiTargetOption
} from '@/utils/system-requests/wiki-targets'

// Longest label of a template or preset in a choice list.
const OPTION_LABEL_MAX = 120

export interface ChatSystemRequest {
  /** Unique per question; a new question of one operation has a new id. */
  id: string
  kind: 'validator' | WikiRequestKind
  /** The surface is rebuilt only when this changes. */
  key: string
  messages: A2uiMessage[]
  /** Runs a named action of the surface; a refusal is thrown. */
  perform: (name: string, context: Record<string, unknown>) => Promise<void>
}

/** Reads the list again after a refusal, then rethrows it. */
async function refreshAfter<T>(run: () => Promise<T>, reload: () => unknown) {
  try {
    return await run()
  } catch (cause) {
    await reload()
    throw cause
  }
}

/** The `chatId` of every chat that has an open system request, for the tabs. */
export function useChatsWithSystemRequests() {
  const agent = useAgentStore()
  const validators = useValidatorChoiceStore()
  const wiki = useWikiOperationsStore()
  return computed(() => {
    const ids = new Set<string>()
    for (const item of validators.requests) {
      if (requestPlacement(agent, item.sessionId, 'hold') === 'chat') {
        ids.add(item.sessionId)
      }
    }
    for (const item of wiki.operations) {
      const sessionId = item.requesterSessionId
      if (
        sessionId &&
        wikiRequestKind(item, wiki.savedAnswers) &&
        requestPlacement(agent, sessionId, 'global') === 'chat'
      ) {
        ids.add(sessionId)
      }
    }
    return ids
  })
}

/**
 * System requests of one chat (ADR 0169): the open choices of the validator
 * and of the librarians that this chat started. The server owns the state;
 * every action goes through the same store call as the global dialog.
 */
export function useChatSystemRequests(chatId: MaybeRefOrGetter<string>) {
  const { t } = useI18n()
  const agent = useAgentStore()
  const templates = useAgentTemplateStore()
  const validators = useValidatorChoiceStore()
  const wiki = useWikiOperationsStore()
  const wikis = useWikiStore()

  const choiceLabels = () => ({
    agent: t('agent.systemRequest.agent'),
    start: t('agent.systemRequest.validator.start'),
    reject: t('agent.systemRequest.reject'),
    pick: t('agent.systemRequest.pickAgent')
  })

  /** Templates and presets that can start now. */
  const agentOptions = computed<AgentChoiceOption[]>(() => {
    const available = new Set(
      agent.presets.filter(preset => preset.available).map(item => item.id)
    )
    const fromTemplates = templates.templates
      .filter(item => available.has(item.presetId))
      .map(item => ({
        value: `${TEMPLATE_PREFIX}${item.id}`,
        label: limitLine(
          `${item.name} · ${templateCaption(
            agent.presets.find(preset => preset.id === item.presetId)?.title,
            item,
            t('agent.systemRequest.agent')
          )}`,
          OPTION_LABEL_MAX
        )
      }))
    const fromPresets = agent.presets
      .filter(preset => preset.available)
      .map(preset => ({
        value: `${PRESET_PREFIX}${preset.id}`,
        label: limitLine(preset.title, OPTION_LABEL_MAX)
      }))
    return [...fromTemplates, ...fromPresets]
  })

  /** The start choice of an option value; throws when the option is gone. */
  function startChoice(value: string): AgentStartChoice {
    if (value.startsWith(TEMPLATE_PREFIX)) {
      const template = templates.byId(value.slice(TEMPLATE_PREFIX.length))
      if (template) {
        return {
          templateId: template.id,
          templateRevision: template.revision
        }
      }
    } else if (value.startsWith(PRESET_PREFIX)) {
      return { presetId: value.slice(PRESET_PREFIX.length) }
    }
    throw new SystemRequestStaleError('The agent is not available any more.')
  }

  function chosenAgent(context: Record<string, unknown>) {
    return startChoice(readAgentChoice(context, agentOptions.value))
  }

  /**
   * Starts with the chosen agent. A refused template start reads the templates
   * again, because a stale revision is the usual cause (as in the dialog).
   */
  async function startWith(
    choice: AgentStartChoice | null,
    run: (choice: AgentStartChoice | null) => Promise<unknown>
  ) {
    try {
      await run(choice)
    } catch (cause) {
      if (choice && 'templateId' in choice) void templates.load()
      throw cause
    }
  }

  const wikiOptions = computed<WikiTargetOption[]>(() =>
    wikis.wikis.map(item => ({ value: item.id, label: item.name }))
  )

  function validatorRequests(id: string): ChatSystemRequest[] {
    return validators.requests
      .filter(
        item =>
          item.sessionId === id &&
          requestPlacement(agent, item.sessionId, 'hold') === 'chat'
      )
      .map(item => {
        const selected = item.presetId
          ? `${PRESET_PREFIX}${item.presetId}`
          : null
        const options = agentOptions.value
        return {
          id: `validator:${item.id}`,
          kind: 'validator',
          key: `${item.id}:${optionsKey(options)}`,
          messages: buildAgentChoice({
            options,
            selected,
            info: [
              t('artifacts.validatorChoice.package', {
                id: item.changeSetId,
                version: item.version
              }),
              ...(item.reason ? [limitLine(item.reason, AGENT_REASON_MAX)] : [])
            ],
            labels: choiceLabels()
          }).messages,
          perform: async (name, context) =>
            startWith(
              name === AGENT_CHOICE_ACTIONS.start ? chosenAgent(context) : null,
              choice => validators.decide(item.id, choice)
            )
        } satisfies ChatSystemRequest
      })
  }

  function librarianChoice(operation: WikiOperation): ChatSystemRequest {
    const options = agentOptions.value
    const role = templates.templates.find(item =>
      item.roles.includes(DEFAULT_LIBRARIAN_ROLE)
    )
    const selected = role ? `${TEMPLATE_PREFIX}${role.id}` : null
    return {
      id: `wiki:${operation.id}:choice`,
      kind: 'choice',
      key: `${operation.id}:${optionsKey(options)}`,
      messages: buildAgentChoice({
        options,
        selected,
        info: [t('agent.systemRequest.librarian.info')],
        labels: {
          ...choiceLabels(),
          start: t('agent.systemRequest.librarian.start')
        }
      }).messages,
      perform: (name, context) =>
        refreshAfter(async () => {
          if (name === AGENT_CHOICE_ACTIONS.start) {
            await startWith(chosenAgent(context), choice =>
              wiki.chooseFor(operation.id, choice)
            )
          } else {
            await wiki.cancelFor(operation.id)
          }
        }, wiki.load)
    }
  }

  function targetsRequest(operation: WikiOperation): ChatSystemRequest {
    const proposal = operation.routeProposal
    const known = new Set(wikiOptions.value.map(item => item.value))
    const options = wikiOptions.value.filter(item =>
      proposal?.wikiIds.includes(item.value)
    )
    return {
      id: `wiki:${operation.id}:targets`,
      kind: 'targets',
      key: `${operation.id}:${optionsKey(options)}`,
      messages: buildWikiTargets({
        options,
        selected: (proposal?.wikiIds ?? []).filter(item => known.has(item)),
        reason: proposal?.reason ?? '',
        newWikiName: proposal?.newWiki?.name ?? null,
        labels: {
          title: t('agent.systemRequest.targets.title'),
          targets: t('agent.systemRequest.targets.wikis'),
          reason: t('agent.systemRequest.agentText'),
          newWiki: t('agent.systemRequest.newWikiFromAgent'),
          confirm: t('agent.systemRequest.targets.confirm'),
          openNewWiki: t('agent.systemRequest.targets.openNewWiki'),
          cancel: t('agent.systemRequest.cancel'),
          pick: t('agent.systemRequest.pickWiki')
        }
      }).messages,
      perform: async (name, context) => {
        if (name === WIKI_TARGETS_ACTIONS.openNewWiki) {
          await wiki.openOperation(operation.id)
          return
        }
        await refreshAfter(async () => {
          if (name === WIKI_TARGETS_ACTIONS.confirm) {
            await wiki.confirmTargetsFor(operation.id, {
              wikiIds: readWikiTargets(
                context,
                wikiOptions.value.filter(option =>
                  wiki.operations
                    .find(item => item.id === operation.id)
                    ?.routeProposal?.wikiIds.includes(option.value)
                )
              )
            })
          } else {
            await wiki.cancelFor(operation.id)
          }
        }, wiki.load)
      }
    }
  }

  function answerRequest(operation: WikiOperation): ChatSystemRequest {
    const options = wikiOptions.value
    return {
      id: `wiki:${operation.id}:answer`,
      kind: 'answer',
      key: `${operation.id}:${optionsKey(options)}`,
      messages: buildWikiAnswer({
        options,
        selected: operation.wikiIds,
        labels: {
          title: t('agent.systemRequest.answer.title'),
          targets: t('agent.systemRequest.answer.wikis'),
          save: t('agent.systemRequest.answer.save'),
          pick: t('agent.systemRequest.pickWiki')
        }
      }).messages,
      perform: (_name, context) =>
        refreshAfter(async () => {
          await wiki.saveAnswerFor(
            operation.id,
            readWikiTargets(context, wikiOptions.value)
          )
        }, wiki.load)
    }
  }

  function wikiRequests(id: string): ChatSystemRequest[] {
    return wiki.operations.flatMap(operation => {
      if (
        operation.requesterSessionId !== id ||
        requestPlacement(agent, id, 'global') !== 'chat'
      ) {
        return []
      }
      switch (wikiRequestKind(operation, wiki.savedAnswers)) {
        case 'choice':
          return [librarianChoice(operation)]
        case 'targets':
          return [targetsRequest(operation)]
        case 'answer':
          return [answerRequest(operation)]
        default:
          return []
      }
    })
  }

  const requests = computed(() => {
    const id = toValue(chatId)
    return [...validatorRequests(id), ...wikiRequests(id)]
  })

  // Options of the cards come from these lists; read them once a request shows.
  watch(
    () => requests.value.length > 0,
    open => {
      if (!open) return
      void templates.load()
      void wikis.refresh()
    },
    { immediate: true }
  )

  return requests
}
