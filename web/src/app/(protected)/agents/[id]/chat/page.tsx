"use client";

import { useState, useEffect } from "react";
import { toast } from "sonner";
import { useParams, useRouter } from "next/navigation";
import {
	type PromptInputMessage,
	usePromptInputController,
} from "@/components/ai-elements/prompt-input";
import ChatPromptInput from "./components/prompt-input";
import { SelectAgentDialog } from "./components/select-agent-dialog";
import { useThreadsStore } from "@/stores/threads-store";
import { usePendingMessageStore } from "@/stores/pending-message-store";
import { useModelsStore } from "@/stores/models-store";
import * as agentsApi from "@/lib/api/resources/agents";
import * as threadsApi from "@/lib/api/resources/threads";
import { generateUuid } from "@/lib/utils/uuid";
import { ChevronDown } from "lucide-react";
import { Agent, canConfigureAgent } from "@/types/agents";
import { AgentAvatar } from "@/components/ui/agent-avatar";
import { Alert } from "@/components/ui/alert";
import { getDefaultModel } from "@/lib/utils/get-default-model";
import { useAgentReadiness } from "@/hooks/use-agent-readiness";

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
	const setPendingMessage = usePendingMessageStore(
		(state) => state.setPendingMessage,
	);
	const models = useModelsStore((state) => state.models);
	const fetchModels = useModelsStore((state) => state.fetchModels);
	const [agent, setAgent] = useState<Agent | null>(null);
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

			router.push(`/agents/${agentId}/chat/${threadId}`);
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

	return (
		<div className="container mx-auto h-full flex flex-col items-center justify-center max-w-4xl px-6">
			<div className="w-full max-w-3xl space-y-8">
				<div className="text-center space-y-4">
					<button
						onClick={() => {
							setIsAgentDialogOpen(true);
						}}
						className="mx-auto flex cursor-pointer flex-col items-center gap-3 transition-opacity hover:opacity-80"
					>
						<AgentAvatar
							color={agent?.color}
							emoji={agent?.emoji || starterAgent.value?.emoji}
							size={112}
							motion
						/>
						<span className="flex items-center gap-2">
							<h1 className="font-display text-[44px] font-medium leading-[48px] tracking-[-0.035em]">
								{agent?.name || starterAgent.value?.name}
							</h1>
							<ChevronDown className="mt-2 size-5 text-muted-foreground" />
						</span>
					</button>
					{status !== "not_configured" && status !== "sandbox_unavailable" && (
						<p className="text-lg text-muted-foreground">
							Ask me anything to begin
						</p>
					)}
				</div>

				<div className="w-full">
					{status === "sandbox_unavailable" ? (
						<div className="flex items-center gap-3 rounded-lg border border-border bg-muted/50 px-4 py-3">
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
					) : status === "not_configured" ? (
						<Alert
							variant="error"
							message={
								canConfigureAgent(agent?.currentUserPermission)
									? "This agent's MCP tools aren't configured yet. Configure them in the agent's settings."
									: "Agent is not configured yet. Contact agent owner to configure it first."
							}
							dismissible={false}
						/>
					) : (
						<ChatPromptInput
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
					)}
				</div>

				<SelectAgentDialog
					open={isAgentDialogOpen}
					onOpenChange={setIsAgentDialogOpen}
					onAgentSelect={(a) => {
						starterAgent.set({ name: a.name, emoji: a.emoji ?? null });
					}}
				/>
			</div>
		</div>
	);
};

export default StarterChatPage;
