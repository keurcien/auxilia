"use client";

import Link from "next/link";
import { Box, Server, Sparkles, type LucideIcon } from "lucide-react";

import { WorkspacePage } from "@/components/layout/workspace-page";
import { cn } from "@/lib/utils";
import { useUserStore } from "@/stores/user-store";

export type WorkspaceSection = "models" | "mcp-servers" | "sandboxes";

const SECTIONS: {
	key: WorkspaceSection;
	title: string;
	href: string;
	icon: LucideIcon;
	adminOnly: boolean;
}[] = [
	{ key: "models", title: "Models", href: "/workspace/models", icon: Sparkles, adminOnly: true },
	{ key: "mcp-servers", title: "MCP servers", href: "/mcp-servers", icon: Server, adminOnly: false },
	{ key: "sandboxes", title: "Sandboxes", href: "/workspace/sandboxes", icon: Box, adminOnly: true },
];

/** Where "Workspace settings" lands: the first section the user can open. */
export function workspaceSettingsHref(isAdmin: boolean): string {
	return isAdmin ? "/workspace/models" : "/mcp-servers";
}

/**
 * Workspace settings: what the whole workspace shares (models, MCP servers,
 * sandboxes). The section list sits beside the open section; members, who
 * only see MCP servers, get no list.
 */
export function WorkspaceSettingsPage({
	section,
	actions,
	children,
}: {
	section: WorkspaceSection;
	/** The section's text actions, on its title's line. */
	actions?: React.ReactNode;
	children: React.ReactNode;
}) {
	const isAdmin = useUserStore((state) => state.user?.role === "admin");
	const sections = SECTIONS.filter((item) => isAdmin || !item.adminOnly);
	const current = SECTIONS.find((item) => item.key === section);

	return (
		<WorkspacePage slug="workspace" title="Workspace settings" column>
			<div
				className={cn(
					"grid gap-x-10 gap-y-8",
					sections.length > 1 && "md:grid-cols-[180px_minmax(0,1fr)]",
				)}
			>
				{sections.length > 1 && (
					<nav
						aria-label="Workspace settings"
						className="flex gap-0.5 overflow-x-auto [scrollbar-width:none] md:sticky md:top-0 md:flex-col md:self-start [&::-webkit-scrollbar]:hidden"
					>
						{sections.map((item) => {
							const active = item.key === section;
							return (
								<Link
									key={item.key}
									href={item.href}
									aria-current={active ? "page" : undefined}
									className={cn(
										"flex shrink-0 items-center gap-2.5 rounded-xl px-3 py-2 text-[14.5px] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-petrol/40 [&_svg]:size-[17px] [&_svg]:shrink-0",
										active
											? "bg-raised text-foreground shadow-thumb dark:bg-white/12"
											: "text-muted-foreground hover:bg-white/60 hover:text-foreground dark:hover:bg-white/8",
									)}
								>
									<item.icon strokeWidth={1.9} />
									{item.title}
								</Link>
							);
						})}
					</nav>
				)}
				<section aria-labelledby="workspace-section-title" className="min-w-0">
					<div className="mb-2 flex flex-wrap items-center justify-between gap-x-5 gap-y-2">
						<h2
							id="workspace-section-title"
							className="text-xl font-semibold tracking-[-0.015em] text-foreground"
						>
							{current?.title}
						</h2>
						{actions && <div className="flex items-center gap-5">{actions}</div>}
					</div>
					{children}
				</section>
			</div>
		</WorkspacePage>
	);
}
