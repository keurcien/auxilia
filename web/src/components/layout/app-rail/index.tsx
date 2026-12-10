"use client";

import { useEffect } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
	AlarmClock,
	BookOpen,
	Clock,
	LogOut,
	Moon,
	Building2,
	ScrollText,
	SlidersHorizontal,
	SquarePen,
	Sun,
	Users,
	type LucideIcon,
} from "lucide-react";
import { useTheme } from "next-themes";

import { cn } from "@/lib/utils";
import { DropdownMenu } from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { UserAvatar } from "@/components/ui/user-avatar";
import { useAgentsStore } from "@/stores/agents-store";
import { useThreadsStore } from "@/stores/threads-store";
import { useUserStore } from "@/stores/user-store";
import { useRailStore } from "@/stores/rail-store";
import { HistoryPanel } from "./history-panel";
import { AgentsMenu } from "./agents-menu";
import { STARTER_ROUTE, starterTransitionTypes } from "@/components/ui/shared-transitions";

/** Sections reached straight from the rail. */
const RAIL_LINKS: { title: string; href: string; icon: LucideIcon }[] = [
	{ title: "Triggers", href: "/triggers", icon: AlarmClock },
	{ title: "Skills", href: "/skills", icon: ScrollText },
];

/** Workspace administration, reached from the account menu. */
const ACCOUNT_LINKS: { title: string; href: string; icon: LucideIcon }[] = [
	{ title: "Settings", href: "/settings", icon: SlidersHorizontal },
	{ title: "Workspace settings", href: "/workspace", icon: Building2 },
	{ title: "Users", href: "/users", icon: Users },
];

/** 44px rail button; the active one is a raised white tile. */
const railItemClass = (active: boolean) =>
	cn(
		"flex size-11 cursor-pointer items-center justify-center rounded-[14px] outline-none transition-colors",
		"focus-visible:ring-2 focus-visible:ring-petrol/40",
		active
			? "bg-raised text-foreground shadow-thumb dark:bg-white/12"
			: "text-subtle hover:bg-white/60 hover:text-foreground dark:hover:bg-white/8",
		"disabled:cursor-not-allowed disabled:opacity-50",
		// Unavailable but still hoverable and focusable, so its tooltip can say why.
		"aria-disabled:cursor-not-allowed aria-disabled:opacity-50 aria-disabled:hover:bg-transparent aria-disabled:hover:text-subtle",
	);

function RailTip({ label, children }: { label: string; children: React.ReactNode }) {
	return (
		<Tooltip>
			<TooltipTrigger asChild>{children}</TooltipTrigger>
			<TooltipContent side="right" sideOffset={10}>
				{label}
			</TooltipContent>
		</Tooltip>
	);
}

/**
 * Chat-first navigation: a minimal frosted rail of icons
 * at mid-height (New chat, History, Agents, then Triggers and Skills), and
 * the account at the bottom, whose menu also holds Settings, Workspace
 * settings and Users. History opens as a glass panel beside the rail.
 */
