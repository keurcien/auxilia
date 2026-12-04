"use client";

import { AlarmClock } from "lucide-react";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { cn } from "@/lib/utils";
import { useChatHeaderStore } from "@/stores/chat-header-store";
import { useModelsStore } from "@/stores/models-store";
import { ModelSelectorLogo } from "@/components/ai-elements/model-selector";
import {
	HoverCard,
	HoverCardContent,
	HoverCardTrigger,
} from "@/components/ui/hover-card";
import type { ThreadCost } from "@/lib/api/resources/thread-costs";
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

/** Pill amount: two decimals, `< 0.01$` (thin space) under a cent. */
export function formatPillCost(amount: string): string {
	const value = Number(amount);
	return value > 0 && value < 0.01 ? "<\u20090.01$" : `${value.toFixed(2)}$`;
}

/** Hover amount: the exact value (up to 10 decimals; the API may send `0E-7`). */
export function formatExactCost(amount: string): string {
	return `${Number(amount).toLocaleString("en-US", { maximumFractionDigits: 10 })}$`;
}

function CostBreakdown({ cost }: { cost: ThreadCost }) {
	const rows = [
		["Input", cost.usageDetails.input, cost.costDetails.input],
		["Cached input", cost.usageDetails.inputCacheRead, cost.costDetails.inputCacheRead],
		["Cache write", cost.usageDetails.inputCacheCreation, cost.costDetails.inputCacheCreation],
		["Output", cost.usageDetails.output, cost.costDetails.output],
	] as const;
	return (
		<div className="text-[12px]">
			<table className="w-full tabular-nums">
				<thead>
					<tr className="text-meta">
						<th className="pb-1 text-left font-medium" />
						<th className="pb-1 text-right font-medium">Tokens</th>
						<th className="pb-1 pl-4 text-right font-medium">Cost</th>
					</tr>
				</thead>
				<tbody>
					{rows.map(([label, tokens, amount]) => (
						<tr key={label}>
							<td className="py-0.5 text-subtle">{label}</td>
							<td className="py-0.5 text-right">{tokens.toLocaleString("en-US")}</td>
							<td className="py-0.5 pl-4 text-right tabular-nums">{formatExactCost(amount)}</td>
						</tr>
					))}
					<tr className="border-t border-border font-semibold">
						<td className="pt-1.5">Total</td>
						<td className="pt-1.5 text-right">
							{cost.usageDetails.total.toLocaleString("en-US")}
						</td>
						<td className="pt-1.5 pl-4 text-right tabular-nums">
							{formatExactCost(cost.costDetails.total)}
						</td>
					</tr>
				</tbody>
			</table>
			{!cost.complete && (
				<p className="mt-2 text-meta">
					{cost.unpricedCallCount} of {cost.callCount} calls have no price or usage; the
					total covers the priced calls only.
				</p>
			)}
		</div>
	);
}

function ActionsSlot() {
	const setActionsEl = useChatHeaderStore((state) => state.setActionsEl);
	const modelId = useChatHeaderStore((state) => state.modelId);
	const model = useModelsStore((state) =>
		state.models.find((m) => m.id === modelId),
	);
	const cost = useChatHeaderStore((state) => state.cost);
	const showCost = cost !== null && cost.callCount > 0;
	const pill = modelId && (
		// Mirrors the composer's model pill (prompt-input composerPillClass).
		<span
			title={showCost ? undefined : `Model: ${modelId}`}
			// Focusable when it opens the breakdown: the hover card also opens on focus.
			tabIndex={showCost ? 0 : undefined}
			className="hidden max-w-80 items-center gap-0.5 rounded-full bg-track p-1 text-[13px] font-medium text-foreground outline-none focus-visible:ring-2 focus-visible:ring-petrol/40 @lg:flex"
		>
			<span className="flex min-w-0 items-center gap-2 px-3 py-[5px]">
				{model?.chefSlug && <ModelSelectorLogo provider={model.chefSlug} />}
				<span className="truncate">{model?.name ?? modelId}</span>
			</span>
			{showCost && (
				// 7ch fits "999.99$", so the pill doesn't jump as the cost grows.
				<span className="box-content min-w-[7ch] flex-none rounded-full bg-raised px-3 py-[5px] text-right text-xs tabular-nums">
					{formatPillCost(cost.knownCost)}
				</span>
			)}
		</span>
	);
	return (
		// nowrap: the right gutter reserves the actions' full width, not their longest word.
		<div className="flex flex-none items-center gap-2 whitespace-nowrap pl-2">
			{showCost ? (
				<HoverCard openDelay={150} closeDelay={100}>
					<HoverCardTrigger asChild>{pill}</HoverCardTrigger>
					<HoverCardContent align="end" className="w-80">
						<CostBreakdown cost={cost} />
					</HoverCardContent>
				</HoverCard>
			) : (
				pill
			)}
			<div ref={setActionsEl} className="flex items-center gap-2" />
		</div>
	);
}

function HeaderBar({
	className,
	children,
}: {
	className?: string;
	children: ReactNode;
}) {
	return (
		// Floats over the conversation, which scrolls behind it to the panel's
		// top edge; the title and the actions stay put in the panel's corners.
		// The title leads from the left; the right slot never shrinks below the
		// actions, so a long title truncates — no overlap.
		// @container: the model pill hides when the header itself is narrow.
		<div className="@container pointer-events-none absolute inset-x-0 top-0 z-20 flex h-(--chat-header-h) items-center gap-3 pl-16 pr-4 md:px-6">
			<div
				className={cn(
					"pointer-events-auto flex min-w-0 items-center gap-3",
					className,
				)}
			>
				{children}
			</div>
			<div className="flex-1" />
			<div className="pointer-events-auto flex flex-none justify-end">
				<ActionsSlot />
			</div>
		</div>
	);
}

/**
 * Glass chat header: the agent's figure (gently animated — the one moving
 * avatar on the screen) and name on the left, model + cost on the right.
 * No hairline: it floats over the conversation (see HeaderBar). The agent name leads to the agent's page, gated on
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
			<HeaderBar className="text-xl">
				<div className="flex size-11 shrink-0 items-center justify-center rounded-full bg-track">
					<AlarmClock className="size-5 text-petrol dark:text-panel-terminal" />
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
				<AgentAvatar color={agentColor} emoji={agentEmoji} size={50} motion />
			</span>
			{agentId ? (
				<button
					type="button"
					onClick={() => {
						void openAgentEditor(agentId);
					}}
					className="min-w-0 cursor-pointer truncate rounded-sm text-xl font-semibold leading-[26px] tracking-[-0.02em] text-foreground transition-colors hover:text-petrol focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-petrol/40"
				>
					{agentName}
				</button>
			) : (
				<span className="min-w-0 truncate text-xl font-semibold leading-[26px] tracking-[-0.02em] text-foreground">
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
