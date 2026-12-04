"use client";

import { cn } from "@/lib/utils";
import { AgentPillTransition } from "@/components/ui/shared-transitions";
import { ModelSelectorLogo } from "@/components/ai-elements/model-selector";
import {
	PromptInput,
	PromptInputAddAttachmentButton,
	PromptInputAttachment,
	PromptInputAttachments,
	PromptInputBody,
	PromptInputButton,
	PromptInputFooter,
	type PromptInputMessage,
	PromptInputTextarea,
	PromptInputTools,
	usePromptInputController,
} from "@/components/ai-elements/prompt-input";
import { BrainIcon, CheckIcon, PlugIcon } from "lucide-react";
import { useRef, useState, useEffect, useMemo, type ReactNode } from "react";
import { toast } from "sonner";
import { DropdownMenu } from "@/components/ui/dropdown-menu";
import { useModelsStore } from "@/stores/models-store";
import { useChatHeaderStore } from "@/stores/chat-header-store";
import { Model } from "@/types/models";
import { MCPServer } from "@/types/mcp-servers";
import { ConnectServersDialog } from "./connect-servers-dialog";
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "@/components/ui/tooltip";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogTitle,
	DialogTrigger,
} from "@/components/ui/dialog";
import { SearchBar } from "@/components/ui/search-bar";

// Glass composer pills: 44px tall, fully round, on the track.
const composerPillClass = cn(
	"h-11 px-4 gap-1.5 rounded-full",
	"text-[13.5px] font-medium text-foreground",
	"bg-track",
	"hover:bg-track hover:brightness-95 dark:hover:brightness-125",
	"data-[state=open]:bg-track",
	"disabled:opacity-60 disabled:cursor-not-allowed",
	"transition-colors",
);

interface ChatPromptInputProps {
	/** A rejected Promise keeps the attachments in the composer, for a retry. */
	onSubmit: (message: PromptInputMessage) => void | Promise<void>;
	/** Two messages already wait behind the running turn: Send is disabled. */
	queueFull?: boolean;
	status: "submitted" | "streaming" | "ready" | "error";
	className?: string;
	stop?: () => void;
	onModelChange?: (modelId: string) => void;
	selectedModel?: string;
	readOnlyModel?: boolean;
	// Reasoning-effort choice for the selected model; null = the model's
	// default. Pinned with the model on existing threads (readOnlyModel).
	selectedEffort?: string | null;
	onEffortChange?: (effort: string | null) => void;
	agentReady?: boolean | null;
	/** Non-image attachments go to the agent's sandbox (readiness `acceptsFiles`). */
	acceptsFiles?: boolean;
	disconnectedServers?: MCPServer[];
	onAllConnected?: () => void;
	/** Overrides the default "Reply to {agent}…" / "Ask anything…". */
	placeholder?: string;
	/** Rendered first in the footer, before the attach button (e.g. an agent picker). */
	leadingTools?: ReactNode;
	/** The agent can't take a message (not configured, sandbox down): typing and Send are off. */
	blocked?: boolean;
	/** "hero": the large first-message composer of the starter page. */
	size?: "default" | "hero";
}

// Human labels for the canonical effort ladder ("none" reads as Off — it
// turns the model's thinking off entirely).
const EFFORT_LABELS = new Map<string, string>([
	["none", "Off"],
	["minimal", "Minimal"],
	["low", "Low"],
	["medium", "Medium"],
	["high", "High"],
	["xhigh", "Extra high"],
	["max", "Max"],
]);

const effortLabel = (effort: string) => EFFORT_LABELS.get(effort) ?? effort;

