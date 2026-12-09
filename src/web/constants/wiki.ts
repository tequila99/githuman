// Shortest gap between two refetches that wiki events start (ADR 0158). A long
// ingest sends many events; one refetch per window shows the same data.
export const WIKI_REFETCH_WINDOW_MS = 300
