"use client";

import { createPortal } from "react-dom";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowRight, Bot, Plus } from "lucide-react";

import { cn } from "@/lib/utils";
import { AgentAvatar } from "@/components/ui/agent-avatar";
import {
	AvatarSourceTransition,
	STARTER_ROUTE,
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
const AGENTS_ROUTE = /^\/agents(\/new|\/[^/]+)?\/?$/;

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
	// An agent's avatar flies from this menu into the starter page's hero.
	// Off on the starter page: its hero already holds an agent's name, and
	// the menu stays mounted there, so a name freed by the old hero would
	// fly back into the menu. Arriving there flips it off in the
	// navigation's commit, which is what releases the clicked row's name.
	const avatarsTravel = open && !STARTER_ROUTE.test(pathname);

	return (
		<>
			<button
				{...buttonProps}
				aria-label="Agents"
				className={buttonClassName(open, AGENTS_ROUTE.test(pathname))}
			>
				<Bot className="size-5" strokeWidth={2} />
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
							>
								<AvatarSourceTransition agentId={agent.id} active={avatarsTravel}>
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
