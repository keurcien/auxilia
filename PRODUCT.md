# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

**Primary: business users who chat.** Non-technical teammates in a company that has deployed auxilia. They open a shared agent, ask it something in plain language, read the answer, and approve or reject the tool calls it asks permission for. They did not configure the agent and should not need to understand MCP, models or prompts to get value from it. When their needs conflict with anyone else's, the interface favours them.

Secondary audiences, in the same workspace:

- **Agent builders** (workspace editors): create and iterate on agents — instructions, MCP tools and per-tool rules, skills, subagents, scheduled triggers — and share them.
- **Workspace admins**: register MCP servers, model providers, sandboxes and skill sources once for everyone; manage users, roles, invites and agent permissions.

## Product Purpose

auxilia is an open-source, self-hosted web client for running MCP-powered AI agents as a team. An admin sets up MCP servers and agents once and the whole workspace shares them, instead of every teammate configuring their own assistant with their own prompts and credentials. Anyone can try an agent or build one without code; agents chat in the browser or in Slack, use internal tools through MCP, ask a human before sensitive actions, and run on schedules or in the background.

Success: a business user gets a useful, trustworthy answer from a shared agent without help, and the team closes the gaps (a missing tool, an outdated doc, messy data) that make agents unreliable.

## Positioning

The middle ground between "everyone has their own ChatGPT tab" and building a custom AI platform. Neighbouring MCP clients are single-user desktop apps; auxilia is multi-user, self-hosted and remote-MCP-only, with shared agents, workspace roles, per-agent permissions and per-tool human approval. All context reaches the model through MCP (skills, search, internal services), which keeps auxilia itself simple and keeps a company's documentation, data models and MCP servers portable to other agentic platforms. No LLM provider lock-in (Anthropic, OpenAI, Google, DeepSeek and others, switchable per agent).

## Operating Context

- Deployed by each company on its own infrastructure (Docker Compose: Next.js web, FastAPI backend, PostgreSQL, Redis). auxilia is open source first: the UI must work for any company and assume no particular customer's brand or content.
- Used during the working day alongside Slack and the company's SaaS tools (Notion, Linear, GitHub, HubSpot, BigQuery, Sentry…), reached as remote MCP servers with per-user OAuth.
- Chat is the core loop: a thread with one agent, streaming answers, tool-call steps summarised in plain language, inline approval of tool calls, artifacts. Runs are durable and survive a closed tab; triggered runs land in the thread list like any conversation.
- The same agents are reachable from Slack (agent picker and approval buttons in Block Kit).

## Capabilities and Constraints

- Agents: instructions, avatar, bound MCP servers, per-tool rule (always allow / needs approval / disabled), subagents, skills, optional code sandbox, model per thread.
- Workspace roles `member`, `editor`, `admin`; agent permission levels add `owner`; team-based access.
- Only remote (Streamable HTTP) MCP servers. API keys encrypted at rest; OAuth tokens stored per user.
- Scheduled triggers (cron + timezone), durable background runs, Langfuse observability, Slack integration, public API for invoking agents.
- Web app: Next.js App Router, React, Tailwind CSS, shadcn/ui; all client calls go through a backend proxy.
- Terminology in the product: agent, thread, MCP server, tool, skill, trigger, subagent, workspace.

## Brand Commitments

- Name: **auxilia**, always lowercase. Logo files: `docs/public/logo.svg`, `docs/public/logo-dark.svg`.
- Agents have generated avatars: a glossy 3D soft-box head with two eyes, tinted by the agent's colour (no accessories). Every agent uses the same head shape.
- Voice: plain language for non-technical readers — tool steps and errors are described in terms of what the agent is doing, not protocol or model internals.

## Evidence on Hand

- README and docs site (`docs/`, deployed at auxilia-docs.vercel.app) describe features and setup.
- A demo seed (`web`, `npm run demo:seed`) creates sample agents, MCP servers and teams for screenshots and testing.
- No customer logos, testimonials, usage numbers or case studies are on hand; future work must not invent them.

## Product Principles

1. **The chatting business user comes first.** Building and admin surfaces serve the person who just wants an answer; no screen they reach should require MCP or model knowledge.
2. **Trust is visible.** Show what an agent is doing and ask before it acts where the rules say so; never hide a tool call or its outcome.
3. **Configure once, share everywhere.** Prefer workspace-level setup that every user and agent reuses over per-user configuration.
4. **Stay simple; context lives in MCP.** Add capability through MCP servers and skills rather than special-purpose features in auxilia.
5. **Neutral and portable.** Open source and self-hosted: no lock-in to a provider, and nothing that assumes one company's content or brand.

## Accessibility & Inclusion

WCAG 2.2 AA is required: AA contrast, full keyboard access and visible focus, screen-reader support (including for streaming answers and approval prompts), and respect for `prefers-reduced-motion` (already honoured by the animated avatars).
