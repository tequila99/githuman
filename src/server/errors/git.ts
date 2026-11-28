import createError from '@fastify/error'

export const GitFileNotFoundError = createError<
  [message?: string, options?: ErrorOptions]
>('GHT_GIT_FILE_NOT_FOUND', '%s', 404)
export type GitFileNotFoundError = InstanceType<typeof GitFileNotFoundError>

export const NotGitRepositoryError = createError<
  [message?: string, options?: ErrorOptions]
>('GHT_GIT_NOT_REPOSITORY', '%s', 409)
export type NotGitRepositoryError = InstanceType<typeof NotGitRepositoryError>
