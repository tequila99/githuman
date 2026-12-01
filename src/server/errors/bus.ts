import createError from '@fastify/error'
export const BusUnavailableError = createError(
  'GHT_BUS_UNAVAILABLE',
  'Bus session is unavailable.',
  403
)
export const BusBodyTooLargeError = createError(
  'GHT_BUS_BODY_TOO_LARGE',
  'Message exceeds 256 KB UTF-8.',
  413
)
export const BusInboxFullError = createError(
  'GHT_BUS_INBOX_FULL',
  'inbox_full',
  409
)
export const BusRequestConflictError = createError(
  'GHT_BUS_REQUEST_CONFLICT',
  'requestId was used for a different message.',
  409
)
export const BusMessageNotFoundError = createError(
  'GHT_BUS_MESSAGE_NOT_FOUND',
  'Bus message not found.',
  404
)
export const BusSelfMessageError = createError(
  'GHT_BUS_SELF_MESSAGE',
  'A session cannot send a bus message to itself.',
  400
)

export const BusAskClosedError = createError(
  'GHT_BUS_ASK_CLOSED',
  'Question is closed or this session is not its recipient.',
  409
)
export const BusTimeoutError = createError(
  'GHT_BUS_TIMEOUT',
  'Invalid ask timeout.',
  400
)
