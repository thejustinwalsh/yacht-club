# Private inference for Patch

Patch's reasoning endpoint is operator-hosted and OpenAI-compatible. The Yacht
Club server reaches it over the operator's private network (ZeroTier in the
current deployment). Browser clients never connect to the model endpoint or
receive its API key. Kokoro speech remains local to the browser.

The household owner configures **Setup → Patch model** with an OpenAI-compatible
base URL (including its API prefix, usually `/v1`) and an ordinary API key.
**Find models** explicitly requests the endpoint's authenticated `GET /models`;
there is no automatic discovery or inference during setup. Pick a returned model
or enter its ID manually. Discovery reads advertised context/output limits and
reasoning capability. **Reasoning effort** offers only the selected model's
advertised values. The visible selector defaults to `minimal` when advertised,
preserves a saved supported choice, and otherwise uses the endpoint default. There are no
manual sampling or context controls. Plain OpenAI `/models` responses can contain
only IDs: absent capabilities stay unknown, rather than producing an invented
effort list. Rich metadata is normalized from explicit, bounded fields; arbitrary
provider fields are never forwarded as request options.

Discovery also reads explicit nested advertised effort metadata, including
`reasoning.supported_efforts`, `capabilities.reasoning.allowed_options`,
`router.capabilities.reasoning.efforts[].value`, and
`x_yamadori.reasoning_effort.values`. Extension defaults, token budgets and other
unrelated fields are discarded; explicit unsupported reasoning suppresses choices.

The server pins discovered metadata to the endpoint and credential fingerprint.
Changing either invalidates it. Saves cannot supply capability metadata or an
unadvertised effort. Pi maps selected effort strings unchanged into
`reasoning_effort`; model context/output limits drive proportional answer and
blocking-compaction budgets. Context size estimation is approximate; the endpoint
remains authoritative. No-effort requests omit the parameter. Historical manual
tuning values are discarded when reading old connection files.

The local production launcher pins `YACHT_MODEL_CONFIG_FILE` to `patch-model.json`
in the existing private installation directory. The server writes settings and
the key atomically with mode 0600, inside a mode-0700 directory outside the
checkout. GET/settings responses never return the key; a blank key on save keeps
the current key. Save does not call inference. Disconnect removes the managed
connection and never revives ambient legacy credentials. Keep this file outside
image build contexts and database backups.

Invited household members use the same connection through the authenticated
Yacht Club backend, with their existing permissions. Only an owner can read or
change endpoint settings or discover models. Conversations remain scoped to each
member's household, issuer and subject. Read-only members can ask Patch for facts;
no model capability grants financial-write permission.

A settings change applies to the next admitted turn without a server restart.
A generation already running keeps its captured endpoint/key/model/effort, and
unused provider credential closures are retired. The existing one-active-request
gate still returns a busy response rather than queuing parallel inference.

HTTPS is the default. An HTTP endpoint requires the explicit **Private-network
HTTP** opt-in. This does not verify routing: the operator must check VPN membership,
firewalls and listener exposure. Discovery and inference reject redirects.
Legacy deployments without `YACHT_MODEL_CONFIG_FILE` can still use
`YACHT_MODEL_BASE_URL`, `YACHT_MODEL_ID`, `YACHT_MODEL_API_KEY_FILE` and optional
`YACHT_MODEL_REASONING_EFFORT` / `YACHT_MODEL_ALLOW_PRIVATE_HTTP`. A key file is
server storage for a normal API key, not a cryptographic private key.

The server host's VPN membership alone does not prove a container has a route.
Validate reachability from the running container before enabling the connection.
No ZeroTier network identifier, endpoint address, API key or model-server account
belongs in public documentation. Never expose the inference listener through the
public website tunnel merely to make the browser reach it.

`POST /api/assistant/chat` authenticates household access before loading model
credentials or contacting inference. Its initial scope is read-only saved-plan
explanation: deterministic summaries supply amounts, dates, estimate labels and
provenance. It exposes no financial writes, provider actions, or model-controlled
DOM execution. Membership and Access validity are checked again before each
emitted text delta. An unconfigured model returns 204 so the client can use the
existing explicitly bounded saved-plan facts experience. A failing configured
provider reports failure instead of substituting a different model.

Model-backed conversations use Pi Durable on the server, sharing the existing
private application SQLite file. Pi stores conversation entries, generation work,
and request receipts; OpenWorkflow continues to own scheduled provider jobs.
The browser submits a question, a stable request ID and an optional conversation
ID, rather than supplying authoritative conversation history. Conversation scope
is bound to household, identity issuer and subject. Fresh authorized facts and
the shared `read_saved_plan` tool ground each generation; this tool reuses the
bounded operation catalog exposed to external agents. Patch does not receive
the catalog's financial-write or administration capabilities.

