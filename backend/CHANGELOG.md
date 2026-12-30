# Changelog

## [0.10.0](https://github.com/keurcien/auxilia/compare/backend-v0.9.33...backend-v0.10.0) (2026-12-30)


### ⚠ BREAKING CHANGES

* **mcp:** the OAuth redirect URI is now <FRONTEND_URL>/api/backend/mcp-servers/oauth/<issuer_hash>/callback. OAuth apps created by hand (static client id/secret) need the new URI registered at the provider; dynamically registered clients need nothing.

### Features

* **mcp:** move MCP OAuth to the SDK's OAuthApp ([#490](https://github.com/keurcien/auxilia/issues/490)) ([8fd8e07](https://github.com/keurcien/auxilia/commit/8fd8e07ebca45810708f08ac82fa19c3c41bbfc7))

## [0.9.33](https://github.com/keurcien/auxilia/compare/backend-v0.9.32...backend-v0.9.33) (2026-12-09)


### Features

* **slack:** tool calls as collapsed steps and approval cards in answers ([#485](https://github.com/keurcien/auxilia/issues/485)) ([2a09e3a](https://github.com/keurcien/auxilia/commit/2a09e3ae968aed5b7265d2d94289aa5d4645408c))

## [0.9.32](https://github.com/keurcien/auxilia/compare/backend-v0.9.31...backend-v0.9.32) (2026-12-07)


### Features

* **mcp:** support tools provided by open MCP apps ([#483](https://github.com/keurcien/auxilia/issues/483)) ([4c6b314](https://github.com/keurcien/auxilia/commit/4c6b3148dfdeaa6c9d9ae787fb15719473bb5b2f))

## [0.9.31](https://github.com/keurcien/auxilia/compare/backend-v0.9.30...backend-v0.9.31) (2026-11-23)


### Bug Fixes

* **runtime:** pin ToolStrategy for agent structured output ([#478](https://github.com/keurcien/auxilia/issues/478)) ([0bb567f](https://github.com/keurcien/auxilia/commit/0bb567f0027777221773d7c3b903ea3b9faf8539))

## [0.9.30](https://github.com/keurcien/auxilia/compare/backend-v0.9.29...backend-v0.9.30) (2026-11-23)


### Bug Fixes

* **runtime:** log server errors that are turned into responses ([#476](https://github.com/keurcien/auxilia/issues/476)) ([11be441](https://github.com/keurcien/auxilia/commit/11be441834e2c1f6851110857f953a9a3c77c74d))

## [0.9.29](https://github.com/keurcien/auxilia/compare/backend-v0.9.28...backend-v0.9.29) (2026-11-23)


### Dependencies

* **backend:** upgrade langchain, langgraph and deepagents ([#473](https://github.com/keurcien/auxilia/issues/473)) ([b861545](https://github.com/keurcien/auxilia/commit/b861545f176444c70c4a7ac79ca7e40394a001c3))
* **backend:** upgrade web, MCP and database packages ([#472](https://github.com/keurcien/auxilia/issues/472)) ([64b938b](https://github.com/keurcien/auxilia/commit/64b938bbf38c0140e1321c43c170abfa59c2170c))

## [0.9.28](https://github.com/keurcien/auxilia/compare/backend-v0.9.27...backend-v0.9.28) (2026-11-19)


### Features

* **mcp:** identify the client as auxilia to MCP servers ([#466](https://github.com/keurcien/auxilia/issues/466)) ([9380f4d](https://github.com/keurcien/auxilia/commit/9380f4d096b9c1d36b6599d4358080aa86701b52))
* **runs:** stream a run's events over a single request ([#469](https://github.com/keurcien/auxilia/issues/469)) ([71eb960](https://github.com/keurcien/auxilia/commit/71eb960faf6303e92d7ab414dc453eda15f5a17e))

## [0.9.27](https://github.com/keurcien/auxilia/compare/backend-v0.9.26...backend-v0.9.27) (2026-11-16)


### Features

* **runs:** close idle stream sessions after a timeout ([#464](https://github.com/keurcien/auxilia/issues/464)) ([db463d9](https://github.com/keurcien/auxilia/commit/db463d922ee7299983182818863870d3b1cb8c64))


### Bug Fixes

* **runtime:** isolate structured output formatting from work tools ([#461](https://github.com/keurcien/auxilia/issues/461)) ([f7eb6d5](https://github.com/keurcien/auxilia/commit/f7eb6d54588afc97751fcaf99ea00aa9796a94ca))
* **runtime:** stop thread history from hanging on the subagent description fallback ([#462](https://github.com/keurcien/auxilia/issues/462)) ([7366a5a](https://github.com/keurcien/auxilia/commit/7366a5aadf38204d12f9a2bf061dd073e39c4905))

## [0.9.26](https://github.com/keurcien/auxilia/compare/backend-v0.9.25...backend-v0.9.26) (2026-11-06)


### Features

* **langfuse:** review config and label in a dialog before publishing ([#457](https://github.com/keurcien/auxilia/issues/457)) ([ba6e9fd](https://github.com/keurcien/auxilia/commit/ba6e9fd0f3a7c2c8f5cf58cf225f7573fbdfa299))

## [0.9.25](https://github.com/keurcien/auxilia/compare/backend-v0.9.24...backend-v0.9.25) (2026-11-06)


### Bug Fixes

* **slack:** require a mention to activate channel threads ([#454](https://github.com/keurcien/auxilia/issues/454)) ([4bc326b](https://github.com/keurcien/auxilia/commit/4bc326b5b3d1492908a33580082bf4dd7a52d15c))

## [0.9.24](https://github.com/keurcien/auxilia/compare/backend-v0.9.23...backend-v0.9.24) (2026-11-05)


### Features

* **slack:** search all accessible agents and import existing thread context ([d9925f4](https://github.com/keurcien/auxilia/commit/d9925f479bc645b85df214bc37cf56286aec35ba))

## [0.9.23](https://github.com/keurcien/auxilia/compare/backend-v0.9.22...backend-v0.9.23) (2026-10-28)


### Performance Improvements

* **runs:** wake the dispatcher and stream sessions through Redis ([#447](https://github.com/keurcien/auxilia/issues/447)) ([1fc9046](https://github.com/keurcien/auxilia/commit/1fc9046df581640780c5bcb95d09b987e3d0891a))

## [0.9.22](https://github.com/keurcien/auxilia/compare/backend-v0.9.21...backend-v0.9.22) (2026-10-27)


### Features

* **mcp:** answer MCP elicitation requests in the chat ([#444](https://github.com/keurcien/auxilia/issues/444)) ([dcc6f82](https://github.com/keurcien/auxilia/commit/dcc6f82c2833827704a76c08f921f0d5769b04b3))

## [0.9.21](https://github.com/keurcien/auxilia/compare/backend-v0.9.20...backend-v0.9.21) (2026-10-27)


### Bug Fixes

* **artifacts:** restore the presented file when it shares a timestamp with its attachment ([#440](https://github.com/keurcien/auxilia/issues/440)) ([afe2c40](https://github.com/keurcien/auxilia/commit/afe2c40ddd944147812f12484e64d4c9735d155f))
* **attachments:** create /workspace/files, and let the agent present edited attachments ([#435](https://github.com/keurcien/auxilia/issues/435)) ([ef00da3](https://github.com/keurcien/auxilia/commit/ef00da36d8dfc6324ba2a3aa2297c9e72bfe3de1))
* **attachments:** keep host notices out of the chat and in regenerations ([#438](https://github.com/keurcien/auxilia/issues/438)) ([4e53e60](https://github.com/keurcien/auxilia/commit/4e53e6007151c7df2c0357f1ff933b2d1ea95d65))

## [0.9.20](https://github.com/keurcien/auxilia/compare/backend-v0.9.19...backend-v0.9.20) (2026-10-23)


### Features

* **attachments:** place chat attachments on the sandbox disk ([#433](https://github.com/keurcien/auxilia/issues/433)) ([ade63cc](https://github.com/keurcien/auxilia/commit/ade63ccf25d405a06c61626bff8ee45c6f6a9dac))

## [0.9.19](https://github.com/keurcien/auxilia/compare/backend-v0.9.18...backend-v0.9.19) (2026-10-21)


### Features

* **runtime:** accept output schema for async runs ([#431](https://github.com/keurcien/auxilia/issues/431)) ([be7bad9](https://github.com/keurcien/auxilia/commit/be7bad9dada180c5e1f5e4af2a00fcdb0dcef593))

## [0.9.18](https://github.com/keurcien/auxilia/compare/backend-v0.9.17...backend-v0.9.18) (2026-10-19)


### Features

* **artifacts:** preview JSON, Python and JavaScript files with syntax highlighting ([#429](https://github.com/keurcien/auxilia/issues/429)) ([ea77c1f](https://github.com/keurcien/auxilia/commit/ea77c1f5f40c2b75718f24b955f155b6847c18bf))

## [0.9.17](https://github.com/keurcien/auxilia/compare/backend-v0.9.16...backend-v0.9.17) (2026-10-17)


### Features

* **artifacts:** edit presentations in place, from the panel and the agent ([#420](https://github.com/keurcien/auxilia/issues/420)) ([84d2a06](https://github.com/keurcien/auxilia/commit/84d2a069cb74dc3112741b146408a20ea22e32bd))
* **skills:** sync applies upstream skill updates directly ([#424](https://github.com/keurcien/auxilia/issues/424)) ([cd5c223](https://github.com/keurcien/auxilia/commit/cd5c223be3b105ed0a5ce3b75a427e4b787d09fa))


### Bug Fixes

* **auth:** return to the original page after sign-in, and keep active users signed in ([#423](https://github.com/keurcien/auxilia/issues/423)) ([5098d9b](https://github.com/keurcien/auxilia/commit/5098d9b3d6cf4ff20254234126557b1c91e8fab2))

## [0.9.16](https://github.com/keurcien/auxilia/compare/backend-v0.9.15...backend-v0.9.16) (2026-10-16)


### Features

* **chat:** queue messages while the agent runs, with send now ([#421](https://github.com/keurcien/auxilia/issues/421)) ([1a048d8](https://github.com/keurcien/auxilia/commit/1a048d834835f2ef743e30eb2318ebdc83fcefee))

## [0.9.15](https://github.com/keurcien/auxilia/compare/backend-v0.9.14...backend-v0.9.15) (2026-10-14)


### Features

* **costs:** live thread cost in the chat model pill, with USD catalog prices ([#406](https://github.com/keurcien/auxilia/issues/406)) ([b63322a](https://github.com/keurcien/auxilia/commit/b63322a189ded56be5767512d1486265bc71f1de))


### Bug Fixes

* **runtime:** enable Anthropic prompt caching for agents without a sandbox ([#417](https://github.com/keurcien/auxilia/issues/417)) ([1318b82](https://github.com/keurcien/auxilia/commit/1318b82d480d7125e5615177ca75abc6e9a7e4bc))

## [0.9.14](https://github.com/keurcien/auxilia/compare/backend-v0.9.13...backend-v0.9.14) (2026-10-14)


### Bug Fixes

* **langfuse:** list enabled tools in the published MCP config ([#415](https://github.com/keurcien/auxilia/issues/415)) ([0c207ee](https://github.com/keurcien/auxilia/commit/0c207ee84beaacfee7f38dd307f400bfdad51445))

## [0.9.13](https://github.com/keurcien/auxilia/compare/backend-v0.9.12...backend-v0.9.13) (2026-10-14)


### Features

* **langfuse:** publish the agent's MCP servers in the prompt config ([#410](https://github.com/keurcien/auxilia/issues/410)) ([28b1d33](https://github.com/keurcien/auxilia/commit/28b1d331ca4c88615d8156aa000078fa4a2703ec))

## [0.9.12](https://github.com/keurcien/auxilia/compare/backend-v0.9.11...backend-v0.9.12) (2026-10-14)


### Features

* **agents:** version agent instructions in Langfuse ([#408](https://github.com/keurcien/auxilia/issues/408)) ([b9687a9](https://github.com/keurcien/auxilia/commit/b9687a93a2eba0e9b74001be4aeea877ebaaf654))

## [0.9.11](https://github.com/keurcien/auxilia/compare/backend-v0.9.10...backend-v0.9.11) (2026-10-13)


### Features

* **artifacts:** run HTML artifact scripts, with configurable CDN sources ([#403](https://github.com/keurcien/auxilia/issues/403)) ([c153e8e](https://github.com/keurcien/auxilia/commit/c153e8ea6ea33570ceba61fe897c50c2992bdada))
* **models:** add Muse Wonder and Gemini 4 Argon, enable Meta vision, structured output and effort ([#404](https://github.com/keurcien/auxilia/issues/404)) ([e8db65a](https://github.com/keurcien/auxilia/commit/e8db65a1f433077b410a1e8fd31705b61a095686))

## [0.9.10](https://github.com/keurcien/auxilia/compare/backend-v0.9.9...backend-v0.9.10) (2026-10-12)


### Features

* **artifacts:** export PPTX artifacts to Google Slides ([#401](https://github.com/keurcien/auxilia/issues/401)) ([816d0db](https://github.com/keurcien/auxilia/commit/816d0db7d3114d7d323793371b5028e93ad483a3))

## [0.9.9](https://github.com/keurcien/auxilia/compare/backend-v0.9.8...backend-v0.9.9) (2026-10-12)


### Features

* **artifacts:** keyless GCS storage via ADC ([#399](https://github.com/keurcien/auxilia/issues/399)) ([4743446](https://github.com/keurcien/auxilia/commit/47434462ce61d00643e2b4c69c882b23fea3ae27))

## [0.9.8](https://github.com/keurcien/auxilia/compare/backend-v0.9.7...backend-v0.9.8) (2026-10-12)


### Features

* **artifacts:** chat artifact previews with optional S3 persistence ([#398](https://github.com/keurcien/auxilia/issues/398)) ([94979e1](https://github.com/keurcien/auxilia/commit/94979e1e0d5de53362688593a023d0a6a5564aa6))


### Bug Fixes

* **models:** Update list ([#395](https://github.com/keurcien/auxilia/issues/395)) ([37a7a15](https://github.com/keurcien/auxilia/commit/37a7a15b7ddb25b8a1691f9401ab61ba3cccc395))

## [0.9.7](https://github.com/keurcien/auxilia/compare/backend-v0.9.6...backend-v0.9.7) (2026-10-09)


### Features

* **agents:** let agent editors manage subagents ([#392](https://github.com/keurcien/auxilia/issues/392)) ([0cd8f03](https://github.com/keurcien/auxilia/commit/0cd8f036864febcbf20543d5570a77b8e65edf64))
* **mcp:** add Puppetflow to server catalog ([#389](https://github.com/keurcien/auxilia/issues/389)) ([104eb86](https://github.com/keurcien/auxilia/commit/104eb86c768da9d1419779bc0ef58e4718e409b1))

## [0.9.6](https://github.com/keurcien/auxilia/compare/backend-v0.9.5...backend-v0.9.6) (2026-09-28)


### Bug Fixes

* **tracing:** propagate session attributes through optional adapters ([#384](https://github.com/keurcien/auxilia/issues/384)) ([9cee060](https://github.com/keurcien/auxilia/commit/9cee060363b910a7be9a6ff5dce05539d56d67ec))

## [0.9.5](https://github.com/keurcien/auxilia/compare/backend-v0.9.4...backend-v0.9.5) (2026-09-28)


### Dependencies

* **backend:** upgrade Langfuse to 4.15.6 ([#385](https://github.com/keurcien/auxilia/issues/385)) ([b6c57f7](https://github.com/keurcien/auxilia/commit/b6c57f77b2e6cd715db44d7735bd745e7bc6f80c))


### Code Refactoring

* **agents:** fold subagent and sandbox bindings into the agent aggregate ([#382](https://github.com/keurcien/auxilia/issues/382)) ([5068c88](https://github.com/keurcien/auxilia/commit/5068c883ada9dad4131cf3e12cda28254a0f0def))
* **agents:** move the mcp/sandbox → agents reach-ins and the thread delete to the routers ([#383](https://github.com/keurcien/auxilia/issues/383)) ([f7902e4](https://github.com/keurcien/auxilia/commit/f7902e4c2ffc49a6292e8a47602c97bc0ad15618))
* **runtime:** move execution code into app/runtime ([#380](https://github.com/keurcien/auxilia/issues/380)) ([859e80f](https://github.com/keurcien/auxilia/commit/859e80f792faacdd9da92739b8510f9c38f6684c))

## [0.9.4](https://github.com/keurcien/auxilia/compare/backend-v0.9.3...backend-v0.9.4) (2026-09-25)


### Bug Fixes

* **runs:** stop stream sessions from reloading the whole run history every second ([#366](https://github.com/keurcien/auxilia/issues/366)) ([3d66932](https://github.com/keurcien/auxilia/commit/3d66932eb599bf18e09d21c64abd379c3dd37e06))

## [0.9.3](https://github.com/keurcien/auxilia/compare/backend-v0.9.2...backend-v0.9.3) (2026-09-23)


### Bug Fixes

* **models:** use Responses for all native OpenAI models ([#356](https://github.com/keurcien/auxilia/issues/356)) ([40dfece](https://github.com/keurcien/auxilia/commit/40dfececb951ce9972d29f046062e2c3150519f1))

## [0.9.2](https://github.com/keurcien/auxilia/compare/backend-v0.9.1...backend-v0.9.2) (2026-09-23)


### Bug Fixes

* **docker:** avoid duplicating the venv layer via chown -R ([#354](https://github.com/keurcien/auxilia/issues/354)) ([cde58c8](https://github.com/keurcien/auxilia/commit/cde58c864b0f03d58737d92e7f139df7e9f33f5f))

## [0.9.1](https://github.com/keurcien/auxilia/compare/backend-v0.9.0...backend-v0.9.1) (2026-09-22)


### Bug Fixes

* préserver les arguments MCP optionnels avec Responses ([#347](https://github.com/keurcien/auxilia/issues/347)) ([f875371](https://github.com/keurcien/auxilia/commit/f87537121511ff3ecb7a98a227df85f0537e3e09))
* **runs:** release auth connection before run lookups ([#352](https://github.com/keurcien/auxilia/issues/352)) ([b8d0faf](https://github.com/keurcien/auxilia/commit/b8d0faf1da2e3f221b05f2d5ded07c433b1f2dc6))

## [0.9.0](https://github.com/keurcien/auxilia/compare/backend-v0.8.6...backend-v0.9.0) (2026-09-21)


### ⚠ BREAKING CHANGES

* **skills:** the `create_sandbox` / `connect_sandbox` tools are gone; sandboxes are opened by the runtime, never by the model.

### Features

* **logging:** add optional GCP structured log format ([#341](https://github.com/keurcien/auxilia/issues/341)) ([eccb568](https://github.com/keurcien/auxilia/commit/eccb56835e17ff27fe140829f32ab8f250c59df7))
* **skills:** skill library sourced from git repositories, one skill set per agent graph ([#321](https://github.com/keurcien/auxilia/issues/321)) ([7a76e69](https://github.com/keurcien/auxilia/commit/7a76e692c4a258afdd3aa17a4be297274a32fc1e))


### Reverts

* **mcp:** drop BigQuery debugging, logging and IP pinning ([#342](https://github.com/keurcien/auxilia/issues/342)) ([2f2d432](https://github.com/keurcien/auxilia/commit/2f2d43235eae4b0241cea45c9776dbfec9ea9dd2))

## [0.8.6](https://github.com/keurcien/auxilia/compare/backend-v0.8.5...backend-v0.8.6) (2026-09-15)


### Bug Fixes

* **mcp:** allow optional BigQuery destination IP pinning ([#338](https://github.com/keurcien/auxilia/issues/338)) ([8b0d067](https://github.com/keurcien/auxilia/commit/8b0d067a7ed6565d7f85b9e97c7ffea4f081716e))

## [0.8.5](https://github.com/keurcien/auxilia/compare/backend-v0.8.4...backend-v0.8.5) (2026-09-14)


### Bug Fixes

* **mcp:** add scoped BigQuery request diagnostic ([905a910](https://github.com/keurcien/auxilia/commit/905a910e0b44c37d24ac9a2ab188e2fda44e4ed3))

## [0.8.4](https://github.com/keurcien/auxilia/compare/backend-v0.8.3...backend-v0.8.4) (2026-09-14)


### Bug Fixes

* **mcp:** log the server's own error body on a non-2xx MCP response ([#334](https://github.com/keurcien/auxilia/issues/334)) ([e7950bd](https://github.com/keurcien/auxilia/commit/e7950bdf24807f03822e51677a163fd196c04845))

## [0.8.3](https://github.com/keurcien/auxilia/compare/backend-v0.8.2...backend-v0.8.3) (2026-09-14)


### Bug Fixes

* **mcp:** add a stdout log handler so DEBUG transport logs surface ([#332](https://github.com/keurcien/auxilia/issues/332)) ([8d0dce4](https://github.com/keurcien/auxilia/commit/8d0dce4c975ae94ae2f24bc747bef095bd30a761))

## [0.8.2](https://github.com/keurcien/auxilia/compare/backend-v0.8.1...backend-v0.8.2) (2026-09-14)


### Bug Fixes

* **mcp:** confirm transport debug logging is active at startup ([#330](https://github.com/keurcien/auxilia/issues/330)) ([292c4a5](https://github.com/keurcien/auxilia/commit/292c4a5849334aa209f53a355be6e01a2d930760))

## [0.8.1](https://github.com/keurcien/auxilia/compare/backend-v0.8.0...backend-v0.8.1) (2026-09-14)


### Features

* **mcp:** migrate to MCP SDK v2, FastMCP client and langchain.mcp ([#328](https://github.com/keurcien/auxilia/issues/328)) ([4bbe6b3](https://github.com/keurcien/auxilia/commit/4bbe6b38054e6b7d5299447e2c6321ad9349bda1))


### Bug Fixes

* **mcp:** drop stored OAuth tokens when the AS rejects a refresh ([#327](https://github.com/keurcien/auxilia/issues/327)) ([c503717](https://github.com/keurcien/auxilia/commit/c5037172ebaa409cbb439c41c29e2fad79497e70))


### Code Refactoring

* **web:** resource modules, API import boundary and useThreadSession ([#325](https://github.com/keurcien/auxilia/issues/325)) ([62f6f1c](https://github.com/keurcien/auxilia/commit/62f6f1c45c49361af4cb53d5f779d3442cd7f5fa))

## [0.8.0](https://github.com/keurcien/auxilia/compare/backend-v0.7.0...backend-v0.8.0) (2026-09-11)


### ⚠ BREAKING CHANGES

* **threads:** `GET /threads/{id}` no longer returns `values`, `interrupted`, `interrupt_value` or `interrupt_id`; hydrate from `GET /threads/{id}/state`. Non-app MCP tools no longer carry `structured_content` in their ToolMessage artifact.

### Features

* **threads:** bound tool results in snapshots, cap MCP artifacts, load outputs on demand ([#322](https://github.com/keurcien/auxilia/issues/322)) ([206c243](https://github.com/keurcien/auxilia/commit/206c243c3281ccc5fe8dce089d78cb53a22a5871))

## [0.7.0](https://github.com/keurcien/auxilia/compare/backend-v0.6.0...backend-v0.7.0) (2026-09-06)


### ⚠ BREAKING CHANGES

* **agents:** sandbox agents lose ~4KB of deepagents prompt fragments and the long `task` description, `write_file` now overwrites existing files, and a recursive sandbox-scoped `delete` tool is exposed. Existing threads see a one-time system prompt change.

### Features

* **agents:** upgrade to deepagents 0.7 with lean harness prompts ([#319](https://github.com/keurcien/auxilia/issues/319)) ([4522df3](https://github.com/keurcien/auxilia/commit/4522df37fd489bf5b7f1e6170fe305f369bae1fb))

## [0.6.0](https://github.com/keurcien/auxilia/compare/backend-v0.5.5...backend-v0.6.0) (2026-09-05)


### ⚠ BREAKING CHANGES

* **agents:** POST /threads/{id}/runs/stream and GET /threads/{id}/runs/{run_id}/stream are removed (use the protocol endpoints /threads/{id}/commands + /threads/{id}/stream/events); the `messages` field of GET /threads/{id} (AI SDK UIMessage shape) is removed.

### Features

* **agents:** subagent tool approvals (HITL) surface and resume like the parent's ([#317](https://github.com/keurcien/auxilia/issues/317)) ([ddc00fc](https://github.com/keurcien/auxilia/commit/ddc00fccce6ede374f8dbb26209795b6370444d8))
* **agents:** worker-native Agent Streaming Protocol, legacy SSE removed ([#313](https://github.com/keurcien/auxilia/issues/313)) ([a05cf12](https://github.com/keurcien/auxilia/commit/a05cf127b9a1ee45efbf4d47d9d15d17bf648c54))
* **chat:** render the conversation from @langchain/react views, reasoning on the chain rail ([#315](https://github.com/keurcien/auxilia/issues/315)) ([766d123](https://github.com/keurcien/auxilia/commit/766d123f4f6da73efd06dac5241feeaa8f009389))

## [0.5.5](https://github.com/keurcien/auxilia/compare/backend-v0.5.4...backend-v0.5.5) (2026-09-02)


### Features

* **agents:** checkpoint-keyed HITL approvals via interrupt ids ([#307](https://github.com/keurcien/auxilia/issues/307)) ([4982321](https://github.com/keurcien/auxilia/commit/4982321c242e15af9030a6f7db0613a57d9e64f1))
* **backend:** Agent Streaming Protocol endpoints — delta-based streaming facade ([#311](https://github.com/keurcien/auxilia/issues/311)) ([8193b9a](https://github.com/keurcien/auxilia/commit/8193b9a5eb411786b13d01a2704d5a373ae864f6))
* **web:** migrate chat streaming to @langchain/react + Agent Streaming Protocol ([#312](https://github.com/keurcien/auxilia/issues/312)) ([590eeb8](https://github.com/keurcien/auxilia/commit/590eeb8a6677295d54ad0e1b562939f0ddd06d83))


### Bug Fixes

* **backend:** Phase 3 part 2 — exception mapping, query slimming, purge ordering ([#305](https://github.com/keurcien/auxilia/issues/305)) ([53a320e](https://github.com/keurcien/auxilia/commit/53a320e6d7318544a8938051c3bba823ca6d97f8))


### Performance Improvements

* **web:** cut streaming memory churn — memoized conversation body, SDK throttle, values trim ([#310](https://github.com/keurcien/auxilia/issues/310)) ([720e1ac](https://github.com/keurcien/auxilia/commit/720e1ac70ac94f01d26a9f6b4fa90e2915e08e4b))


### Code Refactoring

* **agents:** typed event envelopes for run delivery ([#308](https://github.com/keurcien/auxilia/issues/308)) ([1a07ad6](https://github.com/keurcien/auxilia/commit/1a07ad694318aba219918a9f6a9b824bda1ac848))

## [0.5.4](https://github.com/keurcien/auxilia/compare/backend-v0.5.3...backend-v0.5.4) (2026-08-31)


### Bug Fixes

* **backend:** CI, type checking, and Phase 0 cleanup ([#297](https://github.com/keurcien/auxilia/issues/297)) ([50018b1](https://github.com/keurcien/auxilia/commit/50018b1e5998f80740b5e43142f4effb90f126d0))
* **backend:** Phase 1 hot path & stability ([#299](https://github.com/keurcien/auxilia/issues/299)) ([2679c41](https://github.com/keurcien/auxilia/commit/2679c4164b8e91bda2863a43625e4cbf3df6d34d))
* **backend:** Phase 3 — permission gate, MCP auth dispatch, explicit OAuth ([#304](https://github.com/keurcien/auxilia/issues/304)) ([d246094](https://github.com/keurcien/auxilia/commit/d2460947d4d94bd9e80ee3c5ff3c4d7139e03e5a))


### Code Refactoring

* **agents:** unify the runtime on create_agent with an explicit middleware stack ([#303](https://github.com/keurcien/auxilia/issues/303)) ([0bab267](https://github.com/keurcien/auxilia/commit/0bab2674701d44617359ad0bc071b1c482003911))

## [0.5.3](https://github.com/keurcien/auxilia/compare/backend-v0.5.2...backend-v0.5.3) (2026-08-28)


### Bug Fixes

* render user profile pictures everywhere a person is shown ([#295](https://github.com/keurcien/auxilia/issues/295)) ([7bc3b72](https://github.com/keurcien/auxilia/commit/7bc3b72fa6864868eca5df544882ac73725750ea))

## [0.5.2](https://github.com/keurcien/auxilia/compare/backend-v0.5.1...backend-v0.5.2) (2026-08-27)


### Features

* **agents:** persistent run errors, recovery middleware, and langchain 1.3 ([#292](https://github.com/keurcien/auxilia/issues/292)) ([2e8766e](https://github.com/keurcien/auxilia/commit/2e8766e66d1ba2c0672a915518d69dd9282e1c12))
* **models:** user-configurable reasoning effort per model ([#294](https://github.com/keurcien/auxilia/issues/294)) ([66d21ad](https://github.com/keurcien/auxilia/commit/66d21ada355c5dbe414205b29d2f88d59cf6dc13))

## [0.5.1](https://github.com/keurcien/auxilia/compare/backend-v0.5.0...backend-v0.5.1) (2026-08-22)


### Bug Fixes

* **backend:** linearize sandbox migrations onto the picture_url head ([#285](https://github.com/keurcien/auxilia/issues/285)) ([98694b7](https://github.com/keurcien/auxilia/commit/98694b766fef61997170d3df245aafedd53ba449))

## [0.5.0](https://github.com/keurcien/auxilia/compare/backend-v0.4.41...backend-v0.5.0) (2026-08-22)


### ⚠ BREAKING CHANGES

* **sandbox:** agents.has_code_interpreter and the SANDBOX_* / OPEN_SANDBOX_* / CLOUD_RUN_SANDBOX_* env vars are removed. The migration converts an env-configured deployment into a registry row and rebinds flagged agents automatically when the env vars are still present at upgrade time.

### Features

* **sandbox:** workspace sandbox registry with per-agent bindings ([#284](https://github.com/keurcien/auxilia/issues/284)) ([61fb930](https://github.com/keurcien/auxilia/commit/61fb930791b00c92f227735bf79230ad436fb678))

## [0.4.41](https://github.com/keurcien/auxilia/compare/backend-v0.4.40...backend-v0.4.41) (2026-08-21)


### Features

* **users:** store SSO profile pictures and show avatars in users table ([#278](https://github.com/keurcien/auxilia/issues/278)) ([8a8cfdd](https://github.com/keurcien/auxilia/commit/8a8cfdd32c7be119f694b13e1c0bf71feed91c4a))

## [0.4.40](https://github.com/keurcien/auxilia/compare/backend-v0.4.39...backend-v0.4.40) (2026-08-21)


### Features

* **catalog:** add Cloud Logging, Team Tailor and TikTok MCP servers ([#275](https://github.com/keurcien/auxilia/issues/275)) ([0471dc7](https://github.com/keurcien/auxilia/commit/0471dc732109caa65976442e1579b268cf4e7d49))

## [0.4.39](https://github.com/keurcien/auxilia/compare/backend-v0.4.38...backend-v0.4.39) (2026-08-21)


### Dependencies

* **backend:** upgrade langfuse SDK to v4 ([#272](https://github.com/keurcien/auxilia/issues/272)) ([0460a0b](https://github.com/keurcien/auxilia/commit/0460a0b4d81b99d2e1872f1cf01002bfa2c76a2b))

## [0.4.38](https://github.com/keurcien/auxilia/compare/backend-v0.4.37...backend-v0.4.38) (2026-08-20)


### Performance Improvements

* **agents:** drop instructions and tool maps from the list response ([#267](https://github.com/keurcien/auxilia/issues/267)) ([69be828](https://github.com/keurcien/auxilia/commit/69be828b5a0e8c2e9ff5aec69744eb9403cb0102))
* **api:** gzip JSON responses ([#268](https://github.com/keurcien/auxilia/issues/268)) ([9b7dd3d](https://github.com/keurcien/auxilia/commit/9b7dd3daffd237e72f3b34192f217b73dced7970))

## [0.4.37](https://github.com/keurcien/auxilia/compare/backend-v0.4.36...backend-v0.4.37) (2026-08-19)


### Bug Fixes

* **agents:** persist MCP tool maps the editor UI already shows ([#262](https://github.com/keurcien/auxilia/issues/262)) ([6b75edd](https://github.com/keurcien/auxilia/commit/6b75edddf164bda210066a08ed5f8c0e8578c22d))

## [0.4.36](https://github.com/keurcien/auxilia/compare/backend-v0.4.35...backend-v0.4.36) (2026-08-17)


### Code Refactoring

* **mcp:** serve the official server catalog from the CDN ([#258](https://github.com/keurcien/auxilia/issues/258)) ([61a4b5c](https://github.com/keurcien/auxilia/commit/61a4b5cb7387a759d0521f142d355a05155a5ae6))

## [0.4.35](https://github.com/keurcien/auxilia/compare/backend-v0.4.34...backend-v0.4.35) (2026-08-16)


### Bug Fixes

* **meta:** 1.2 ([#245](https://github.com/keurcien/auxilia/issues/245)) ([785475b](https://github.com/keurcien/auxilia/commit/785475bea43ca43496658adb398a997291d566da))

## [0.4.34](https://github.com/keurcien/auxilia/compare/backend-v0.4.33...backend-v0.4.34) (2026-08-14)


### Features

* Petrol Mono redesign — app pages, docs, and MCP connection management ([#246](https://github.com/keurcien/auxilia/issues/246)) ([1014a4b](https://github.com/keurcien/auxilia/commit/1014a4b0ef978be517165c511b8e481e35d8b992))

## [0.4.33](https://github.com/keurcien/auxilia/compare/backend-v0.4.32...backend-v0.4.33) (2026-07-29)


### Bug Fixes

* **oom:** Only load when needed ([#243](https://github.com/keurcien/auxilia/issues/243)) ([867b2a3](https://github.com/keurcien/auxilia/commit/867b2a35e7f7e979b161036ec5646c8f5a84de9b))

## [0.4.32](https://github.com/keurcien/auxilia/compare/backend-v0.4.31...backend-v0.4.32) (2026-07-23)


### Features

* **auth:** add support for Google Application Default Credentials (ADC) fallback in model provider catalog ([#240](https://github.com/keurcien/auxilia/issues/240)) ([5fbdec6](https://github.com/keurcien/auxilia/commit/5fbdec689d8e5580ec72feac539529fe96ad053b))

## [0.4.31](https://github.com/keurcien/auxilia/compare/backend-v0.4.30...backend-v0.4.31) (2026-07-22)


### Features

* **models:** workspace default model ([#238](https://github.com/keurcien/auxilia/issues/238)) ([c15ad05](https://github.com/keurcien/auxilia/commit/c15ad05e361f2165c458956d050f1c5e54f25626))

## [0.4.30](https://github.com/keurcien/auxilia/compare/backend-v0.4.29...backend-v0.4.30) (2026-07-22)


### Features

* **sandbox:** cloud run sandbox provider via dedicated gateway service ([#237](https://github.com/keurcien/auxilia/issues/237)) ([6b6ee9c](https://github.com/keurcien/auxilia/commit/6b6ee9cf36913bf060a413d5d86dace50191be49))


### Bug Fixes

* **agents:** contain tool errors and reconnect dead MCP sessions ([#235](https://github.com/keurcien/auxilia/issues/235)) ([9743cb1](https://github.com/keurcien/auxilia/commit/9743cb1906e053dad68ed4800e6e46580d7e6799))

## [0.4.29](https://github.com/keurcien/auxilia/compare/backend-v0.4.28...backend-v0.4.29) (2026-07-21)


### Features

* **agents:** inject the thread date into the system prompt ([#233](https://github.com/keurcien/auxilia/issues/233)) ([0f93d47](https://github.com/keurcien/auxilia/commit/0f93d473207963e6ac8cfce5a93a5b28acea5e95))

## [0.4.28](https://github.com/keurcien/auxilia/compare/backend-v0.4.27...backend-v0.4.28) (2026-07-20)


### Features

* **models:** workspace model management with external whitelist ([#231](https://github.com/keurcien/auxilia/issues/231)) ([83be434](https://github.com/keurcien/auxilia/commit/83be434069d43438e1e5a5c0db22021567fd9d48))

## [0.4.27](https://github.com/keurcien/auxilia/compare/backend-v0.4.26...backend-v0.4.27) (2026-07-20)


### Bug Fixes

* **agents:** cut agent time-to-first-token ~9x ([#230](https://github.com/keurcien/auxilia/issues/230)) ([60a0970](https://github.com/keurcien/auxilia/commit/60a0970de753366b3e671d885bffc6d944305a44))
* **mcp:** discover AS metadata via path-aware OIDC for servers without PRM ([#228](https://github.com/keurcien/auxilia/issues/228)) ([9afbb72](https://github.com/keurcien/auxilia/commit/9afbb72494ddf72aaeea372a4b5840f41fe447db))

## [0.4.26](https://github.com/keurcien/auxilia/compare/backend-v0.4.25...backend-v0.4.26) (2026-07-18)


### Features

* **mcp:** connection testing, credential management, R2 icon CDN, and new official servers ([#224](https://github.com/keurcien/auxilia/issues/224)) ([c7e48e8](https://github.com/keurcien/auxilia/commit/c7e48e8254263858b3a9654c17b61f5e9b2ebb2f))

## [0.4.25](https://github.com/keurcien/auxilia/compare/backend-v0.4.24...backend-v0.4.25) (2026-07-17)


### Bug Fixes

* **agents:** seed MCP tool map on connect so explicit save persists all servers ([#222](https://github.com/keurcien/auxilia/issues/222)) ([aeaf515](https://github.com/keurcien/auxilia/commit/aeaf51544f36159b10a68e7bc842d2299b6f2d5e))

## [0.4.24](https://github.com/keurcien/auxilia/compare/backend-v0.4.23...backend-v0.4.24) (2026-07-17)


### Bug Fixes

* **agents:** drop tools on Meta formatting turn to prevent non-ASCII mojibake ([#219](https://github.com/keurcien/auxilia/issues/219)) ([be2a1ab](https://github.com/keurcien/auxilia/commit/be2a1ab2e0565fdb3697ae1346709d413af0602f))

## [0.4.23](https://github.com/keurcien/auxilia/compare/backend-v0.4.22...backend-v0.4.23) (2026-07-15)


### Bug Fixes

* **agents:** use provider-native json_schema for structured output on… ([#217](https://github.com/keurcien/auxilia/issues/217)) ([9bc0c5e](https://github.com/keurcien/auxilia/commit/9bc0c5e918ff418c1d7ee4533f41d5ef22d05da7))

## [0.4.22](https://github.com/keurcien/auxilia/compare/backend-v0.4.21...backend-v0.4.22) (2026-07-13)


### Features

* **agents:** explicit save with read/edit agent page ([#215](https://github.com/keurcien/auxilia/issues/215)) ([375e259](https://github.com/keurcien/auxilia/commit/375e25939668661aea8e3f69e11bafc050d68444))


### Bug Fixes

* **agents:** fail background runs fast on unauthorized MCP OAuth ([#208](https://github.com/keurcien/auxilia/issues/208)) ([e2e8a6a](https://github.com/keurcien/auxilia/commit/e2e8a6a223f31f3dd5d8b01d3536b5b2287b11d5))
* **observability:** make Langfuse timeout configurable ([#214](https://github.com/keurcien/auxilia/issues/214)) ([bf7e077](https://github.com/keurcien/auxilia/commit/bf7e077fc7b4dfc9530a58f68badb23907f077d4))

## [0.4.21](https://github.com/keurcien/auxilia/compare/backend-v0.4.20...backend-v0.4.21) (2026-07-11)


### Features

* **model:** add muse from meta ([#211](https://github.com/keurcien/auxilia/issues/211)) ([0771ba6](https://github.com/keurcien/auxilia/commit/0771ba6edc055420ef45e29f4e47fdb13d5a50bc))

## [0.4.20](https://github.com/keurcien/auxilia/compare/backend-v0.4.19...backend-v0.4.20) (2026-07-09)


### Bug Fixes

* **mcp:** request client_secret_post at dynamic client registration ([#206](https://github.com/keurcien/auxilia/issues/206)) ([a7e2248](https://github.com/keurcien/auxilia/commit/a7e224811de30f79510cb35ce45d05bc590ac095))

## [0.4.19](https://github.com/keurcien/auxilia/compare/backend-v0.4.18...backend-v0.4.19) (2026-07-08)


### Bug Fixes

* **agents:** gate runs on unauthorized subagent MCP OAuth before launch ([#203](https://github.com/keurcien/auxilia/issues/203)) ([d82cb75](https://github.com/keurcien/auxilia/commit/d82cb7571877ae5898a54f533f8f64e4425e1fb1))

## [0.4.18](https://github.com/keurcien/auxilia/compare/backend-v0.4.17...backend-v0.4.18) (2026-07-08)


### Features

* **model-providers:** add GLM 5.2 via OpenRouter with selectable rea… ([#197](https://github.com/keurcien/auxilia/issues/197)) ([6ec9138](https://github.com/keurcien/auxilia/commit/6ec9138598f00eb9ccb3cbf589f5f5382ae670f9))


### Bug Fixes

* **mcp:** pass MCP server id as str to OAuth token storage ([#201](https://github.com/keurcien/auxilia/issues/201)) ([376260e](https://github.com/keurcien/auxilia/commit/376260e415651d098d0930e38c2144d5db2f8687))

## [0.4.17](https://github.com/keurcien/auxilia/compare/backend-v0.4.16...backend-v0.4.17) (2026-07-08)


### Bug Fixes

* **db:** Better handling connection ([#198](https://github.com/keurcien/auxilia/issues/198)) ([eeb08e1](https://github.com/keurcien/auxilia/commit/eeb08e18d6ca8c7fbbf759d7e9acd1ac09484ebb))

## [0.4.16](https://github.com/keurcien/auxilia/compare/backend-v0.4.15...backend-v0.4.16) (2026-07-07)


### Features

* **runs:** move run records to Postgres + thread last-run status ([#194](https://github.com/keurcien/auxilia/issues/194)) ([fae7fd0](https://github.com/keurcien/auxilia/commit/fae7fd0696be338b4a83a41f3004360dcc7da56f))
* **runs:** react to run status changes in sidebar and run history ([#196](https://github.com/keurcien/auxilia/issues/196)) ([023a2e9](https://github.com/keurcien/auxilia/commit/023a2e92f77cae6bc0a13ddc843ffca94fe2d09f))


### Bug Fixes

* **agents:** bound Redis run memory and retry structured-output forma… ([#193](https://github.com/keurcien/auxilia/issues/193)) ([35e00d0](https://github.com/keurcien/auxilia/commit/35e00d0ff58818abc4a07f7c505f1c489fa8db64))

## [0.4.15](https://github.com/keurcien/auxilia/compare/backend-v0.4.14...backend-v0.4.15) (2026-07-06)


### Features

* **triggers:** scheduled agent runs ([#182](https://github.com/keurcien/auxilia/issues/182)) ([d987da9](https://github.com/keurcien/auxilia/commit/d987da917f48fa9c8f63809de5903f261d3eca12))

## [0.4.14](https://github.com/keurcien/auxilia/compare/backend-v0.4.13...backend-v0.4.14) (2026-07-06)


### Features

* **agents:** display agent owner on card and dialog ([#181](https://github.com/keurcien/auxilia/issues/181)) ([b2222cd](https://github.com/keurcien/auxilia/commit/b2222cdc075ec2c2f3ee6de7455c76ac04c4370f))


### Bug Fixes

* **agents:** validate structured output instead of returning empty results ([#179](https://github.com/keurcien/auxilia/issues/179)) ([ea59e38](https://github.com/keurcien/auxilia/commit/ea59e386b20ac9bc9cf27b8894584ebd56a2a21a))

## [0.4.13](https://github.com/keurcien/auxilia/compare/backend-v0.4.12...backend-v0.4.13) (2026-07-02)


### Features

* **model-providers:** disable Claude Opus models ([#174](https://github.com/keurcien/auxilia/issues/174)) ([f2afc5b](https://github.com/keurcien/auxilia/commit/f2afc5bdadbe9196e2f86765a22685741beefde1))
* organize agents list with tags ([#176](https://github.com/keurcien/auxilia/issues/176)) ([648e6ea](https://github.com/keurcien/auxilia/commit/648e6ea4fb4ee19fd4ac89db3df71bfcfa7a77c6))


### Bug Fixes

* address Cubic review comments from [#176](https://github.com/keurcien/auxilia/issues/176) ([#178](https://github.com/keurcien/auxilia/issues/178)) ([efc35d6](https://github.com/keurcien/auxilia/commit/efc35d69eea28ac3a1f8dca0650010b6bcd06500))
* **runs:** lower Redis run retention default from 24h to 1h ([#177](https://github.com/keurcien/auxilia/issues/177)) ([0171b50](https://github.com/keurcien/auxilia/commit/0171b50f0a931e61e41cbd884a2eed2d5f935e6e))

## [0.4.12](https://github.com/keurcien/auxilia/compare/backend-v0.4.11...backend-v0.4.12) (2026-06-30)


### Features

* teams for agent access ([#173](https://github.com/keurcien/auxilia/issues/173)) ([30552b7](https://github.com/keurcien/auxilia/commit/30552b79e49e170c88d2418bc9a1b77fe2b75b17))

## [0.4.11](https://github.com/keurcien/auxilia/compare/backend-v0.4.10...backend-v0.4.11) (2026-06-29)


### Bug Fixes

* **slack:** de-duplicate HITL tool header; keep quote bar on multi-line args ([#165](https://github.com/keurcien/auxilia/issues/165)) ([b1500bf](https://github.com/keurcien/auxilia/commit/b1500bf870842ca8ef31c3b271cf94605a235d50))

## [0.4.10](https://github.com/keurcien/auxilia/compare/backend-v0.4.9...backend-v0.4.10) (2026-06-29)


### Bug Fixes

* **slack:** durable-delivery follow-ups (tool output, errors, HITL header) ([#163](https://github.com/keurcien/auxilia/issues/163)) ([4e8b6fd](https://github.com/keurcien/auxilia/commit/4e8b6fdc004537e71adbc5680db1af33fe516728))

## [0.4.9](https://github.com/keurcien/auxilia/compare/backend-v0.4.8...backend-v0.4.9) (2026-06-29)


### Features

* **slack:** run Slack agent turns through the durable runtime ([#161](https://github.com/keurcien/auxilia/issues/161)) ([de4e017](https://github.com/keurcien/auxilia/commit/de4e01745ad538e826c39a95a1516804ed9f9167))

## [0.4.8](https://github.com/keurcien/auxilia/compare/backend-v0.4.7...backend-v0.4.8) (2026-06-29)


### Features

* **mcp:** hardcode Gmail OAuth scopes instead of PRM discovery ([#160](https://github.com/keurcien/auxilia/issues/160)) ([a4c719b](https://github.com/keurcien/auxilia/commit/a4c719b460dca8881fd1ef453b74384894707844))
* **threads:** rename threads from the sidebar ([#156](https://github.com/keurcien/auxilia/issues/156)) ([9f60eef](https://github.com/keurcien/auxilia/commit/9f60eef660d6faf67ce98d734d01b6171e50f5ea))


### Bug Fixes

* **threads:** restrict rename endpoint to title only ([#158](https://github.com/keurcien/auxilia/issues/158)) ([9183619](https://github.com/keurcien/auxilia/commit/9183619167f371962997f04b349cdd8f8ed03a8f))

## [0.4.7](https://github.com/keurcien/auxilia/compare/backend-v0.4.6...backend-v0.4.7) (2026-06-28)


### Features

* **agents:** durable Redis-backed agent runtime ([#153](https://github.com/keurcien/auxilia/issues/153)) ([72e6686](https://github.com/keurcien/auxilia/commit/72e668685d02c9746bc67fa60d4697f8289b4c91))

## [0.4.6](https://github.com/keurcien/auxilia/compare/backend-v0.4.5...backend-v0.4.6) (2026-06-26)


### Bug Fixes

* **web:** surface real tool error text; refactor(agents): collapse agent construction ([#144](https://github.com/keurcien/auxilia/issues/144)) ([e7fdc8e](https://github.com/keurcien/auxilia/commit/e7fdc8e0b82fcb0d52cf8b3c62bd02b4c5e0084e))

## [0.4.5](https://github.com/keurcien/auxilia/compare/backend-v0.4.4...backend-v0.4.5) (2026-06-25)


### Features

* **mcp:** discover OAuth scopes via PRM, drop tool-call 401 probe ([#135](https://github.com/keurcien/auxilia/issues/135)) ([a986e5f](https://github.com/keurcien/auxilia/commit/a986e5fbf3599b3008b4863d3e44ea5d9e8c13ff))


### Bug Fixes

* **mcp:** persist OAuth tokens after authorization-code grant ([#141](https://github.com/keurcien/auxilia/issues/141)) ([65c8029](https://github.com/keurcien/auxilia/commit/65c8029b1d640b4ac6e38eb0603f77bd2c468e9e))


### Code Refactoring

* **mcp:** tighten WebOAuthClientProvider toward the SDK ([#139](https://github.com/keurcien/auxilia/issues/139)) ([0d8a037](https://github.com/keurcien/auxilia/commit/0d8a037b69b86dc1f9b34b1584949e3787a6d6ce))

## [0.4.4](https://github.com/keurcien/auxilia/compare/backend-v0.4.3...backend-v0.4.4) (2026-06-22)


### Bug Fixes

* lint ([bbd9ab3](https://github.com/keurcien/auxilia/commit/bbd9ab3f69199c336e29ce0997ac5a385c8e8188))

## [0.4.3](https://github.com/keurcien/auxilia/compare/backend-v0.4.2...backend-v0.4.3) (2026-06-22)


### Features

* **agents:** add Archived tab with restore and permanent delete ([#130](https://github.com/keurcien/auxilia/issues/130)) ([f6bed78](https://github.com/keurcien/auxilia/commit/f6bed781c46120fa90cdabff86a51c485598aecf))


### Bug Fixes

* lint ([#132](https://github.com/keurcien/auxilia/issues/132)) ([9b5d502](https://github.com/keurcien/auxilia/commit/9b5d5026224659d2a4707659235286428f7daa72))

## [0.4.2](https://github.com/keurcien/auxilia/compare/backend-v0.4.1...backend-v0.4.2) (2026-06-20)


### Bug Fixes

* **mcp:** render Metabase interactive visualize_query MCP App ([#128](https://github.com/keurcien/auxilia/issues/128)) ([2bbc28c](https://github.com/keurcien/auxilia/commit/2bbc28c8ac9febaf291f7d35e52227df49347ed2))

## [0.4.1](https://github.com/keurcien/auxilia/compare/backend-v0.4.0...backend-v0.4.1) (2026-06-18)


### Code Refactoring

* **agents:** drop custom MCP tool-error wrapping for native handling ([#122](https://github.com/keurcien/auxilia/issues/122)) ([fc52af4](https://github.com/keurcien/auxilia/commit/fc52af4feca37f8ad8fd50d5d5c74b4a60bb3cc9))

## [0.4.0](https://github.com/keurcien/auxilia/compare/backend-v0.3.0...backend-v0.4.0) (2026-06-12)


### Features

* add color field to agents with pastel palette ([6b977ee](https://github.com/keurcien/auxilia/commit/6b977ee03410419c5853af8786dbcefdfcf1c31c))
* add subagent bindings with Deep Agents integration ([#63](https://github.com/keurcien/auxilia/issues/63)) ([c01eeea](https://github.com/keurcien/auxilia/commit/c01eeeac5bab6d59ec43d4ac26a14a59a8ad693c))
* agent thread history page + thread source ([#94](https://github.com/keurcien/auxilia/issues/94)) ([e9faa17](https://github.com/keurcien/auxilia/commit/e9faa17ab8da4104b661bf976e7b97144bdfbb82))
* allow archive agents ([#61](https://github.com/keurcien/auxilia/issues/61)) ([d6a04dc](https://github.com/keurcien/auxilia/commit/d6a04dc8dd8a4bd39ea988426d8bc8161423e8c7))
* dynamic default model selection  ([#1](https://github.com/keurcien/auxilia/issues/1)) ([75941a8](https://github.com/keurcien/auxilia/commit/75941a8c9e072c617ba12bd1442206f786e5ac60))
* enforce auth on agent routes and update related tests ([#92](https://github.com/keurcien/auxilia/issues/92)) ([65f3658](https://github.com/keurcien/auxilia/commit/65f3658fc70856247fb6adfc387ca30cb1c9886c))
* per-agent sandbox with code execution UI ([#68](https://github.com/keurcien/auxilia/issues/68)) ([ed007a5](https://github.com/keurcien/auxilia/commit/ed007a56e0281184330265875413ae74c9267ac9))


### Bug Fixes

* defer sandbox imports to avoid crash when opensandbox is not installed ([ef986b4](https://github.com/keurcien/auxilia/commit/ef986b4d24b46b95c290389126bc5275b31700ac))
* preserve subagents when parent agent has code execution ([#95](https://github.com/keurcien/auxilia/issues/95)) ([ed9ef3b](https://github.com/keurcien/auxilia/commit/ed9ef3b07b18c4747f8b3d49bede0e747c130f1d))
* remove client setup for DCR official MCP servers ([92aa1d2](https://github.com/keurcien/auxilia/commit/92aa1d28e494e199ff9435e8e33b4576add9ba36))
* scope HITL decisions to hanging tool calls only ([#93](https://github.com/keurcien/auxilia/issues/93)) ([5675fec](https://github.com/keurcien/auxilia/commit/5675fececc2b3fd8f0aece8b591b5f9a365d9fae))
* surface GraphRecursionError as a resumable AI message ([#97](https://github.com/keurcien/auxilia/issues/97)) ([00fcbe9](https://github.com/keurcien/auxilia/commit/00fcbe96a7ab0b1455f0a7e98ffd5eb5fa5d5299))
