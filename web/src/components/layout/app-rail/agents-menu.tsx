"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowRight, Plus } from "lucide-react";

import { cn } from "@/lib/utils";
import { AgentAvatar } from "@/components/ui/agent-avatar";
import {
	AvatarSourceTransition,
	starterTransitionTypes,
} from "@/components/ui/shared-transitions";
import { useAgentsStore } from "@/stores/agents-store";
import { useThreadsStore } from "@/stores/threads-store";
import { useUserStore } from "@/stores/user-store";
import type { Agent } from "@/types/agents";
import type { Thread } from "@/types/threads";
import { RAIL_MENU_LEFT } from "./rail-geometry";
import { useHoverMenu } from "./use-hover-menu";

const MENU_SIZE = 5;

/** The rail's Agents glyph (public/avatar.svg), inline so it takes currentColor. */
function AgentGlyph({ className }: { className?: string }) {
	return (
		<svg
			xmlns="http://www.w3.org/2000/svg"
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth={2}
			strokeLinecap="round"
			strokeLinejoin="round"
			aria-hidden="true"
			className={className}
		>
			<rect x="4" y="6" width="16" height="12" rx="3" />
			<path d="M9 11v2" />
			<path d="M15 11v2" />
		</svg>
	);
}
const AGENTS_ROUTE = /^\/agents(\/new|\/[^/]+)?\/?$/;
/** The agent whose starter page is open — its hero holds its avatar's name. */
const STARTER_AGENT = /^\/agents\/([^/]+)\/chat\/?$/;

/**
 * The agents to offer, most recently used first: each agent in the order of
 * its newest thread (the store's list, newest first), then — when that gives
 * fewer than `limit` — the other agents the user can use, in workspace order.
 * Agents the user can't use, and archived ones (absent from the agents
 * list), are left out.
 */
export function recentAgents(agents: Agent[], threads: Thread[], limit = MENU_SIZE): Agent[] {
	const usable = new Map(
		agents
			.filter((agent) => agent.currentUserPermission !== null)
			.map((agent) => [agent.id, agent]),
	);
	const picked: Agent[] = [];
	const seen = new Set<string>();
	for (const thread of threads) {
		const agent = usable.get(thread.agentId);
		if (!agent || seen.has(agent.id)) continue;
		seen.add(agent.id);
		picked.push(agent);
		if (picked.length === limit) return picked;
	}
	for (const agent of usable.values()) {
		if (seen.has(agent.id)) continue;
		picked.push(agent);
		if (picked.length === limit) break;
	}
	return picked;
}

const itemClass = cn(
	"flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-[14px] outline-none transition-colors",
	"hover:bg-hover focus-visible:bg-hover dark:hover:bg-white/5 dark:focus-visible:bg-white/5",
);

/**
 * The rail's Agents button and its menu: the agents you used last (a click
 * starts a new chat with one), then All agents and, for editors, New agent.
 */
export function AgentsMenu({
	buttonClassName,
}: {
	buttonClassName: (open: boolean, onRoute: boolean) => string;
}) {
	const pathname = usePathname();
	const agents = useAgentsStore((state) => state.agents);
	const threads = useThreadsStore((state) => state.threads);
	const role = useUserStore((state) => state.user?.role);
	const { open, mounted, buttonProps, menuProps } = useHoverMenu("agents", { align: "center" });
	const recent = recentAgents(agents, threads);
	// An agent's avatar flies from this menu into the starter page's hero,
	// as it does from the composer's agent picker. A row holds its agent's
	// name only while that agent's hero is not on screen (a name is held
	// once): arriving on the agent's page flips the row off in the
	// navigation's commit, which is what releases its name to the new hero.
	const heroAgentId = STARTER_AGENT.exec(pathname)?.[1] ?? null;
	// The agent being left, on a switch from one starter page to another.
	// Its row must stay off through the switch: the menu stays mounted, so
	// turning it on as the old hero unmounts would fly that hero back into
	// the menu. Set on click, before the navigation's commit.
	const [leavingId, setLeavingId] = useState<string | null>(null);
	const avatarTravels = (agentId: string) =>
		open && agentId !== heroAgentId && agentId !== leavingId;

	return (
		<>
			<button
				{...buttonProps}
				aria-label="Agents"
				className={buttonClassName(open, AGENTS_ROUTE.test(pathname))}
			>
				<AgentGlyph className="size-5" />
			</button>
			{mounted &&
				createPortal(
					<div
						{...menuProps}
						aria-label="Agents"
						className={cn(
							"glass-panel fixed z-50 flex w-[232px] flex-col rounded-[18px] p-1.5",
							RAIL_MENU_LEFT,
							"transition-[opacity,transform] duration-150 ease-out",
							open ? "translate-x-0 opacity-100" : "pointer-events-none -translate-x-1 opacity-0",
						)}
					>
						{recent.map((agent) => (
							<Link
								key={agent.id}
								href={`/agents/${agent.id}/chat`}
								transitionTypes={starterTransitionTypes(pathname)}
								role="menuitem"
								title={`New chat with ${agent.name}`}
								className={cn(itemClass, "font-medium text-foreground")}
								onClick={() => {
									setLeavingId(heroAgentId);
								}}
							>
								<AvatarSourceTransition agentId={agent.id} active={avatarTravels(agent.id)}>
									<AgentAvatar color={agent.color} emoji={agent.emoji} size="xs" />
								</AvatarSourceTransition>
								<span className="min-w-0 flex-1 truncate">{agent.name}</span>
							</Link>
						))}
						{recent.length > 0 && (
							<span aria-hidden="true" className="mx-2.5 my-1.5 h-px bg-foreground/10" />
						)}
						<Link href="/agents" role="menuitem" className={cn(itemClass, "text-subtle")}>
							<ArrowRight className="size-4 shrink-0" strokeWidth={1.9} />
							All agents
						</Link>
						{role && role !== "member" && (
							<Link href="/agents/new" role="menuitem" className={cn(itemClass, "text-subtle")}>
								<Plus className="size-4 shrink-0" strokeWidth={1.9} />
								New agent
							</Link>
						)}
					</div>,
					document.body,
				)}
		</>
	);
}