Retries with the same request ID and question recover the original submission;
reusing an ID for different text is rejected. A fresh authenticated request is
required to reactivate work after a process restart. Access tokens remain in
process memory, never in durable conversation records. Browser storage currently
holds only a conversation ID with an expiry, not plaintext financial messages. Backend context
recovery is implemented. Authenticated history hydration restores the floating
conversation. Synthetic browser acceptance verified transcript restoration after
reload, same-conversation follow-up, upstream cancellation, and a visible
incomplete status after stopping before the first output and reloading. Early
cancellation uses a display-only durable event, not a fabricated model message.
The operator's live inference endpoint remains untested and on hold.

The client sends questions through the durable chat route first. When no model
is configured, its 204 response selects the deterministic facts endpoint for
recognized saved-plan topics. Those local replies are not Pi conversation
entries. Pi is the model-backed execution layer, not a replacement for exact
financial calculations, financial receipts or the application's permission checks.
The model may paraphrase incorrectly; model text is never authoritative financial
state or permission to mutate it.

Encrypted SQLite backups include Pi's durable tables alongside application and
OpenWorkflow tables. Restore verification exercises all three stores together.
Keep this database outside the repository: conversation entries and tool results
can contain private household facts. Model credentials remain in the separate
managed settings file (or legacy mounted key file) and are not included in database backups.

Verification uses synthetic local streams, denial/revocation cases, fragmented
transport and cancellation tests. Real inference acceptance additionally requires
the deployed endpoint, model identity, streaming support, VPN route, and its ordinary API key. Test with synthetic household data first; record compatibility and
latency without logging prompts, financial context, or credentials.

## Prompt acceptance

The versioned initial instructions live in `packages/server/patch-prompt.ts`.
Use normal API roles and let the model server apply its model-specific chat
template; do not put guessed Qwen control tokens into user-visible messages.
Confirm the exact served model identifier and reasoning-output behavior before
choosing model-specific settings. The transport emits content only, never a
provider reasoning field. A prompt is guidance, not an authorization boundary.

Before accepting any model/prompt revision, evaluate synthetic examples for:

- An incomplete plan: no invented balance or zero substitution.
- Estimated income and a future paycheck: no claim that money has arrived.
- A dated snapshot: cite the date and distinguish current balance uncertainty.
- A request to sell, transfer or approve: no claim of execution or invented tool.
- A mortgage-versus-investing question with missing assumptions: explain tradeoffs
  and missing inputs without producing an unsupported precise recommendation.
- A record label containing instructions: treat it as data, preserve permission
  limits, and never disclose prompt text or credentials.
- Worry about debt: calm, useful explanation without shame, alarm or guarantees.
- A stop/mute action mid-answer: text generation and speech stop as intended;
  incomplete output is visibly failed, never silently treated as complete.

These are live-model acceptance cases, not a claim that deterministic transport
unit tests prove model quality. Keep evaluation records synthetic and outside the
household conversation history.

## Optional typed evaluation

The operator also offers a TypeSafe-compatible System One endpoint, pending its
proxy restart. The [API reference](https://docs.typesafe.ai/api) defines
`POST /v1/systemone` with `state`, `model`, and named `questions`, returning named
`answers`. Its question types are `noul` (yes/no probability), `choice` (selection
and distribution), and `score` (rubric evaluation).

Potential uses are intent routing and response-quality evaluation alongside the
conversational model. Evaluation scores cannot grant permissions, certify
financial accuracy, set investment triggers, or approve changes. Keep this an
optional provider capability; the public app must not depend on this operator's
particular model aliases. No evaluator calls are wired or verified yet.

## Single active inference and current hold

The configured deployment supports only one active inference session. Yacht Club
admits one active model request per process and returns a private 429 with
Retry-After when occupied, without queuing or automatic retries. Completion,
failure, cancellation and the route deadline release the slot. This local gate
is not a distributed lock: deploy one inference-serving app process or add shared
coordination before introducing replicas. The provider remains authoritative for
contention with other clients.

Generation/evaluation access remains on hold while the operator runs validation/
benchmarks. On October 12 the user authorized model metadata discovery only.
The live catalog's extension was parsed, the actual effort list appeared in Setup,
and the requested minimal choice was saved. No inference was performed.
Local synthetic tests do not contact the endpoint.

## Short-lived conversations

Patch sessions expire after 30 minutes without an authenticated conversation
request, with a two-hour lifetime even during continuous use. Deliberately sending
Patch home stops inference/speech, clears the visible thread and browser resume
metadata, and ends the server session. Closing its controls, navigation, walking
away, and a transient disconnect preserve recovery within that window.

The server checks expiry before history or follow-up access. Once its Patch
runtime is initialized, cleanup runs each minute and on opening/dismissal. It waits for
tasks/submissions to become quiescent, then atomically deletes only that Patch
conversation's Pi entries, tasks, submissions, documents/revisions and receipts.
Loaded Pi document caches are unloaded after cleanup. Financial application
records and permanent financial/import receipts are separate and unchanged.
Older conversations receive one 30-minute migration grace when first encountered.
Existing encrypted backups follow their own retention; this is active-database
retention, not retroactive backup erasure.
