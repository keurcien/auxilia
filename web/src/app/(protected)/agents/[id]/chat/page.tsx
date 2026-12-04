"use client";

import { useState, useEffect, useMemo } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { useParams, useRouter } from "next/navigation";
import {
	type PromptInputMessage,
	usePromptInputController,
} from "@/components/ai-elements/prompt-input";
import ChatPromptInput from "./components/prompt-input";
import { SelectAgentDialog } from "./components/select-agent-dialog";
import { useThreadsStore } from "@/stores/threads-store";
import { useAgentsStore } from "@/stores/agents-store";
import { useRailStore } from "@/stores/rail-store";
import { ThreadRow, shortTimeAgo } from "@/components/layout/app-rail/thread-row";
import { usePendingMessageStore } from "@/stores/pending-message-store";
import { useModelsStore } from "@/stores/models-store";
import * as agentsApi from "@/lib/api/resources/agents";
import * as threadsApi from "@/lib/api/resources/threads";
import { generateUuid } from "@/lib/utils/uuid";
import { ChevronDown } from "lucide-react";
import { Agent, canConfigureAgent } from "@/types/agents";
import type { Thread } from "@/types/threads";
import { AgentAvatar } from "@/components/ui/agent-avatar";
import {
	AgentPillTransition,
	ComposerTransition,
	HeroAvatarTransition,
} from "@/components/ui/shared-transitions";
import { Alert } from "@/components/ui/alert";
import { getDefaultModel } from "@/lib/utils/get-default-model";
import { useAgentReadiness } from "@/hooks/use-agent-readiness";

const RECENT_THREADS = 3;

