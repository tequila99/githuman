# Wiki queries and saving answers

A query asks the wiki librarian a question and returns an answer without a
separate chat dialog. The question can start from the wiki page or from an
ordinary agent chat with the `wiki.query` tool. The answer arrives later, and
the user can save the server answer into one or more wikis.

## Scope and librarian

- `wiki.query` accepts a question of 1 to 16000 code points and optional
  `wikiIds`. An omitted list freezes every active wiki at creation. An empty
  list is invalid, and no active wiki returns `GHT_WIKI_NO_WIKIS`.
- The server records the requester session and device from authorization. Agent
  arguments cannot change them. Later wikis do not widen an existing query.
- Repeating a `requestId` with the same data returns the same operation. Other
  data returns `GHT_WIKI_CONFLICT`.
- The librarian choice and the three-session limit are shared with ingest. A
  query runs for at most 15 minutes after the librarian starts.
- A query from a chat runs with the preset, model and level of that chat
  (ADR 0157). A query from the UI uses the librarian template.

## Search method

The prompt follows the query workflow that the user verified (ADR 0157):

1. 3-6 keywords in the wiki language, plus English variants of technical terms.
2. `wiki.search` once per keyword (substring match, case ignored); the hits are
   combined and deduplicated. The librarian also reads `index` of each wiki:
   the index lists the tags of every page.
3. At most 15 pages: most matched keywords first, then a newer `updated`, then
   pages that other matching pages link to.
4. The answer is in the wiki language, starts with the direct answer, cites
   pages inline as `[[slug]]` and states missing data with a fixed phrase.

A saved answer becomes an `answer` page: the title is the question, the tags
include `query-answer`, and a See Also section links the used pages.

## Answers and citations

- The librarian can only list, search and read pages of the chosen wikis.
  Every `wiki.get_page` records the exact page hash for this operation.
- `wiki.submit_answer` carries Markdown up to 240 KiB and at most 100
  citations. Each citation must match a page read by the same operation at the
  same hash.
- Every `[[slug]]` link in the answer must resolve to exactly one verified
  citation. A slug that exists in several wikis is ambiguous: the answer uses
  `[[wikiId/slug|label]]`. One page cited at two versions is one target. The
  server rejects unknown and ambiguous links.
- The answer is data from the model, not proof of correctness. The citations
  make the used pages and versions verifiable.

## Delivery and expiry

- A completed answer is delivered once to the requester chat as one server bus
  message with the operation ID, answer and citations. The message never splits
  an answer and does not wake a paused chain.
- Delivery uses a durable outbox. Retries reuse the exact `requestId`, so a
  restart or a repeated send cannot duplicate the answer. Retries stop after
  five minutes. A closed requester gets `unavailable`, and the result remains
  in the UI.
- The answer can be saved for five minutes after completion. A completed
  operation reads as `answer: null` and `answerExpired: true` after that point.
  The server then deletes the answer text and citations from the database. A
  timer does this at expiry, and startup repeats it for answers that expired
  while the server was off.
  The bus message keeps its own longer chat history.

## Saving an answer

- Saving is an explicit user action. The server checks the live answer hash and
  copies the exact answer bytes and citations into a private snapshot before the
  query TTL can end it.
- The save starts an ordinary ingest operation for the chosen wikis with source
  kind `query-answer`. The snapshot frontmatter carries the query operation ID,
  answer hash, question and citations, so provenance survives without the query
  rows.
- Each wiki gets its own receipt. A repeated save is idempotent per wiki, and a
  failure in one wiki does not roll back a successful target.
- The librarian of each target wiki creates local `[[slug]]` links and a source
  page under the normal ingest rules. The saved answer is a normal immutable
  source after that point; editing it is outside this stage.
