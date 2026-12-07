"use client";

import { AlarmClock } from "lucide-react";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { cn } from "@/lib/utils";
import { useChatHeaderStore } from "@/stores/chat-header-store";
import { formatRunAt } from "@/lib/triggers/schedule";
import { AgentAvatar } from "@/components/ui/agent-avatar";
import ForbiddenErrorDialog from "@/components/forbidden-error-dialog";
import {
	AGENT_EDITOR_FORBIDDEN_MESSAGE,
	useOpenAgentEditor,
} from "@/hooks/use-open-agent-editor";

/**
 * Renders its children in the chat header's right-hand slot (files, and later
 * cost, model…). A portal, so children keep the page's React context.
 */
export function ChatHeaderActions({ children }: { children: ReactNode }) {
	const el = useChatHeaderStore((state) => state.actionsEl);
	return el ? createPortal(children, el) : null;
}

/** Right-hand slot: pages portal the thread's actions into it (Artifacts,
 * later Share). The model and its cost live in the composer's model pill. */
function ActionsSlot() {
	const setActionsEl = useChatHeaderStore((state) => state.setActionsEl);
	return (
		// The actions' own rail; hidden while there are none (the slot is empty).
		<div
			className={cn(
				RAIL,
				"pointer-events-auto flex-none px-5 has-[[data-actions-slot]:empty]:hidden",
			)}
		>
			{/* nowrap: the rail keeps the actions' full width, not their longest word. */}
			<div
				ref={setActionsEl}
				data-actions-slot=""
				className="flex items-center gap-6 whitespace-nowrap"
			/>
		</div>
	);
}

/** Under the header once the conversation has scrolled beneath it: a soft
 * frost across the panel's full width, with no edge — no border, no shadow —
 * so the agent's name and the actions float over the text. It runs out to the
 * panel's top and sides and feathers out toward the conversation below. */
function HeaderFrost({ docked }: { docked: boolean }) {
	return (
		<span
			aria-hidden
			data-docked={docked}
			// -top-4 and the sides reach past the panel's edges (it clips);
			// -bottom-6 leaves room for the feather.
			className="pointer-events-none absolute -inset-x-4 -top-4 -bottom-6 -z-10 bg-card/40 opacity-0 backdrop-blur-md transition-opacity duration-300 ease-out [mask-image:linear-gradient(to_bottom,#000_calc(100%-24px),transparent)] data-[docked=true]:opacity-100"
		/>
	);
}

/** A header rail: the agent, or the actions. */
const RAIL = "relative isolate flex h-[52px] items-center";

function HeaderBar({
	className,
	children,
}: {
	className?: string;
	children: ReactNode;
}) {
	const docked = useChatHeaderStore((state) => state.docked);
	return (
		// No bar: the conversation scrolls under the header to the panel's top
		// edge, and the agent (left) and the thread's actions (right) float on a
		// frost once it has. The title truncates before the actions shrink.
		<div className="pointer-events-none relative isolate flex h-(--chat-header-h) shrink-0 items-center gap-3 px-2">
			<HeaderFrost docked={docked} />
			<div className={cn(RAIL, "pointer-events-auto min-w-0 gap-2.5 px-3", className)}>
				{children}
			</div>
			<div className="flex-1" />
			<ActionsSlot />
		</div>
	);
}

/**
 * Glass chat header: the agent's figure (gently animated — the one moving
 * avatar on the screen) and name on the left, the thread's actions on the right.
 * No bar: the name and actions float on a soft frost once the conversation scrolls (see HeaderBar). The agent name leads to the agent's page, gated on
 * `editor` there (the gate opens a "No access" dialog when the viewer is too
 * weak).
 */
export function ChatHeader() {
	const router = useRouter();
	const {
		agentId,
		agentName,
		agentEmoji,
		agentColor,
		triggerId,
		triggerName,
		triggerRunAt,
	} = useChatHeaderStore();
	const { openAgentEditor, forbiddenOpen, setForbiddenOpen } =
		useOpenAgentEditor();

	if (triggerName) {
		return (
			<HeaderBar className="text-base">
				<div className="flex size-8 shrink-0 items-center justify-center rounded-full bg-track">
					<AlarmClock className="size-4 text-petrol dark:text-panel-terminal" />
				</div>
				{triggerId ? (
					<button
						type="button"
						onClick={() => {
							router.push(`/triggers/${triggerId}`);
						}}
						className="min-w-0 cursor-pointer truncate rounded-sm font-semibold tracking-[-0.02em] text-foreground transition-colors hover:text-petrol focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-petrol/40"
					>
						{triggerName}
					</button>
				) : (
					<span className="min-w-0 truncate font-semibold text-foreground">
						{triggerName}
					</span>
				)}
				{triggerRunAt && (
					<>
						<span className="text-ghost dark:text-panel-dim">/</span>
						<span className="flex-none whitespace-nowrap tabular-nums text-[13px] text-muted-foreground">
							{formatRunAt(
								triggerRunAt,
								Intl.DateTimeFormat().resolvedOptions().timeZone,
							)}
						</span>
					</>
				)}
			</HeaderBar>
		);
	}

	if (!agentName) return null;

	return (
		<HeaderBar>
			<span className="flex-none">
				<AgentAvatar color={agentColor} emoji={agentEmoji} size={32} motion />
			</span>
			{agentId ? (
				<button
					type="button"
					onClick={() => {
						void openAgentEditor(agentId);
					}}
					className="min-w-0 cursor-pointer truncate rounded-sm text-base font-semibold leading-6 tracking-[-0.01em] text-foreground transition-colors hover:text-petrol focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-petrol/40"
				>
					{agentName}
				</button>
			) : (
				<span className="min-w-0 truncate text-base font-semibold leading-6 tracking-[-0.01em] text-foreground">
					{agentName}
				</span>
			)}

			<ForbiddenErrorDialog
				open={forbiddenOpen}
				onOpenChange={setForbiddenOpen}
				title="No access"
				message={AGENT_EDITOR_FORBIDDEN_MESSAGE}
			/>
		</HeaderBar>
	);
}
