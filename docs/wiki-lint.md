# Wiki checks and lint

A wiki has two checks. The **structure check** is a server function and uses
no agent. The **lint** runs a librarian on top of the same findings and may
fix a small set of structural defects. Neither one rewrites facts.

## Structure check

- `POST /api/wiki/:wikiId/check` takes `{ requestId }` and answers `202` with a
  check operation. `GET /api/wiki/:wikiId/check/:operationId` returns its state
  and, after the end, the result. A repeated `requestId` returns the same
  check. A check needs no agent and uses no librarian slot.
- A check waits in the queue of its wiki, so it never runs in the middle of a
  publish. A restart ends a running check as `interrupted`.
- Findings: invalid page, broken link, orphan, missing or invalid provenance,
  raw snapshot integrity, date order and merge candidate. The UI translates
  each finding by its code.
- The check repairs two things on its own: it rebuilds `index.md`, and it
  restores a missing `title` from the first H1. It does so only when the title
  is the single defect of the page, the body has an H1 and the file did not
  change since the scan. Dates, tags, sources and unknown keys stay byte for
  byte. Everything else stays a finding.
- Page age is not checked. `updated` is set by the server, so it says nothing
  about whether a page is out of date.
- A **merge candidate** is a page that is not a source page, has fewer than 300
  code points of text, at most one incoming link from an ordinary page and at
  most one source. It is a recommendation, never an automatic merge.

## Lint

- `POST /api/wiki/lint` takes `{ requestId, wikiId, launch? }` and starts a
  librarian on one wiki. Without `launch` the server uses the default librarian
  template, or waits for a choice like an ingest. One lint per wiki runs at a
  time. It shares the limit of three librarians and runs after any ingest that
  waits for the same wiki. A lint stops after 30 minutes.
- At the start the server fixes the findings and the manifest of the wiki. The
  librarian reads them with `wiki.lint_findings`, up to 100 per page. A broken
  link finding carries the page hash and the exact ranges of the link tokens.
- The librarian may make only these changes:
  - `wiki.edit_page` with `replace_link`: change the target of a broken link to
    an existing page. The label and the heading of the link stay. The server
    compares the range and the exact old text.
  - `wiki.edit_page` with `add_see_also`: add links to existing pages in the
    `## See Also` section. A page cannot link to itself or repeat a link. At
    most 20 links per call.
  - `wiki.merge_pages`: merge pages that the structure check lists as merge
    candidates into one page. See below.
- Send all edits of one page in one call. Link ranges refer to the body as the
  librarian read it, and the server applies them from the end. Each page is
  edited once per lint.
- The librarian cannot call `wiki.put_page` or `wiki.read_source`. It cannot
  create a page, change prose, dates, tags or sources, or write to `raw/`.
  The restriction checks the form of each edit on the server. It does not prove
  that a chosen link is the right one.
- Contradictions, outdated claims, missing concepts, open questions and
  suggested sources go into the report text only. The librarian does not change
  content paragraphs for them.

## Merge

- A merge keeps the target page and moves each candidate into it under a
  heading with its title. The server does not reword anything. Tags and
  sources are the union of all pages. All pages need the same type, and source
  pages never move.
- Incoming wiki links in every page are retargeted with the shared link
  grammar. Aliases and headings stay. Links in code spans, fences and escaped
  links stay text.
- A link with a heading anchor needs exactly one matching heading in the merged
  page. When the anchor is missing or the heading appears twice, the merge is
  refused with a message. The server never guesses an anchor.
- List items that link only to the merged page are removed from `See Also`
  sections of that page. Links in prose stay.
- One lint stages at most one merge. A page of the merge cannot be edited in the
  same lint. Deletion happens at commit, in the same package as every other
  change.

## Publishing

- One lint makes one package and one commit. The server reuses the write intent
  of the ingest: the decision is durable before the first file changes, and a
  restart finishes exactly that package. A file that changed outside GitHuman
  stops the commit and is never overwritten.
- The package has no source and no new page. A page that changes gets a new
  `updated` date; `created` stays. The server rebuilds the index and adds a
  `lint` line to the log.
- A lint records at most 500 edits. A package with more is refused as a whole.
- After the commit the server runs the structure check again. The report lists
  what is still open, so a finished lint never means "no problems".
- A lint without any edit is valid. It writes no page and no log line.
- When the model ends its turn with staged edits and no commit, it gets one
  reminder. After that the lint fails and nothing is written.

## Last report

- Each wiki keeps one permanent report in `wiki_lint_reports`. A finished
  structure check writes `kind: structure`. A finished lint writes
  `kind: semantic`. The report does not expire and goes with the wiki.
- `GET /api/wiki/:wikiId/lint-report` returns the summary. `GET
  /api/wiki/:wikiId/lint-report/findings?phase=pre|post` pages through the
  findings before and after the lint. No list is cut.
- An older analysis never replaces a newer report. The compare uses the start
  of the analysis and runs inside the SQL write.
- A failed or cancelled lint keeps the previous report. The failure is visible
  in the operation.
- When the lint published a package, the server report exists even without the
  librarian's report. Then `semanticStatus` is `incomplete` and only the
  server facts are shown. After a restart the server finishes a published lint
  the same way.
- `stale` is true when the wiki changed after the report. The server compares
  the manifest, a hash of every ordinary page file. The rebuilt index and log do
  not change it.

## Limits

- A lint does not prove that the wiki is correct. Semantic findings are model
  output, and only the structure and the provenance are checked by code.
- The model quality for the semantic part needs an opt-in run with a real
  librarian. The default tests use fake agents.