const StarterChatPage = () => {
	const params = useParams();
	const router = useRouter();
	const agentId = params.id as string;
	const [isCreating, setIsCreating] = useState(false);
	const { modelSelection, starterAgent } = usePromptInputController();
	const selectedModel = modelSelection.value;
	const setSelectedModel = modelSelection.setModel;
	// Reasoning-effort choice for the selected model; null = the model's
	// default. Pinned onto the thread at creation, like the model.
	const [reasoningEffort, setReasoningEffort] = useState<string | null>(null);
	const addThread = useThreadsStore((state) => state.addThread);
	const setRailOpen = useRailStore((state) => state.setOpen);
	const setPendingMessage = usePendingMessageStore(
		(state) => state.setPendingMessage,
	);
	const models = useModelsStore((state) => state.models);
	const fetchModels = useModelsStore((state) => state.fetchModels);
	const [fetchedAgent, setAgent] = useState<Agent | null>(null);
	// The store's copy first: the hero must render in the navigation's own
	// commit, both so nothing pops in and so its view transition can pair
	// with the avatar the user clicked. The fetch then refreshes it.
	const storedAgent = useAgentsStore((state) =>
		state.agents.find((a) => a.id === agentId),
	);
	const agent = fetchedAgent ?? storedAgent ?? null;
	const [isAgentDialogOpen, setIsAgentDialogOpen] = useState(false);
	const {
		ready: agentReady,
		status,
		detail: statusDetail,
		acceptsFiles,
		disconnectedMcpServers,
		refetch: refetchReady,
	} = useAgentReadiness(agentId);

	const handleSubmit = async (message: PromptInputMessage) => {
		if (!message) return;

		const hasText = "text" in message && message.text?.trim();
		const hasFiles =
			"files" in message && message.files && message.files.length > 0;

		if (!hasText && !hasFiles) {
			return;
		}

		const modelId = selectedModel ?? getDefaultModel(models);
		if (!modelId) {
			console.error("No model available to create thread");
			return;
		}

		setIsCreating(true);

		// Generate thread ID on frontend
		const threadId = generateUuid();
		const threadHref = `/agents/${agentId}/chat/${threadId}`;
		// Fetched while the thread is created: an unprefetched route commits an
		// empty frame first, which leaves the composer's view transition
		// (hero slot → thread foot) nothing to pair with.
		router.prefetch(threadHref);
		try {

			// Store the pending message (with files) to be consumed by the thread page
			setPendingMessage(threadId, message);

			// Extract text for display purposes (thread list preview)
			const textContent = "text" in message ? message.text : undefined;

			const created = await threadsApi.createThread({
				id: threadId,
				agentId,
				modelId,
				reasoningEffort,
				firstMessageContent: textContent,
			});

			const thread = {
				...created,
				agentName: agent?.name ?? null,
				agentEmoji: agent?.emoji ?? null,
				agentColor: agent?.color ?? null,
			};

			addThread(thread);

			router.push(threadHref);
		} catch (error) {
			console.error("Error creating thread:", error);
			setIsCreating(false);
			// The parked copy belongs to a thread that was never created.
			usePendingMessageStore.getState().consumePendingMessage(threadId);
			toast.error("Could not start the conversation. Try again.");
			// Rejected, so the composer keeps the draft for a retry.
			throw error;
		}
	};

	// The selected agent's latest threads (the caller's own). Keyed by agent so
	// switching agents never shows the previous agent's list, even briefly.
	const [recent, setRecent] = useState<{ agentId: string; threads: Thread[] }>({
		agentId,
		threads: [],
	});
	// Until the fetch lands, the rail's copy of the thread list stands in.
	const storeThreads = useThreadsStore((state) => state.threads);
	const cachedRecent = useMemo(
		() => storeThreads.filter((t) => t.agentId === agentId).slice(0, RECENT_THREADS),
		[storeThreads, agentId],
	);
	const recentThreads = recent.agentId === agentId ? recent.threads : cachedRecent;
	useEffect(() => {
		let cancelled = false;
		threadsApi
			.listThreads({ limit: RECENT_THREADS, offset: 0 }, agentId)
			.then((page) => {
				if (!cancelled) setRecent({ agentId, threads: page.items });
			})
			.catch((error: unknown) => {
				console.error("Error fetching the agent's threads:", error);
			});
		return () => {
			cancelled = true;
		};
	}, [agentId]);

	useEffect(() => {
		if (models.length === 0) {
			fetchModels().catch((error) => {
				console.error("Error fetching models:", error);
			});
		}
	}, [fetchModels, models.length]);

	useEffect(() => {
		if (selectedModel) {
			return;
		}

		const defaultModel = getDefaultModel(models);
		if (defaultModel) {
			setSelectedModel(defaultModel);
		}
	}, [models, selectedModel, setSelectedModel]);

	useEffect(() => {
		const fetchAgent = async () => {
			const agent = await agentsApi.getAgent(agentId);
			setAgent(agent);
			starterAgent.set({ name: agent.name, emoji: agent.emoji ?? null });
		};
		fetchAgent();
	}, [agentId]);

	const blockedReason =
		status === "sandbox_unavailable"
			? "sandbox"
			: status === "not_configured"
				? "not_configured"
				: null;

	const agentPill = (
		<AgentPillTransition part="pill">
			<button
				type="button"
				onClick={() => {
					setIsAgentDialogOpen(true);
				}}
				title="Choose the agent"
				className="flex h-11 max-w-60 cursor-pointer items-center gap-2 rounded-full bg-track pr-3.5 pl-1.5 text-[13.5px] font-medium text-foreground transition-colors hover:brightness-95 dark:hover:brightness-125"
			>
				<AgentPillTransition part="avatar">
					<AgentAvatar
						color={agent?.color}
						emoji={agent?.emoji ?? starterAgent.value?.emoji}
						size="xs"
					/>
				</AgentPillTransition>
				<AgentPillTransition part="name">
					<span className="truncate">{agent?.name ?? starterAgent.value?.name}</span>
				</AgentPillTransition>
				<AgentPillTransition part="chevron">
				<ChevronDown className="size-3.5 shrink-0 text-meta" />
			</AgentPillTransition>
			</button>
		</AgentPillTransition>
	);

	return (
		// Anchored from the top, never centred: the heading and composer must
		// not move when the agent changes — whatever its readiness banner or
		// number of recent threads, which all render below the composer.
		<div className="mx-auto flex min-h-full w-full max-w-[920px] flex-col items-center gap-8 px-6 pt-[max(4rem,calc(50dvh-12rem))] pb-16">
			<div className="flex flex-col items-center gap-4">
				{/* Fixed box so the heading never shifts while the agent loads. */}
				<HeroAvatarTransition agentId={agentId}>
					<Link
						href={`/agents/${agentId}`}
						title="Open the agent"
						aria-label={`Open ${agent?.name ?? starterAgent.value?.name ?? "the agent"}`}
						className="block size-16 shrink-0 cursor-pointer rounded-full focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
					>
						{(agent ?? starterAgent.value) && (
							<AgentAvatar
								color={agent?.color}
								emoji={agent?.emoji ?? starterAgent.value?.emoji}
								size="xl"
								// Live 3D scene: turns toward the pointer anywhere on the page.
								motion
								hop
							/>
						)}
					</Link>
				</HeroAvatarTransition>
				<h1 className="text-center text-[40px] leading-[1.1] font-semibold tracking-[-0.03em] text-foreground">
					What do you need done?
				</h1>
			</div>

			<div className="w-full space-y-3">
				<ComposerTransition>
					<ChatPromptInput
						size="hero"
						placeholder="Ask anything"
						leadingTools={agentPill}
						blocked={blockedReason !== null}
						onSubmit={(message) => handleSubmit(message)}
						status={isCreating ? "streaming" : "ready"}
						className="w-full"
						selectedModel={selectedModel}
						onModelChange={(modelId) => {
							setSelectedModel(modelId);
							// Levels differ per model — a carried-over choice could be
							// one the new model rejects.
							setReasoningEffort(null);
						}}
						selectedEffort={reasoningEffort}
						onEffortChange={setReasoningEffort}
						agentReady={agentReady}
						acceptsFiles={acceptsFiles}
						disconnectedServers={disconnectedMcpServers}
						onAllConnected={() => {
							refetchReady();
						}}
					/>
				</ComposerTransition>
				{blockedReason === "sandbox" && (
					<div className="flex items-center gap-3 rounded-2xl border border-border bg-card/70 px-4 py-3">
						<p className="flex-1 text-sm text-muted-foreground">
							{statusDetail ?? "This agent's sandbox is not available right now."}{" "}
							Try again in a moment, or ask a workspace admin.
						</p>
						<button
							type="button"
							className="shrink-0 cursor-pointer rounded-full border border-input bg-card px-3 py-1.5 text-[12.5px] font-semibold text-foreground transition-colors hover:border-border-hover"
							onClick={() => {
								refetchReady();
							}}
						>
							Check again
						</button>
					</div>
				)}
				{blockedReason === "not_configured" && (
					<Alert
						variant="error"
						message={
							canConfigureAgent(agent?.currentUserPermission)
								? "This agent's MCP tools aren't configured yet. Configure them in the agent's settings, or choose another agent."
								: "This agent isn't configured yet. Ask its owner to configure it, or choose another agent."
						}
						dismissible={false}
					/>
				)}
			</div>

			{recentThreads.length > 0 && (
				<section aria-label="Recent" className="w-full max-w-[780px]">
					<div className="flex items-center justify-between px-3 pb-1.5 text-[13px] text-meta">
						<h2 className="font-normal">Recent</h2>
						<button
							type="button"
							onClick={() => {
								setRailOpen("history");
							}}
							className="cursor-pointer underline underline-offset-[3px] transition-colors hover:text-foreground"
						>
							All threads
						</button>
					</div>
					{recentThreads.map((thread) => (
						<ThreadRow
							key={thread.id}
							thread={thread}
							when={shortTimeAgo(thread.createdAt)}
							// Every row is the selected agent's.
							agentPlacement="none"
							// Three rows: cheap, and a prefetched thread opens in
							// one commit, so the composer can glide down into it.
							prefetch
							className="px-3 py-2.5 text-[14.5px]"
						/>
					))}
				</section>
			)}

			<SelectAgentDialog
				currentAgentId={agentId}
				open={isAgentDialogOpen}
				onOpenChange={setIsAgentDialogOpen}
				onAgentSelect={(a) => {
					starterAgent.set({ name: a.name, emoji: a.emoji ?? null });
				}}
			/>
		</div>
	);
};

export default StarterChatPage;