export function AppRail() {
	const router = useRouter();
	const pathname = usePathname();
	const { agents, fetchAgents, isInitialized: agentsLoaded } = useAgentsStore();
	const threads = useThreadsStore((state) => state.threads);
	const fetchThreads = useThreadsStore((state) => state.fetchThreads);
	const { user, fetchUser, logout } = useUserStore();
	const { resolvedTheme, setTheme } = useTheme();
	const railOpen = useRailStore((state) => state.open);
	const setRailOpen = useRailStore((state) => state.setOpen);
	const hover = useRailStore((state) => state.hover);
	const leave = useRailStore((state) => state.leave);
	const toggle = useRailStore((state) => state.toggle);
	const historyOpen = railOpen === "history";

	// Any navigation (a menu entry, a thread, the browser) closes the open menu.
	useEffect(() => {
		setRailOpen(null);
	}, [pathname, setRailOpen]);

	/** A menu's button is lit while it is open; a route's only while none is. */
	const itemClass = (open: boolean, onRoute: boolean) =>
		railItemClass(open || (onRoute && railOpen === null));

	useEffect(() => {
		fetchUser();
		void fetchThreads();
		fetchAgents();
	}, [fetchUser, fetchThreads, fetchAgents]);

	const usableAgents = agents.filter((agent) => agent.currentUserPermission !== null);
	const startNewChat = () => {
		// The agent of the latest thread, else the first one the user can use.
		const lastAgentId = threads[0]?.agentId;
		const target =
			usableAgents.find((agent) => agent.id === lastAgentId) ?? usableAgents[0];
		if (target)
			router.push(`/agents/${target.id}/chat`, {
				transitionTypes: starterTransitionTypes(pathname),
			});
	};

	const onStarter = STARTER_ROUTE.test(pathname);

	// A chat needs an agent. With none, the button stays put and says why —
	// in the words of what this user can do about it.
	const noAgent = agentsLoaded && usableAgents.length === 0;
	const newChatLabel = !noAgent
		? "New chat"
		: user?.role === "member"
			? "New chat: no agent is shared with you yet"
			: "New chat: create an agent first";

	return (
		<>
			<nav
				aria-label="Main"
				data-app-rail
				className="glass-panel fixed top-1/2 left-4 z-50 flex -translate-y-1/2 flex-col gap-1 rounded-[20px] p-1.5"
			>
				<RailTip label={newChatLabel}>
					<button
						type="button"
						aria-label={newChatLabel}
						// Not `disabled`: a disabled button gets no hover or focus,
						// so its tooltip would never show.
						aria-disabled={noAgent || !agentsLoaded}
						onClick={startNewChat}
						className={itemClass(false, onStarter)}
					>
						<SquarePen className="size-[19px]" strokeWidth={2} />
					</button>
				</RailTip>
				{/* No tooltip: hovering shows the History panel itself. */}
				<button
					type="button"
					aria-label="History"
					aria-expanded={historyOpen}
					onPointerEnter={() => {
						hover("history");
					}}
					onPointerLeave={() => {
						leave("history");
					}}
					onClick={() => {
						toggle("history");
					}}
					className={itemClass(historyOpen, false)}
				>
					<Clock className="size-5" strokeWidth={2} />
				</button>
				{/* No tooltip: hovering shows the agents menu itself. */}
				<AgentsMenu buttonClassName={itemClass} />
				{RAIL_LINKS.map((item) => (
					<RailTip key={item.href} label={item.title}>
						<Link
							href={item.href}
							aria-label={item.title}
							aria-current={pathname.startsWith(item.href) ? "page" : undefined}
							className={itemClass(false, pathname.startsWith(item.href))}
						>
							<item.icon className="size-5" strokeWidth={2} />
						</Link>
					</RailTip>
				))}
			</nav>

			{/* On the rail's axis (16px inset + half its 58px = 45px, less half
			    the 36px avatar). Its menu opens on the main panel's own edges:
			    88px from the left, 12px from the bottom. */}
			<div className="fixed bottom-5 left-[27px] z-50" data-app-rail>
				<DropdownMenu
					side="right"
					align="end"
					sideOffset={25}
					alignOffset={-8}
					// The main panel's radius (as History): it opens on its corner.
					className="min-w-56 rounded-3xl"
					trigger={
						<button
							type="button"
							aria-label={user?.name || "Account"}
							title={user?.name || undefined}
							className="flex cursor-pointer rounded-full outline-none focus-visible:ring-2 focus-visible:ring-petrol/40"
						>
							<UserAvatar
								name={user?.name}
								pictureUrl={user?.pictureUrl}
								className="size-9"
								fallbackClassName="bg-primary text-[13px] font-semibold text-primary-foreground dark:bg-primary"
							/>
						</button>
					}
					items={[
						{
							header: true,
							label: (
								<span className="grid leading-tight">
									<span className="truncate font-semibold">{user?.name || "User"}</span>
									<span className="truncate text-xs text-meta">{user?.email}</span>
								</span>
							),
						},
						{ separator: true },
						...ACCOUNT_LINKS.map((item) => ({
							label: item.title,
							icon: <item.icon />,
							onClick: () => {
								router.push(item.href);
							},
						})),
						{ separator: true },
						{
							label: "Documentation",
							icon: <BookOpen />,
							onClick: () => window.open("https://auxilia-docs.vercel.app/", "_blank"),
						},
						{
							label: resolvedTheme === "dark" ? "Light mode" : "Dark mode",
							icon: resolvedTheme === "dark" ? <Sun /> : <Moon />,
							onClick: () => {
								setTheme(resolvedTheme === "dark" ? "light" : "dark");
							},
						},
						{ separator: true },
						{ label: "Log out", icon: <LogOut />, destructive: true, onClick: logout },
					]}
				/>
			</div>

			<HistoryPanel />
		</>
	);
}
