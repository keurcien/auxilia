"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
	AlarmClock,
	AlertCircle,
	Bot,
	ChevronDown,
	Loader2,
	Server,
	ScrollText,
	Plus,
	MoreVertical,
	Pencil,
	Trash2,
	LogOut,
	BookOpen,
	Settings,
	Users,
	Moon,
	Sun,
	PanelLeftOpen,
	type LucideIcon,
} from "lucide-react";
import {
	Sidebar,
	SidebarContent,
	SidebarFooter,
	SidebarGroup,
	SidebarGroupContent,
	SidebarGroupLabel,
	SidebarHeader,
	SidebarMenu,
	SidebarMenuButton,
	SidebarMenuItem,
	SidebarMenuAction,
	SidebarTrigger,
	useSidebar,
} from "@/components/ui/sidebar";
import { DropdownMenu } from "@/components/ui/dropdown-menu";
import { useThreadsStore } from "@/stores/threads-store";
import { useUserStore } from "@/stores/user-store";
import { useAgentsStore } from "@/stores/agents-store";
import { useTriggersStore } from "@/stores/triggers-store";
import { useMcpServersStore } from "@/stores/mcp-servers-store";
import * as threadsApi from "@/lib/api/resources/threads";
import { useSkillsStore } from "@/stores/skills-store";
import { formatRunAt } from "@/lib/triggers/schedule";
import { useActiveRunThreadIds } from "@/hooks/use-active-runs";
import { AgentAvatar } from "@/components/ui/agent-avatar";
import { UserAvatar } from "@/components/ui/user-avatar";
import { RenameThreadDialog } from "@/components/layout/app-sidebar/rename-thread-dialog";
import { Thread } from "@/types/threads";
import { useTheme } from "next-themes";

const navItems: {
	title: string;
	href: string;
	icon: LucideIcon;
	match?: "prefix";
}[] = [
	{
		title: "Agents",
		href: "/agents",
		icon: Bot,
	},
	{
		title: "Triggers",
		href: "/triggers",
		icon: AlarmClock,
		match: "prefix",
	},
	{
		title: "MCP Servers",
		href: "/mcp-servers",
		icon: Server,
	},
	{
		title: "Skills",
		href: "/skills",
		icon: ScrollText,
		match: "prefix",
	},
	{
		title: "Users",
		href: "/users",
		icon: Users,
	},
];

/** Compact relative time for thread rows: now, 5m, 2h, 3d, 4w */
function shortTimeAgo(dateStr: string): string {
	const seconds = Math.floor((Date.now() - new Date(dateStr).getTime()) / 1000);
	if (seconds < 60) return "now";
	const minutes = Math.floor(seconds / 60);
	if (minutes < 60) return `${minutes}m`;
	const hours = Math.floor(minutes / 60);
	if (hours < 24) return `${hours}h`;
	const days = Math.floor(hours / 24);
	if (days < 7) return `${days}d`;
	return `${Math.floor(days / 7)}w`;
}

/** 22px leading-icon slot — the fixed column that keeps icons anchored
 * at the same x position whether the sidebar is open or collapsed. */
function IconSlot({ children }: { children: React.ReactNode }) {
	return (
		<span className="flex w-[22px] shrink-0 items-center justify-center">
			{children}
		</span>
	);
}

