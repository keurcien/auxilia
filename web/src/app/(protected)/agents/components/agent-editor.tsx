"use client";

import { useState, useMemo, useRef, useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import EmojiPicker, { EmojiClickData, Theme } from "emoji-picker-react";
import {
	ArchiveIcon,
	ChevronDown,
	History,
	MoreHorizontal,
	Pencil,
	Play,
	Tag,
	Users,
} from "lucide-react";
import { AGENT_COLORS } from "@/lib/colors";
import { AgentAvatar } from "@/components/ui/agent-avatar";
import { useTheme } from "next-themes";
import { Agent } from "@/types/agents";
import AgentToolList from "../[id]/components/agent-tool-list";
import AgentSubagentList from "../[id]/components/agent-subagent-list";
import AgentSkillList from "../[id]/components/agent-skill-list";
import AgentTagsPanel from "./agent-tags-panel";
import AgentPermissionsPanel from "./agent-permissions-panel";
import AgentLangfusePanel from "./agent-langfuse-panel";
import { AgentSectionNav, type EditorSection } from "./agent-section-nav";
import { MessageResponse } from "@/components/ai-elements/message";
import { getApiErrorMessage } from "@/lib/api/errors";
import * as langfuseApi from "@/lib/api/resources/langfuse";
import { toast } from "sonner";
import { useAgentsStore } from "@/stores/agents-store";
import { useThreadsStore } from "@/stores/threads-store";
import { useSkillsStore } from "@/stores/skills-store";
import { useUserStore } from "@/stores/user-store";
import { DropdownMenu } from "@/components/ui/dropdown-menu";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import {
	AgentFormState,
	defaultAgentForm,
	fromAgent,
	isFormDirty,
	toPayload,
} from "../lib/agent-form";

// Header actions: white pills on the glass, one petrol primary.
const PILL_BUTTON =
	"inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-full bg-raised px-5 text-sm font-medium text-foreground shadow-pill transition-transform active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50";
const ACCENT_BUTTON =
	"accent-gloss inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-full px-5 text-sm font-medium transition-[filter,transform] hover:brightness-110 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50";

const slugify = (name: string) =>
	name.trim().toLowerCase().replace(/\s+/g, "-") || "…";

interface AgentEditorProps {
	/** Undefined = create mode (`/agents/new` draft). */
	agent?: Agent;
	/** Read mode — inputs render disabled, instructions as markdown. */
	readOnly?: boolean;
	/** Provided in read mode when the viewer may edit — shows the Edit button. */
	onEdit?: () => void;
	onSaved: (agent: Agent) => void;
	/** Discard/Cancel: back to read mode (detail) or leave the page (create). */
	onCancel: () => void;
}

const EDITOR_SECTIONS: EditorSection[] = [
	{ id: "instructions", label: "Instructions" },
	{ id: "tools", label: "Tools" },
	{ id: "skills", label: "Skills" },
	{ id: "subagents", label: "Subagents" },
];

export default function AgentEditor({
	agent,
	readOnly = false,
	onEdit,
	onSaved,
	onCancel,
}: AgentEditorProps) {
	const router = useRouter();
	const { resolvedTheme } = useTheme();
	const updateAgent = useAgentsStore((state) => state.updateAgent);
	const createAgent = useAgentsStore((state) => state.createAgent);
	const saveAgentConfig = useAgentsStore((state) => state.saveAgentConfig);
	const refreshAgent = useAgentsStore((state) => state.refreshAgent);
	const archiveAgent = useAgentsStore((state) => state.archiveAgent);
	const markAgentArchived = useThreadsStore((state) => state.markAgentArchived);
	const librarySkills = useSkillsStore((state) => state.skills);
	const isWorkspaceAdmin = useUserStore((state) => state.user?.role === "admin");

	const canManageAgent =
		agent?.currentUserPermission === "owner" ||
		agent?.currentUserPermission === "admin";

	// Tag assignment is an instant action (own PATCH, not part of the config
	// draft), so it stays available to editors even in read mode.
	const canEditAgent =
		!agent ||
		canManageAgent ||
		agent.currentUserPermission === "editor";

	// Snapshot taken on mount — the dirty baseline. Re-derives when the agent
	// is saved (the store hands back a fresh object), never from form edits.
	const initialForm = useMemo(
		() => (agent ? fromAgent(agent) : defaultAgentForm()),
		[agent],
	);
	const [form, setForm] = useState<AgentFormState>(initialForm);
	// Enabled skills whose scripts need the sandbox — the tool list warns
	// before the sandbox is removed while any exist.
	const scriptSkillNames = useMemo(
		() =>
			form.skillIds
				.map(
					(id) =>
						librarySkills.find((s) => s.id === id) ??
						agent?.skills?.find((s) => s.id === id),
				)
				// A type predicate, so `map` sees a defined value: a plain boolean
				// filter does not narrow, which is what the `!` was standing in for.
				.filter((s): s is NonNullable<typeof s> => s !== undefined && s.scriptCount > 0)
				.map((s) => s.name),
		[form.skillIds, librarySkills, agent?.skills],
	);
	// The page body is the agent's config draft (instructions, tools, skills,
	// subagents — saved together). What applies instantly and sits outside
	// the draft opens from the header: sharing, the gallery tag, versions.
	const [shareOpen, setShareOpen] = useState(false);
	const [tagOpen, setTagOpen] = useState(false);
	const [versionsOpen, setVersionsOpen] = useState(false);
	const [isSaving, setIsSaving] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [showEmojiPicker, setShowEmojiPicker] = useState(false);
	// The "Add tool" dialog is controlled here so the Skills section can
	// open it ("Turn on code execution") on a skill whose scripts need one.
	const [addToolOpen, setAddToolOpen] = useState(false);
	const emojiPickerRef = useRef<HTMLDivElement>(null);
	const [langfuseEnabled, setLangfuseEnabled] = useState(false);
	// The Langfuse version picked into the draft instructions — labelled
	// production on save. Discard remounts the editor, which drops it.
	const [langfuseVersion, setLangfuseVersion] =
		useState<langfuseApi.LangfusePromptVersion | null>(null);

	useEffect(() => {
		if (!agent) return;
		void langfuseApi.isLangfuseEnabled().then(setLangfuseEnabled);
	}, [agent]);
	// The production prompt's text, when the agent is managed by Langfuse —
	// drives the "diverged" hint under the instructions.
	const [langfuseProduction, setLangfuseProduction] = useState<string | null>(null);
	const agentId = agent?.id;
	useEffect(() => {
		if (readOnly || !agentId || !canEditAgent || !langfuseEnabled) return;
		langfuseApi
			.getLangfusePrompt(agentId)
			.then((prompt) => {
				setLangfuseProduction(prompt.production?.text ?? null);
			})
			.catch(() => {
				// No hint when Langfuse is unreachable; the Versions tab shows the error.
			});
	}, [readOnly, agentId, canEditAgent, langfuseEnabled]);
	const showLangfuseHint =
		!readOnly &&
		langfuseProduction !== null &&
		form.instructions.trim() !== langfuseProduction.trim();

	const setField = <K extends keyof AgentFormState>(
		key: K,
		value: AgentFormState[K],
	) => {
		setForm((prev) => ({ ...prev, [key]: value }));
	};

	// A picked Langfuse version counts as a change even when its text equals
	// the saved instructions: saving it is what labels it production.
	const isDirty =
		!readOnly && (isFormDirty(form, initialForm) || langfuseVersion !== null);
	// Read by callbacks that fire after an await (the subagent gate waits for
	// the agents store), so they see the draft as it is then, not at click.
	const isDirtyRef = useRef(isDirty);
	const scrollRef = useRef<HTMLDivElement>(null);
	isDirtyRef.current = isDirty;
	const canSave = Boolean(form.name.trim() && form.instructions.trim());

	const showVersions = Boolean(agent && canEditAgent && langfuseEnabled);

	useEffect(() => {
		const handleClickOutside = (event: MouseEvent) => {
			if (
				emojiPickerRef.current &&
				!emojiPickerRef.current.contains(event.target as Node)
			) {
				setShowEmojiPicker(false);
			}
		};

		if (showEmojiPicker) {
			document.addEventListener("mousedown", handleClickOutside);
		}

		return () => {
			document.removeEventListener("mousedown", handleClickOutside);
		};
	}, [showEmojiPicker]);

	// Warn before leaving the page with unsaved changes.
	useEffect(() => {
		if (!isDirty) return;
		const handleBeforeUnload = (event: BeforeUnloadEvent) => {
			event.preventDefault();
		};
		window.addEventListener("beforeunload", handleBeforeUnload);
		return () => {
			window.removeEventListener("beforeunload", handleBeforeUnload);
		};
	}, [isDirty]);

	const handleEmojiClick = (emojiData: EmojiClickData) => {
		setField("emoji", emojiData.emoji);
		setShowEmojiPicker(false);
	};

	const handleSave = async () => {
		if (!canSave) return;
		setIsSaving(true);
		setError(null);
		try {
			const saved: Agent = agent
				? await saveAgentConfig(agent.id, toPayload(form))
				: await createAgent(toPayload(form));

			// Refresh agents whose isSubagent flag changed with this save.
			const before = new Set(initialForm.subagentIds);
			const after = new Set(form.subagentIds);
			const affected = [
				...form.subagentIds.filter((id) => !before.has(id)),
				...initialForm.subagentIds.filter((id) => !after.has(id)),
			];
			// Supervisor links changed: the linked agents' `isSubagent` flag did too.
			await Promise.all(affected.map((id) => refreshAgent(id).catch(() => {})));

			// Only a version saved as picked is released; a hand edit after the
			// pick stays local until someone publishes it.
			if (
				agent &&
				isWorkspaceAdmin &&
				langfuseVersion &&
				// The saved payload is trimmed; the backend compares stripped text.
				form.instructions.trim() === langfuseVersion.text.trim()
			) {
				await langfuseApi
					.promoteLangfuseVersion(agent.id, langfuseVersion.version)
					.catch((err: unknown) => {
						toast.error(
							getApiErrorMessage(err, "Saved, but labelling the Langfuse version production failed."),
						);
					});
			}

			onSaved(saved);
		} catch (err) {
			setError(getApiErrorMessage(err, "Failed to save the agent."));
		} finally {
			setIsSaving(false);
		}
	};

	const handleDiscard = () => {
		if (isDirty && !confirm("Discard unsaved changes?")) {
			return;
		}
		onCancel();
	};

	const handleArchive = async () => {
		if (!agent) return;
		if (!confirm("Are you sure you want to archive this agent?")) {
			return;
		}
		try {
			await archiveAgent(agent.id);
			markAgentArchived(agent.id);
			router.push("/agents");
		} catch (err) {
			console.error("Error archiving agent:", err);
			setError(getApiErrorMessage(err, "Failed to archive the agent."));
		}
	};

	const fieldInputClass =
		"w-full rounded-full border border-(--glass-border) bg-glass-field px-4 outline-none transition-shadow placeholder:text-muted-foreground focus:ring-[3px] focus:ring-ring/25 disabled:cursor-default";

	return (
		<div
			ref={scrollRef}
			className="@container flex h-full min-w-0 flex-1 flex-col gap-6 overflow-y-auto px-4 pt-5 pb-9 animate-in fade-in duration-300 sm:px-7 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
			{/* Header bar */}
			<header className="flex shrink-0 flex-wrap items-center gap-3 pl-12 md:pl-0">
				<span className="min-w-0 truncate tabular-nums text-[13px] text-muted-foreground">
					<Link href="/agents" className="transition-colors hover:text-petrol">
						agents
					</Link>{" "}
					/{" "}
					<span className="font-medium text-foreground">
						{slugify(form.name)}
					</span>
				</span>
				{isDirty && (
					<span className="rounded-full bg-warning-bg px-2.5 py-[3px] text-xs font-medium text-warning">
						Unsaved
					</span>
				)}
				<div className="ml-auto flex shrink-0 flex-wrap items-center gap-2.5">
					{agent && canManageAgent && (
						<DropdownMenu
							trigger={
								<button
									type="button"
									aria-label="More actions"
									className="flex size-11 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-track hover:text-foreground data-[state=open]:bg-track"
								>
									<MoreHorizontal className="size-[18px]" />
								</button>
							}
							items={[
								{
									label: "View thread history",
									icon: <History />,
									onClick: () => {
										router.push(`/agents/${agent.id}/threads`);
									},
								},
								{ separator: true as const },
								{
									label: "Archive agent",
									icon: <ArchiveIcon />,
									destructive: true,
									onClick: () => {
										void handleArchive();
									},
								},
							]}
						/>
					)}
					{agent && canManageAgent && (
						<button
							type="button"
							onClick={() => {
								setShareOpen(true);
							}}
							className={PILL_BUTTON}
						>
							<Users className="size-4" />
							Share
						</button>
					)}
					{readOnly && onEdit && (
						<button type="button" onClick={onEdit} className={PILL_BUTTON}>
							Edit
						</button>
					)}
					{!readOnly && (
						<button
							type="button"
							disabled={isSaving}
							onClick={handleDiscard}
							className={PILL_BUTTON}
						>
							{agent ? "Discard" : "Cancel"}
						</button>
					)}
					{agent && (
						<button
							type="button"
							title="Opens the real chat with the last saved configuration"
							onClick={() => {
								router.push(`/agents/${agent.id}/chat`);
							}}
							// The page's one petrol action while reading; once editing,
							// Save takes that role.
							className={readOnly ? ACCENT_BUTTON : PILL_BUTTON}
						>
							<Play className="size-[13px]" fill="currentColor" />
							Test in chat
						</button>
					)}
					{!readOnly && (
						<button
							type="button"
							disabled={isSaving || !canSave || Boolean(agent && !isDirty)}
							onClick={() => {
								void handleSave();
							}}
							className={ACCENT_BUTTON}
						>
							{isSaving
								? "Saving…"
								: agent
									? "Save changes"
									: "Create agent"}
						</button>
					)}
				</div>
			</header>

			{error && (
				<div className="mx-auto w-full max-w-3xl shrink-0 rounded-[18px] bg-destructive/10 px-4 py-3 text-[13.5px] text-destructive">
					{error}
				</div>
			)}

			{/* Identity: the agent's figure beside its description and name.
			    Identity and configuration share one centred column, a page you
			    read top to bottom; the action bar above stays full width. */}
			<div className="mx-auto flex w-full max-w-3xl shrink-0 flex-wrap items-center gap-6">
				<div className="relative shrink-0">
					<button
						type="button"
						disabled={readOnly}
						title={readOnly ? undefined : "Change look"}
						aria-label="Change look"
						onClick={() => {
							setShowEmojiPicker(!showEmojiPicker);
						}}
						className="block cursor-pointer rounded-3xl transition-transform hover:scale-[1.03] disabled:cursor-default disabled:hover:scale-100"
					>
						<AgentAvatar
							color={form.color}
							emoji={form.emoji}
							size="hero"
							motion
						/>
					</button>
					{!readOnly && (
						<span className="pointer-events-none absolute bottom-0 right-1 flex size-8 items-center justify-center rounded-full bg-raised shadow-pill">
							<Pencil className="size-3.5 text-foreground" />
						</span>
					)}
					{showEmojiPicker && (
						<div
							ref={emojiPickerRef}
							className="absolute left-0 top-full z-50 mt-2"
						>
							<EmojiPicker
								onEmojiClick={handleEmojiClick}
								theme={resolvedTheme === "dark" ? Theme.DARK : Theme.LIGHT}
								skinTonesDisabled
								previewConfig={{ showPreview: false }}
							/>
							<div className="flex items-center justify-center gap-2 rounded-b-lg bg-card px-3 py-2.5 shadow-card">
								{AGENT_COLORS.map((c) => (
									<button
										key={c}
										type="button"
										aria-label={`Colour ${c}`}
										onClick={() => {
											setField("color", c);
										}}
										style={{ backgroundColor: c }}
										className={`size-7 cursor-pointer rounded-full transition-transform hover:scale-110 ${
											form.color === c ? "ring-2 ring-meta ring-offset-2" : ""
										}`}
									/>
								))}
							</div>
						</div>
					)}
				</div>
				{readOnly ? (
					// Most viewers never edit — the identity reads as plain text,
					// no input chrome.
					<div className="flex min-w-0 flex-[1_1_280px] flex-col gap-2.5">
						{form.description && (
							<p className="text-lg leading-6 text-muted-foreground text-pretty">
								{form.description}
							</p>
						)}
						<h1 className="font-display text-[44px] font-medium leading-[48px] tracking-[-0.035em] text-foreground text-balance">
							{form.name}
						</h1>
						{agent && (agent.tag || canEditAgent) && (
							<button
								type="button"
								disabled={!canEditAgent}
								onClick={() => {
									setTagOpen(true);
								}}
								title="The gallery section this agent appears under"
								className="inline-flex h-8 cursor-pointer items-center gap-1.5 self-start rounded-full bg-track px-3 text-[13px] font-medium text-foreground transition-colors hover:bg-hover disabled:cursor-default disabled:hover:bg-track focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-petrol/40"
							>
								<Tag className="size-3.5 text-muted-foreground" />
								{agent.tag ? (
									agent.tag.name
								) : (
									<span className="text-muted-foreground">Add tag</span>
								)}
								{canEditAgent && (
									<ChevronDown className="size-3.5 text-muted-foreground" />
								)}
							</button>
						)}
					</div>
				) : (
					<div className="flex min-w-0 flex-[1_1_280px] flex-col gap-2.5">
						<input
							type="text"
							maxLength={255}
							value={form.description}
							onChange={(e) => {
								setField("description", e.target.value);
							}}
							aria-label="Description"
							placeholder="Describe what this agent does"
							className={cn(fieldInputClass, "h-11 text-[15px] text-foreground")}
						/>
						<input
							type="text"
							maxLength={255}
							value={form.name}
							onChange={(e) => {
								setField("name", e.target.value);
							}}
							aria-label="Agent name"
							placeholder="Agent name"
							className={cn(
								fieldInputClass,
								"h-14 font-display text-[26px] font-medium tracking-[-0.03em] text-foreground",
							)}
						/>
						{agent && (agent.tag || canEditAgent) && (
							<button
								type="button"
								disabled={!canEditAgent}
								onClick={() => {
									setTagOpen(true);
								}}
								title="The gallery section this agent appears under"
								className="inline-flex h-8 cursor-pointer items-center gap-1.5 self-start rounded-full bg-track px-3 text-[13px] font-medium text-foreground transition-colors hover:bg-hover disabled:cursor-default disabled:hover:bg-track focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-petrol/40"
							>
								<Tag className="size-3.5 text-muted-foreground" />
								{agent.tag ? (
									agent.tag.name
								) : (
									<span className="text-muted-foreground">Add tag</span>
								)}
								{canEditAgent && (
									<ChevronDown className="size-3.5 text-muted-foreground" />
								)}
							</button>
						)}
					</div>
				)}
			</div>

			{/* The agent's configuration — everything Edit and Save act on —
			    as one vertical flow: instructions, then what it can use. */}
			<div className="relative mx-auto flex w-full max-w-3xl shrink-0 flex-col gap-10">
				{/* Long instructions push the rest out of view: a table of
				    contents in the left margin, when there is room for one. */}
				<div className="absolute inset-y-0 right-full mr-12 hidden w-32 @6xl:block">
					<AgentSectionNav sections={EDITOR_SECTIONS} scrollRef={scrollRef} />
				</div>
				<main id="instructions" className="flex min-w-0 scroll-mt-6 flex-col gap-2.5">
					<div className="flex min-h-8 items-center justify-between gap-3">
						<h2 className="text-sm font-semibold text-foreground">Instructions</h2>
						{showVersions && (
							<button
								type="button"
								onClick={() => {
									setVersionsOpen(true);
								}}
								className="-mr-2 flex min-h-8 cursor-pointer items-center gap-1.5 rounded-full px-2.5 text-[12.5px] font-semibold text-petrol transition-colors hover:bg-petrol-tint focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-petrol/40 dark:text-panel-terminal dark:hover:bg-white/10"
							>
								<History className="size-3.5" />
								Versions
								{showLangfuseHint && (
									<span
										role="img"
										aria-label="Instructions differ from the Langfuse production version"
										className="size-1.5 rounded-full bg-warning"
									/>
								)}
							</button>
						)}
					</div>
					{readOnly ? (
						form.instructions ? (
							<MessageResponse className="text-[15px] leading-[1.65] text-foreground">
								{form.instructions}
							</MessageResponse>
						) : (
							<p className="text-[13px] text-muted-foreground">No instructions yet.</p>
						)
					) : (
						<textarea
							value={form.instructions}
							onChange={(e) => {
								setField("instructions", e.target.value);
							}}
							aria-label="Instructions"
							placeholder="Enter instructions for your agent…"
							// Grows with the text, so the sections below stay close.
							className="field-sizing-content min-h-[200px] w-full resize-y rounded-3xl bg-card px-5 py-4 text-[15px] leading-[1.65] text-foreground shadow-card outline-none transition-shadow placeholder:text-muted-foreground focus:ring-[3px] focus:ring-ring/25 dark:bg-white/[0.06] [scrollbar-width:thin]"
						/>
					)}
					{showLangfuseHint && (
						<p className="text-[13px] text-muted-foreground">
							These instructions have diverged from the Langfuse production
							version.{" "}
							<button
								type="button"
								onClick={() => {
									setVersionsOpen(true);
								}}
								className="cursor-pointer font-semibold text-petrol hover:underline dark:text-panel-terminal"
							>
								See versions
							</button>
						</p>
					)}
				</main>

				{/* What the agent can use. */}
				<aside
					aria-label="Capabilities"
					className="flex min-w-0 flex-col gap-10"
				>
					<AgentToolList
						agentId={agent?.id}
						readOnly={readOnly}
						canEdit={canEditAgent}
						mcpServers={form.mcpServers}
						sandboxes={form.sandboxes}
						onMcpServersChange={(update) => {
							setForm((prev) => ({
								...prev,
								mcpServers: update(prev.mcpServers),
							}));
						}}
						onSandboxesChange={(sandboxes) => {
							setField("sandboxes", sandboxes);
						}}
						scriptSkillNames={scriptSkillNames}
						addDialogOpen={addToolOpen}
						onAddDialogOpenChange={setAddToolOpen}
						onBindingPersisted={(serverId, tools) => {
							// A read-mode sync wrote the binding server-side;
							// mirror it into the store so the next edit-mode
							// snapshot (and dirty baseline) starts from what is
							// actually saved. Read the store's latest copy, not
							// the `agent` prop: several bindings can self-heal
							// concurrently, and a render-closure snapshot would
							// let the later callback revert a sibling's map.
							if (!agent) return;
							const current =
								useAgentsStore
									.getState()
									.agents.find((a) => a.id === agent.id) ?? agent;
							updateAgent(agent.id, {
								mcpServers: (current.mcpServers ?? []).map((server) =>
									server.mcpServerId === serverId
										? { ...server, tools }
										: server,
								),
							});
						}}
					/>
					<AgentSkillList
						readOnly={readOnly}
						skillIds={form.skillIds}
						fallbackSkills={agent?.skills ?? []}
						runsCode={form.sandboxes.length > 0}
						onChange={(skillIds) => {
							setField("skillIds", skillIds);
						}}
						onEnableCodeExecution={() => {
							setAddToolOpen(true);
						}}
					/>
					<AgentSubagentList
						readOnly={readOnly}
						agentId={agent?.id ?? ""}
						isSubagent={agent?.isSubagent ?? false}
						subagentIds={form.subagentIds}
						fallbackSubagents={agent?.subagents ?? []}
						onChange={(subagentIds) => {
							setField("subagentIds", subagentIds);
						}}
						confirmLeave={() =>
							!isDirtyRef.current || confirm("Discard unsaved changes?")
						}
					/>
				</aside>
			</div>
			{agent && canManageAgent && (
				<Dialog open={shareOpen} onOpenChange={setShareOpen}>
					<DialogContent className="sm:max-w-[560px]">
						<DialogHeader>
							<DialogTitle>Share {agent.name}</DialogTitle>
							<DialogDescription>
								Who can use this agent, and who can change it.
							</DialogDescription>
						</DialogHeader>
						<AgentPermissionsPanel agentId={agent.id} ownerId={agent.ownerId} />
					</DialogContent>
				</Dialog>
			)}
			{agent && (
				<Dialog open={tagOpen} onOpenChange={setTagOpen}>
					<DialogContent>
						<DialogHeader>
							<DialogTitle>Tag</DialogTitle>
						</DialogHeader>
						<AgentTagsPanel agent={agent} canAssign={canEditAgent} />
					</DialogContent>
				</Dialog>
			)}
			{agent && showVersions && (
				<Dialog open={versionsOpen} onOpenChange={setVersionsOpen}>
					<DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-[760px]">
						<DialogHeader>
							<DialogTitle>Instruction versions</DialogTitle>
						</DialogHeader>
						<AgentLangfusePanel
							agentId={agent.id}
							agentName={agent.name}
							readOnly={readOnly}
							isWorkspaceAdmin={isWorkspaceAdmin}
							pickedVersion={langfuseVersion?.version ?? null}
							hasUnsavedEdits={
								form.instructions !==
								(langfuseVersion?.text ?? initialForm.instructions)
							}
							onPick={(version) => {
								setLangfuseVersion(version);
								setField("instructions", version.text);
								setVersionsOpen(false);
							}}
						/>
					</DialogContent>
				</Dialog>
			)}
		</div>
	);
}
