"use client";

import { usePathname } from "next/navigation";

import { ChatHeader } from "@/components/layout/chat-header";
import { useChatHeaderStore } from "@/stores/chat-header-store";
import { useTrackPageViews } from "@/components/layout/back-button";

// The starter chat (an agent's /chat with no thread yet) has no panel: the
// heading and composer sit straight on the backdrop. The conversation keeps
// the floating card; workspace list
// pages own their full-height chrome (top bar + scroll) via WorkspacePage,
// the agent editor (/agents/new, /agents/{id}) its own two-panel shell, and
// the MCP server subpages (add / custom / detail) their SubpageHeader shell;
// every other route renders in the default padded scroll container.
const STARTER_ROUTE = /^\/agents\/[^/]+\/chat\/?$/;
const CHAT_ROUTE = /^\/agents\/[^/]+\/chat(\/|$)/;
const WORKSPACE_ROUTE = /^\/(agents|users)$/;
const AGENT_EDITOR_ROUTE = /^\/agents\/[^/]+$/;
const MCP_SERVERS_ROUTE = /^\/mcp-servers(\/|$)/;
const TRIGGERS_ROUTE = /^\/triggers(\/|$)/;
const SETTINGS_ROUTE = /^\/settings(\/|$)/;

// The frosted content panel: floats 12px inside the viewport and clears the
// rail on the left (16px inset + 58px rail + 14px gap). Pages fill it with
// `h-full` (never `h-svh`).
const PANEL_CLASS =
	"glass-panel-host m-3 ml-[88px] h-[calc(100svh-(--spacing(6)))] min-w-0 flex-1 overflow-hidden rounded-3xl";

export function PageShell({ children }: { children: React.ReactNode }) {
	const pathname = usePathname();
	const setSidePanelEl = useChatHeaderStore((state) => state.setSidePanelEl);
	// Lets the pages' back buttons tell a previous page from a direct landing.
	useTrackPageViews();
	const isStarter = STARTER_ROUTE.test(pathname);
	const isChat = CHAT_ROUTE.test(pathname);
	const isWorkspace =
		WORKSPACE_ROUTE.test(pathname) ||
		AGENT_EDITOR_ROUTE.test(pathname) ||
		MCP_SERVERS_ROUTE.test(pathname) ||
		TRIGGERS_ROUTE.test(pathname) ||
		SETTINGS_ROUTE.test(pathname);

	return (
		<>
			{isStarter ? (
				<main className="flex h-svh min-w-0 flex-1 flex-col overflow-y-auto pl-[88px] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
					{children}
				</main>
			) : isChat ? (
				// A slim frosted header over the conversation, which runs under it
				// to the panel's top edge (see ChatHeader); the thread page pads its
				// first message clear of it by --chat-header-h.
				<>
					<main
						className={`${PANEL_CLASS} relative flex flex-col bg-(--glass-strong)! [--chat-header-h:56px]`}
					>
						<div className="relative z-10">
							<ChatHeader />
						</div>
						<div className="-mt-(--chat-header-h) flex flex-1 flex-col min-h-0 overflow-hidden">
							{children}
						</div>
					</main>
					{/* The artifact panel's slot: outside the chat panel, so the
					    panel (fixed, over the chat) shares no stacking context with it. */}
					<div ref={setSidePanelEl} className="contents" />
				</>
			) : isWorkspace ? (
				<main className={`${PANEL_CLASS} flex`}>
					{children}
				</main>
			) : (
				<main className={`${PANEL_CLASS} overflow-y-auto! [scrollbar-width:none] [&::-webkit-scrollbar]:hidden`}>
					{children}
				</main>
			)}
		</>
	);
}