const ChatPromptInput = ({
	onSubmit,
	queueFull = false,
	status,
	className,
	stop,
	onModelChange,
	selectedModel: externalSelectedModel,
	readOnlyModel = false,
	selectedEffort = null,
	onEffortChange,
	agentReady,
	acceptsFiles = false,
	disconnectedServers = [],
	onAllConnected,
	placeholder,
	leadingTools,
	blocked = false,
	size = "default",
}: ChatPromptInputProps) => {
	const hero = size === "hero";
	const [connectDialogOpen, setConnectDialogOpen] = useState(false);
	const models = useModelsStore((state) => state.models);
	const fetchModels = useModelsStore((state) => state.fetchModels);
	const agentName = useChatHeaderStore((state) => state.agentName);
	const [model, setModel] = useState<string | undefined>(undefined);
	const [modelSelectorOpen, setModelSelectorOpen] = useState(false);
	const [modelSearch, setModelSearch] = useState("");
	const textareaRef = useRef<HTMLTextAreaElement>(null);

	const currentModel = externalSelectedModel ?? model;
	const selectedModelData = models.find((m) => m.id === currentModel);
	const effortLevels = selectedModelData?.reasoningEffortLevels ?? [];
	const effortDefault = selectedModelData?.reasoningEffortDefault ?? null;
	// A stored effort the catalog no longer declares is clamped to the model
	// default at run time — don't display it as if it were in effect. When the
	// model itself is unknown (e.g. disabled, absent from the picker list) the
	// levels can't be checked, so trust the stored value.
	const validatedEffort =
		selectedEffort &&
		(selectedModelData === undefined || effortLevels.includes(selectedEffort))
			? selectedEffort
			: null;
	// Pill label: the explicit choice, else the model's declared default
	// level, else Auto (provider-managed/dynamic).
	const effortPillLabel = validatedEffort
		? effortLabel(validatedEffort)
		: effortDefault
			? effortLabel(effortDefault)
			: "Auto";
	// Two independent rules. Images need a model with vision — per model, not
	// per chef: e.g. GLM 5.3 Flash accepts images while plain GLM 5.3 does not;
	// an unknown model (not in the picker list, e.g. a disabled pinned model)
	// is allowed. Any other file needs the agent's sandbox (`acceptsFiles`),
	// which also takes images as plain files on a model without vision.
	const vision = selectedModelData === undefined || selectedModelData.multimodal;
	const noAttachments = !vision && !acceptsFiles;
	const promptController = usePromptInputController();
	// Files queued while the agent could take them, and it no longer can.
	useEffect(() => {
		if (acceptsFiles) return;
		for (const file of promptController.attachments.files) {
			if (!file.mediaType.startsWith("image/")) promptController.attachments.remove(file.id);
		}
	}, [acceptsFiles, promptController.attachments]);

	// Editable composer only: normalize a stale selection in the parent state
	// too (not just the display), so what's shown as Default/Auto is also what
	// gets submitted. Read-only threads keep their pinned value — the backend
	// clamps it at run time.
	useEffect(() => {
		if (
			!readOnlyModel &&
			selectedEffort &&
			selectedModelData !== undefined &&
			!selectedModelData.reasoningEffortLevels.includes(selectedEffort)
		) {
			onEffortChange?.(null);
		}
	}, [readOnlyModel, selectedEffort, selectedModelData, onEffortChange]);

	const handleModelChange = (modelId: string) => {
		setModel(modelId);
		onModelChange?.(modelId);
	};

	const groupedModels = useMemo(() => {
		const q = modelSearch.trim().toLowerCase();
		const filtered = q
			? models.filter(
					(m) =>
						m.name.toLowerCase().includes(q) ||
						m.chef.toLowerCase().includes(q),
				)
			: models;
		return filtered.reduce(
			(acc, model) => {
				acc[model.chef] = acc[model.chef] || [];
				acc[model.chef].push(model);
				return acc;
			},
			{} as Record<string, Model[]>,
		);
	}, [models, modelSearch]);

	const hasModelResults = Object.keys(groupedModels).length > 0;

	const handleModelSelectorOpenChange = (open: boolean) => {
		setModelSelectorOpen(open);
		if (!open) setModelSearch("");
	};

	// A send still uploading its files: submitting again would send them twice.
	const [uploading, setUploading] = useState(false);
	const handleSubmit = (message: PromptInputMessage): void | Promise<void> => {
		if (!message || uploading) return;

		const hasText = Boolean("text" in message && message.text);
		const hasAttachments = Boolean("files" in message && message.files?.length);
		if (!(hasText || hasAttachments)) {
			return;
		}
		const result = onSubmit(message);
		if (!(result instanceof Promise)) return result;
		setUploading(true);
		return result.finally(() => {
			setUploading(false);
		});
	};

	useEffect(() => {
		// Only fetch if we don't have models yet
		if (models.length === 0) {
			fetchModels();
		}
	}, [fetchModels, models.length]);

	return (
		<>
			<PromptInput
				globalDrop
				multiple
				accept={acceptsFiles ? undefined : "image/*"}
				disableAttachments={noAttachments}
				onError={(error) => {
					toast.error(
						error.code === "accept"
							? "Only images can be attached for this agent."
							: error.message,
					);
				}}
				onSubmit={handleSubmit}
				className={cn(
					hero ? "min-h-[188px]" : "min-h-[116px]",
					"transition-all duration-200",
					// Glass composer: a borderless white card, 26px radius, depth from
					// the card shadow. No focus ring or border change on focus.
					"[&>[data-slot=input-group]]:rounded-[26px]",
					"[&>[data-slot=input-group]]:border-0",
					"[&>[data-slot=input-group]]:bg-card",
					"dark:[&>[data-slot=input-group]]:bg-white/[0.06]",
					"[&>[data-slot=input-group]]:shadow-composer",
					"[&>[data-slot=input-group]]:has-[[data-slot=input-group-control]:focus-visible]:ring-0",
					className,
				)}
			>
				<PromptInputAttachments className="px-[18px] pt-4">
					{(attachment) => <PromptInputAttachment data={attachment} />}
				</PromptInputAttachments>
				<PromptInputBody>
					<PromptInputTextarea
						ref={textareaRef}
						disabled={agentReady === false || blocked}
						placeholder={
							placeholder ?? (agentName ? `Reply to ${agentName}…` : "Ask anything…")
						}
						className={cn(
							hero
								? // md: too — the base textarea sets md:text-base, which would win.
									"min-h-[108px] px-7 pt-6 pb-2 text-[20px] leading-[30px] md:text-[20px]"
								: "px-5 pt-4 pb-1.5 text-[15.5px] leading-[23px]",
							"text-foreground",
							"placeholder:text-muted-foreground",
						)}
					/>
				</PromptInputBody>
				<PromptInputFooter className={hero ? "px-4 pt-0 pb-4" : "px-2.5 pt-0 pb-2.5"}>
					<PromptInputTools className="gap-2">
						{leadingTools}
						{/* The rest of the tools, as one block: on an agent switch it slides
						    with the agent pill's new width instead of jumping. */}
						<AgentPillTransition part="tools">
							<div className="flex items-center gap-2">
								{noAttachments ? (
									<Tooltip>
										<TooltipTrigger asChild>
											<span>
												<PromptInputAddAttachmentButton
													disabled
													className={cn(composerPillClass, "w-11 px-0")}
												/>
											</span>
										</TooltipTrigger>
										<TooltipContent>
											File uploads are unavailable for this model and agent.
										</TooltipContent>
									</Tooltip>
								) : (
									<PromptInputAddAttachmentButton
										disabled={agentReady === false}
										className={cn(
											composerPillClass,
											"w-11 px-0",
										)}
									/>
								)}
								{readOnlyModel ? (
									<PromptInputButton disabled className={composerPillClass}>
										{selectedModelData?.chefSlug && (
											<ModelSelectorLogo provider={selectedModelData.chefSlug} />
										)}
										{selectedModelData?.name && (
											<span className="truncate text-left">
												{selectedModelData.name}
											</span>
										)}
									</PromptInputButton>
								) : (
									<Dialog
										open={modelSelectorOpen}
										onOpenChange={handleModelSelectorOpenChange}
									>
										<DialogTrigger asChild>
											<PromptInputButton className={composerPillClass}>
												{selectedModelData ? (
													<>
														<ModelSelectorLogo
															provider={selectedModelData.chefSlug}
														/>
														<span className="truncate text-left">
															{selectedModelData.name}
														</span>
													</>
												) : (
													<span className="truncate text-left text-meta dark:text-panel-dim">
														Select model
													</span>
												)}
											</PromptInputButton>
										</DialogTrigger>
										<DialogContent className="gap-0 p-0">
											<div className="px-6 pt-6 pb-4">
												<DialogTitle>Select a model</DialogTitle>
												<DialogDescription className="mt-1.5">
													Choose the model powering this chat
												</DialogDescription>
											</div>

											<div className="px-6 pb-3">
												<SearchBar
													placeholder="Search models..."
													value={modelSearch}
													onChange={setModelSearch}
												/>
											</div>

											<div className="px-4 pb-5 max-h-[55vh] overflow-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
												{!hasModelResults ? (
													<div className="px-4 py-8 text-center text-[13px] text-meta dark:text-panel-dim">
														No models found.
													</div>
												) : (
													Object.entries(groupedModels).map(
														([chefName, chefModels]) => (
															<div key={chefName} className="px-2 pt-2">
																<div className="px-3 pb-1.5 text-[12.5px] font-medium text-meta dark:text-panel-dim">
																	{chefName}
																</div>
																<div className="flex flex-col gap-0.5">
																	{chefModels.map((m) => {
																		const isActive = currentModel === m.id;
																		return (
																			<button
																				key={m.id}
																				type="button"
																				onClick={() => {
																					handleModelChange(m.id);
																					handleModelSelectorOpenChange(false);
																				}}
																				className={cn(
																					"flex w-full items-center gap-3 px-3 py-2.5 rounded-lg cursor-pointer transition-colors text-left outline-none",
																					"text-[13.5px] font-medium text-foreground",
																					isActive
																						? "bg-petrol-tint dark:bg-white/10"
																						: "hover:bg-hover dark:hover:bg-white/5",
																				)}
																			>
																				<ModelSelectorLogo provider={m.chefSlug} />
																				<span className="flex-1 truncate">
																					{m.name}
																				</span>
																				{isActive && (
																					<CheckIcon
																						className="ml-auto size-4 shrink-0 text-petrol"
																						strokeWidth={3}
																					/>
																				)}
																			</button>
																		);
																	})}
																</div>
															</div>
														),
													)
												)}
											</div>
										</DialogContent>
									</Dialog>
								)}
								{readOnlyModel
									? // Existing threads pin the effort with the model — show it
										// only when one was explicitly chosen (and still declared).
										validatedEffort && (
											<PromptInputButton disabled className={composerPillClass}>
												<BrainIcon className="size-3.5" />
												<span className="truncate text-left">
													{effortLabel(validatedEffort)}
												</span>
											</PromptInputButton>
										)
									: effortLevels.length > 0 && (
											<DropdownMenu
												align="start"
												side="top"
												items={[
													{
														label: effortDefault
															? `Default (${effortLabel(effortDefault)})`
															: "Auto",
														active: !validatedEffort,
														onClick: () => {
															onEffortChange?.(null);
														},
													},
													...effortLevels.map((level) => ({
														label: effortLabel(level),
														active: validatedEffort === level,
														onClick: () => {
															onEffortChange?.(level);
														},
													})),
												]}
												trigger={
													<PromptInputButton className={composerPillClass}>
														<BrainIcon className="size-3.5" />
														<span className="truncate text-left">
															{effortPillLabel}
														</span>
													</PromptInputButton>
												}
											/>
										)}
							</div>
						</AgentPillTransition>
					</PromptInputTools>
					{agentReady === false ? (
						<ConnectButton
							onClick={() => {
								setConnectDialogOpen(true);
							}}
						/>
					) : (
						<SubmitButton
							status={status}
							stop={stop}
							queueFull={queueFull}
							uploading={uploading}
							blocked={blocked}
						/>
					)}
				</PromptInputFooter>
			</PromptInput>
			<ConnectServersDialog
				open={connectDialogOpen}
				onOpenChange={setConnectDialogOpen}
				disconnectedServers={disconnectedServers}
				onAllConnected={() => onAllConnected?.()}
			/>
		</>
	);
};

