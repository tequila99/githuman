import createError from '@fastify/error'

export const AsyncTransactionError = createError(
  'GHT_DB_ASYNC_TRANSACTION',
  'Database transaction callbacks must be synchronous.',
  500
)

export const DatabaseForeignKeyError = createError(
  'GHT_DB_FOREIGN_KEY',
  'Database migration failed its foreign key check.',
  500
)