export function AppSidebar() {
	const router = useRouter();
	const pathname = usePathname();
	const { agents, isInitialized: agentsReady, fetchAgents } = useAgentsStore();
	const {
		threads,
		total,
		isLoadingMore,
		fetchThreads,
		loadMoreThreads,
		removeThread,
	} = useThreadsStore();
	const triggers = useTriggersStore((state) => state.triggers);
	const triggersReady = useTriggersStore((state) => state.isInitialized);
	const fetchTriggers = useTriggersStore((state) => state.fetchTriggers);
	const mcpServers = useMcpServersStore((state) => state.mcpServers);
	const mcpServersReady = useMcpServersStore((state) => state.isInitialized);
	const fetchMcpServers = useMcpServersStore((state) => state.fetchMcpServers);
	const skills = useSkillsStore((state) => state.skills);
	const skillsReady = useSkillsStore((state) => state.isInitialized);
	const fetchSkills = useSkillsStore((state) => state.fetchSkills);
	const hasMoreThreads = threads.length < total;
	const { user, fetchUser, logout } = useUserStore();
	const { resolvedTheme, setTheme } = useTheme();
	const { toggleSidebar } = useSidebar();
	const [renamingThread, setRenamingThread] = useState<Thread | null>(null);
	const activeRunThreadIds = useActiveRunThreadIds(threads);

	useEffect(() => {
		fetchUser();
		fetchThreads();
		fetchAgents();
		// Fetched for the workspace nav counts; stores are shared with the
		// pages. Failures just leave the counts blank — never unhandled.
		fetchTriggers().catch(() => {});
		fetchMcpServers().catch(() => {});
		fetchSkills().catch(() => {});
	}, [
		fetchUser,
		fetchThreads,
		fetchAgents,
		fetchTriggers,
		fetchMcpServers,
		fetchSkills,
	]);

	const navCounts: Record<string, number | undefined> = {
		"/agents": agentsReady ? agents.length : undefined,
		"/triggers": triggersReady ? triggers.length : undefined,
		"/mcp-servers": mcpServersReady ? mcpServers.length : undefined,
		"/skills": skillsReady ? skills.length : undefined,
	};

	const handleDeleteThread = (threadId: string) => {
		threadsApi
			.deleteThread(threadId)
			.then(() => {
				removeThread(threadId);
			})
			.catch((error) => {
				console.error("Error deleting thread: ", error);
			});
	};

	const handleLogout = () => {
		logout();
	};
	return (
		<>
			<Sidebar collapsible="icon" variant="floating">
				<SidebarHeader className="pt-3.5">
					<div className="flex h-9 items-center gap-2 pl-2 pr-1">
						<button
							onClick={toggleSidebar}
							title="Toggle sidebar"
							aria-label="Toggle sidebar"
							className="group/brand relative size-[22px] shrink-0 cursor-pointer"
						>
							{/* Logo at rest; fades out on hover only when collapsed. */}
							<span className="absolute inset-0 grid place-items-center rounded-md transition-opacity duration-[140ms] group-data-[collapsible=icon]:group-hover/brand:opacity-0">
								<Image
									src="/logo.svg"
									alt="auxilia"
									height={22}
									width={22}
									className="dark:hidden"
								/>
								<Image
									src="/logo-dark.svg"
									alt="auxilia"
									height={22}
									width={22}
									className="hidden dark:block"
								/>
							</span>
							{/* Expand glyph; revealed on hover only when collapsed. */}
							<span className="absolute inset-0 grid place-items-center rounded-md bg-sidebar-accent text-sidebar-active-icon opacity-0 transition-opacity duration-[140ms] group-data-[collapsible=icon]:group-hover/brand:opacity-100">
								<PanelLeftOpen className="size-4" />
							</span>
						</button>
						<span
							className="font-[family-name:var(--font-rubik)] text-[20px] leading-none font-bold tracking-[-0.03em] text-sidebar-foreground group-data-[collapsible=icon]:hidden animate-in fade-in duration-200"
							style={{ animationDelay: "100ms", animationFillMode: "both" }}
						>
							auxilia
						</span>
						<SidebarTrigger className="ml-auto cursor-pointer text-sidebar-muted group-data-[collapsible=icon]:hidden" />
					</div>
				</SidebarHeader>

				<SidebarContent>
					<SidebarGroup>
						<button
							onClick={() => {
								if (agents.length > 0) {
									const lastAgent = threads[0]
										? agents.find((a) => a.id === threads[0].agentId)
										: undefined;
									router.push(`/agents/${(lastAgent ?? agents[0]).id}/chat`);
								}
							}}
							disabled={agents.length === 0}
							title="New thread"
							className="flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-raised px-2 text-sm font-medium text-sidebar-foreground shadow-pill transition-transform active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 group-data-[collapsible=icon]:size-[38px] group-data-[collapsible=icon]:px-0"
						>
							<Plus className="size-[15px] shrink-0" strokeWidth={2.2} />
							<span className="group-data-[collapsible=icon]:hidden">
								New thread
							</span>
						</button>
					</SidebarGroup>

					<SidebarGroup className="flex-1 min-h-0 overflow-hidden pt-0">
						{/* mt-0 cancels shadcn's collapsed -mt-8 and nowrap keeps the
						    (invisible) label the same height in the narrow rail, so the
						    thread rows below don't move when collapsing */}
						<SidebarGroupLabel className="h-auto overflow-hidden whitespace-nowrap px-2.5 pt-3 pb-1.5 text-[12.5px] font-medium text-sidebar-muted group-data-[collapsible=icon]:mt-0">
							Recent threads
						</SidebarGroupLabel>
						<SidebarGroupContent className="overflow-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
							<SidebarMenu className="gap-0.5">
								{threads.map((thread, i) => {
									const isActive =
										pathname === `/agents/${thread.agentId}/chat/${thread.id}`;
									const isTriggerThread = thread.source === "trigger";
									// Trigger threads are titled by firing time; the trigger
									// name (stored as first_message_content) becomes the
									// subtitle in place of the agent name.
									const firedAt = isTriggerThread
										? formatRunAt(
												thread.createdAt,
												Intl.DateTimeFormat().resolvedOptions().timeZone,
											)
										: null;
									// Rows are one line: a trigger thread leads with the
									// trigger name (stored as first_message_content). The
									// agent — or the firing time — moves to the hover title.
									const title =
										thread.firstMessageContent ??
										firedAt ??
										"Untitled conversation";
									const subtitle = thread.agentArchived
										? "Archived agent"
										: (firedAt ?? thread.agentName);
									return (
										<SidebarMenuItem
											key={thread.id}
											className="animate-in fade-in duration-300"
											style={{
												animationDelay: `${Math.min(i, 10) * 30}ms`,
												animationFillMode: "both",
											}}
										>
											<SidebarMenuButton
												asChild
												isActive={isActive}
												tooltip={title}
												className="h-11 rounded-[14px] hover:bg-sidebar-hover data-[active=true]:bg-sidebar-accent group-data-[collapsible=icon]:h-11! group-data-[collapsible=icon]:w-[38px]! group-data-[collapsible=icon]:p-[5px]! group-data-[collapsible=icon]:data-[active=true]:bg-transparent"
											>
												<Link
													href={`/agents/${thread.agentId}/chat/${thread.id}`}
													// Every visible link would otherwise fire two router
													// prefetches on page load — dozens of requests for
													// threads the user rarely opens.
													prefetch={false}
													title={subtitle ?? undefined}
													className="flex items-center gap-2.5 px-2.5"
												>
													<span className="flex w-7 shrink-0 items-center justify-center">
														{isTriggerThread ? (
															<span
																title="Started by a trigger"
																className={`flex size-7 items-center justify-center rounded-full bg-track ${
																	isActive
																		? "group-data-[collapsible=icon]:ring-2 group-data-[collapsible=icon]:ring-sidebar-ring"
																		: ""
																}`}
															>
																<AlarmClock className="size-3.5 text-sidebar-active-icon" />
															</span>
														) : (
															<AgentAvatar
																color={thread.agentColor}
																emoji={thread.agentEmoji}
																size="xs"
																className={
																	isActive
																		? "group-data-[collapsible=icon]:ring-2 group-data-[collapsible=icon]:ring-sidebar-ring"
																		: undefined
																}
															/>
														)}
													</span>
													<span
														className={`min-w-0 flex-1 truncate text-[13.5px] text-sidebar-foreground group-data-[collapsible=icon]:hidden ${isActive ? "font-semibold" : "font-medium"}`}
													>
														{title}
													</span>
													<span className="flex shrink-0 items-center gap-1.5 group-data-[collapsible=icon]:hidden">
														{activeRunThreadIds.has(thread.id) ? (
															<Loader2
																aria-label="Running"
																className="size-3 animate-spin text-sidebar-active-icon"
															/>
														) : (
															(thread.lastRunStatus === "error" ||
																thread.lastRunStatus === "timeout") && (
																<AlertCircle
																	aria-label="Last run failed"
																	className="size-3 text-destructive"
																>
																	<title>Last run failed</title>
																</AlertCircle>
															)
														)}
														{thread.source === "slack" && (
															<Image
																src="https://pub-7a6e8912b3c448b8a8bfa47a0363f7bc.r2.dev/assets/icons/slack.png"
																alt="Slack"
																height={12}
																width={12}
																className="size-3"
																title="Thread initiated in Slack"
															/>
														)}
														{/* Fades out while the row's menu button is showing. */}
														<span className="tabular-nums text-xs text-sidebar-muted group-focus-within/menu-item:opacity-0 group-hover/menu-item:opacity-0">
															{shortTimeAgo(thread.createdAt)}
														</span>
													</span>
												</Link>
											</SidebarMenuButton>
											<DropdownMenu
												trigger={
													<SidebarMenuAction
														showOnHover
														className="cursor-pointer"
													>
														<MoreVertical className="size-4" />
														<span className="sr-only">More options</span>
													</SidebarMenuAction>
												}
												side="right"
												align="start"
												items={[
													{
														label: "Rename",
														icon: <Pencil />,
														onClick: () => {
															setRenamingThread(thread);
														},
													},
													{
														label: "Delete",
														icon: <Trash2 />,
														destructive: true,
														onClick: () => {
															handleDeleteThread(thread.id);
														},
													},
												]}
											/>
										</SidebarMenuItem>
									);
								})}
								{hasMoreThreads && (
									<SidebarMenuItem className="group-data-[collapsible=icon]:hidden">
										<button
											type="button"
											disabled={isLoadingMore}
											onClick={() => {
												void loadMoreThreads();
											}}
											className="flex h-11 w-full cursor-pointer items-center gap-2 rounded-[14px] px-2.5 text-[13.5px] font-medium text-petrol transition-colors hover:bg-sidebar-hover disabled:cursor-default disabled:opacity-60 dark:text-panel-terminal"
										>
											{isLoadingMore ? (
												<Loader2 className="size-3.5 animate-spin" />
											) : (
												<ChevronDown className="size-3.5" />
											)}
											{isLoadingMore ? "Loading…" : "Show more threads"}
										</button>
									</SidebarMenuItem>
								)}
							</SidebarMenu>
						</SidebarGroupContent>
					</SidebarGroup>

					<SidebarGroup className="mt-auto">
						<SidebarGroupLabel className="h-auto overflow-hidden whitespace-nowrap px-2.5 pt-3 pb-1.5 text-[12.5px] font-medium text-sidebar-muted group-data-[collapsible=icon]:mt-0">
							Workspace
						</SidebarGroupLabel>
						<SidebarGroupContent>
							<SidebarMenu className="gap-0.5">
								{navItems.map((item) => {
									const isNavActive =
										item.match === "prefix"
											? pathname.startsWith(item.href)
											: pathname === item.href;
									const count = navCounts[item.href];
									return (
										<SidebarMenuItem key={item.href}>
											<SidebarMenuButton
												asChild
												isActive={isNavActive}
												tooltip={item.title}
												className="h-11 rounded-full px-3.5 hover:bg-sidebar-hover data-[active=true]:bg-sidebar-accent data-[active=true]:shadow-thumb group-data-[collapsible=icon]:size-[38px]! group-data-[collapsible=icon]:p-2!"
											>
												<Link
													href={item.href}
													className="flex items-center gap-2.5"
												>
													<IconSlot>
														<item.icon
															className={
																isNavActive
																	? "text-sidebar-foreground"
																	: "text-sidebar-muted"
															}
															size={17}
															strokeWidth={1.8}
														/>
													</IconSlot>
													<span
														className={`truncate text-sm font-medium group-data-[collapsible=icon]:hidden ${isNavActive ? "text-sidebar-foreground" : "text-sidebar-muted"}`}
													>
														{item.title}
													</span>
													{count !== undefined && (
														<span
															className={`ml-auto tabular-nums text-xs group-data-[collapsible=icon]:hidden ${isNavActive ? "text-sidebar-foreground" : "text-sidebar-muted"}`}
														>
															{count}
														</span>
													)}
												</Link>
											</SidebarMenuButton>
										</SidebarMenuItem>
									);
								})}
							</SidebarMenu>
						</SidebarGroupContent>
					</SidebarGroup>
				</SidebarContent>

				<SidebarFooter className="p-3 group-data-[collapsible=icon]:px-2">
					<SidebarMenu>
						<SidebarMenuItem>
							<DropdownMenu
								trigger={
									<SidebarMenuButton
										size="lg"
										tooltip={user?.name || "User"}
										// Collapsed, the avatar is the button's only visible
										// content and the name column is hidden — without this
										// the trigger has no accessible name (the tooltip is
										// aria-describedby, and the initials chip disappears
										// the moment the profile picture loads).
										aria-label={user?.name || "User"}
										className="h-[50px] cursor-pointer gap-2.5 rounded-[18px] bg-raised p-2 shadow-card hover:bg-raised data-[state=open]:bg-raised group-data-[collapsible=icon]:size-[38px]! group-data-[collapsible=icon]:rounded-full! group-data-[collapsible=icon]:p-0.5!"
									>
										<UserAvatar
											name={user?.name}
											pictureUrl={user?.pictureUrl}
											className="size-[34px] shrink-0"
											fallbackClassName="bg-primary text-[13px] font-semibold text-primary-foreground dark:bg-primary"
										/>
										<div className="grid flex-1 text-left leading-tight min-w-0 group-data-[collapsible=icon]:hidden">
											<span className="truncate text-sm font-semibold leading-[18px] text-sidebar-foreground">
												{user?.name || "User"}
											</span>
											<span className="truncate text-xs leading-4 text-sidebar-muted">
												{user?.role || ""}
											</span>
										</div>
										<MoreVertical className="ml-auto mr-1.5 size-[18px] shrink-0 rotate-90 text-sidebar-muted group-data-[collapsible=icon]:hidden" />
									</SidebarMenuButton>
								}
								side="top"
								align="end"
								sideOffset={4}
								className="w-(--radix-dropdown-menu-trigger-width) min-w-56"
								items={[
									{
										label: "Settings",
										icon: <Settings />,
										onClick: () => {
											router.push("/settings");
										},
									},
									{
										label: "Documentation",
										icon: <BookOpen />,
										onClick: () =>
											window.open("https://auxilia-docs.vercel.app/", "_blank"),
									},
									{
										label:
											resolvedTheme === "dark" ? "Light mode" : "Dark mode",
										icon: resolvedTheme === "dark" ? <Sun /> : <Moon />,
										onClick: () => {
											setTheme(resolvedTheme === "dark" ? "light" : "dark");
										},
									},
									{ separator: true },
									{
										label: "Log out",
										icon: <LogOut />,
										destructive: true,
										onClick: handleLogout,
									},
								]}
							/>
						</SidebarMenuItem>
					</SidebarMenu>
				</SidebarFooter>
			</Sidebar>
			<RenameThreadDialog
				thread={renamingThread}
				onOpenChange={(open) => {
					if (!open) setRenamingThread(null);
				}}
			/>
		</>
	);
}