const SubmitButton = ({
	status,
	stop,
	queueFull,
	uploading,
	blocked = false,
}: {
	status: "submitted" | "streaming" | "ready" | "error";
	stop?: () => void;
	queueFull: boolean;
	uploading: boolean;
	blocked?: boolean;
}) => {
	const controller = usePromptInputController();
	const hasContent =
		Boolean(controller.textInput.value.trim()) || controller.attachments.files.length > 0;
	// While a turn runs, anything to send turns Stop back into Send (it queues).
	const isStreaming = status === "streaming" && !hasContent;
	const isDisabled = isStreaming ? false : !hasContent || queueFull || uploading || blocked;

	return (
		<button
			title={
				isStreaming
					? undefined
					: uploading
						? "Uploading files…"
						: queueFull
							? "Queue is full"
							: undefined
			}
			type={isStreaming ? "button" : "submit"}
			disabled={isDisabled}
			onClick={(e) => {
				if (isStreaming && stop) {
					e.preventDefault();
					stop();
				}
			}}
			className={cn(
				"flex size-[46px] items-center justify-center rounded-full transition-all",
				isDisabled
					? "cursor-not-allowed bg-track text-ghost dark:text-panel-dim"
					: "accent-gloss cursor-pointer hover:brightness-110 active:scale-95",
			)}
		>
			{isStreaming ? (
				<svg
					width="20"
					height="20"
					viewBox="0 0 20 20"
					fill="currentColor"
					xmlns="http://www.w3.org/2000/svg"
				>
					<rect x="5" y="5" width="10" height="10" rx="2" />
				</svg>
			) : (
				<svg
					width="20"
					height="20"
					viewBox="0 0 20 20"
					fill="currentColor"
					xmlns="http://www.w3.org/2000/svg"
				>
					<path d="M8.99992 16V6.41407L5.70696 9.70704C5.31643 10.0976 4.68342 10.0976 4.29289 9.70704C3.90237 9.31652 3.90237 8.6835 4.29289 8.29298L9.29289 3.29298L9.36907 3.22462C9.76184 2.90427 10.3408 2.92686 10.707 3.29298L15.707 8.29298L15.7753 8.36915C16.0957 8.76192 16.0731 9.34092 15.707 9.70704C15.3408 10.0732 14.7618 10.0958 14.3691 9.7754L14.2929 9.70704L10.9999 6.41407V16C10.9999 16.5523 10.5522 17 9.99992 17C9.44764 17 8.99992 16.5523 8.99992 16Z" />
				</svg>
			)}
		</button>
	);
};

const ConnectButton = ({ onClick }: { onClick: () => void }) => {
	return (
		<button
			type="button"
			onClick={onClick}
			className={cn(
				"accent-gloss flex h-[46px] cursor-pointer items-center gap-2 rounded-full px-5 transition-all",
				"text-sm font-medium hover:brightness-110",
			)}
		>
			<PlugIcon size={16} />
			<span>Connect</span>
		</button>
	);
};

export default ChatPromptInput;
