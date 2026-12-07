"use client";

import { useState } from "react";

const CLONE_COMMAND = "git clone https://github.com/keurcien/auxilia && cd auxilia && make up";

function CloneChip() {
	const [copied, setCopied] = useState(false);

	const copy = () => {
		void navigator.clipboard.writeText(CLONE_COMMAND).then(() => {
			setCopied(true);
			setTimeout(() => {
				setCopied(false);
			}, 2000);
		});
	};

	return (
		// Display and clipboard share CLONE_COMMAND — a reader copying the
		// visible text by hand must get the same runnable command.
		<span className="pm-clone-chip">
			<code>{CLONE_COMMAND}</code>
			<button type="button" className="pm-action" onClick={copy}>
				{copied ? "Copied" : "Copy"}
			</button>
		</span>
	);
}

export function LandingHero() {
	return (
		<div className="pm-hero">
			<p className="pm-hero-lead">The open-source MCP client for teams</p>
			<h1 className="pm-hero-title">
				Ship agents to your team, not to someone&apos;s laptop.
			</h1>
			<p className="pm-hero-sub">
				Register MCP servers once, define agents with guardrails, and run them
				in the browser, in Slack, or on a schedule — all on infrastructure you
				control.
			</p>
			<div className="pm-cta-row">
				<a href="/get-started" className="pm-action">
					Get started →
				</a>
				<CloneChip />
			</div>
		</div>
	);
}

const FEATURES = [
	{
		title: "Prompt, tools, subagents",
		text: "Coordinators dispatch work to specialized subagents, with streaming and checkpointing.",
	},
	{
		title: "Per-tool approval rules",
		text: "Always allow, needs approval, or disabled — approvals land in chat or Slack.",
	},
	{
		title: "Durable & scheduled",
		text: "Redis-backed runs survive the browser; cron triggers run agents in the background.",
	},
	{
		title: "Self-hosted, encrypted",
		text: "AES-GCM keys, Argon2 auth, per-user OAuth tokens — all in your own Postgres.",
	},
];

export function FeatureStrip() {
	return (
		<div className="pm-feature-strip">
			{FEATURES.map((feature) => (
				<div key={feature.title} className="pm-feature-cell">
					<div className="pm-feature-title">{feature.title}</div>
					<p className="pm-feature-text">{feature.text}</p>
				</div>
			))}
		</div>
	);
}

// `hue` is the agent colour the figure is tinted with.
const AGENT_CHIPS = [
	{ name: "Data analyst", hue: 161 },
	{ name: "Support orchestrator", hue: 249 },
	{ name: "Pricing analyst", hue: 44 },
];

export function AgentChips() {
	return (
		<div className="pm-agent-chips">
			<span className="pm-agent-chips-label">Agents in production</span>
			{AGENT_CHIPS.map((chip) => (
				<span key={chip.name} className="pm-agent-chip">
					<span
						className="pm-avatar"
						style={{ "--h": chip.hue }}
						aria-hidden="true"
					/>
					{chip.name}
				</span>
			))}
		</div>
	);
}
