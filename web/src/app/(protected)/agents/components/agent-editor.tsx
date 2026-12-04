"use client";

import {
	useState,
	useMemo,
	useRef,
	useEffect,
	useLayoutEffect,
	type RefObject,
} from "react";
import { useRouter } from "next/navigation";
import EmojiPicker, { EmojiClickData, Theme } from "emoji-picker-react";
import {
	ArchiveIcon,
	Check,
	ChevronDown,
	History,
	Pencil,
	Play,
	X,
} from "lucide-react";
import { AGENT_COLORS } from "@/lib/colors";
import { AgentAvatar } from "@/components/ui/agent-avatar";
import { useTheme } from "next-themes";
import type { Agent, AgentTag } from "@/types/agents";
import AgentToolList from "../[id]/components/agent-tool-list";
import AgentSubagentList from "../[id]/components/agent-subagent-list";
import AgentSkillList from "../[id]/components/agent-skill-list";
import AgentTagsPanel from "./agent-tags-panel";
import { TAG_CHIP, TAG_CHIP_SIZE, TagChip } from "./tag-chip";
import AgentSharingSection, {
	type AgentSharingHandle,
} from "./agent-sharing-section";
import AgentLangfusePanel from "./agent-langfuse-panel";
import { SectionNav, type EditorSection } from "@/components/editor/section-nav";
import {
	DOCUMENT_COLUMN,
	DocumentPage,
	RailAction,
	RailUnsaved,
} from "@/components/editor/document-page";
import { DocumentIdentity } from "@/components/editor/document-identity";
import { DocumentSection, SECTION_ACTION } from "@/components/editor/document-section";
import { MarkdownField } from "@/components/editor/markdown-field";
import { getApiErrorMessage } from "@/lib/api/errors";
import * as langfuseApi from "@/lib/api/resources/langfuse";
import { toast } from "sonner";
import { useAgentsStore } from "@/stores/agents-store";
import { useThreadsStore } from "@/stores/threads-store";
import { useSkillsStore } from "@/stores/skills-store";
import { useUserStore } from "@/stores/user-store";
import { Modal } from "@/components/ui/modal";
import { confirmDialog, confirmDiscard } from "@/components/ui/confirm-dialog";
import { cn } from "@/lib/utils";
import {
	AgentFormState,
	defaultAgentForm,
	fromAgent,
	isFormDirty,
	toPayload,
} from "../lib/agent-form";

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
	/** Where the reader is on the page, kept across the read ↔ edit remount
	 * so switching mode leaves them on the same content. */
	scrollAnchor?: RefObject<ScrollAnchor | null>;
	/** Play the page's fade-in. Off when the editor remounts for a mode
	 * switch: the page is already on screen, a fade would read as a reload. */
	animateIn?: boolean;
}

/** The section at the top of the viewport and how far its top sits from the
 * scroll container's top edge (negative once scrolled into it). `id` is null
 * above the first section, where the raw scrollTop is used instead. */
export interface ScrollAnchor {
	id: string | null;
	offset: number;
	scrollTop: number;
	/** The page's height then: the remounted page is shorter until its lists
	 * have loaded, and is padded up to it so the position stays reachable. */
	scrollHeight: number;
}

const EDITOR_SECTIONS: EditorSection[] = [
	{ id: "instructions", label: "Instructions" },
	{ id: "tools", label: "Tools" },
	{ id: "skills", label: "Skills" },
	{ id: "subagents", label: "Subagents" },
];
const SHARING_SECTION: EditorSection = { id: "access", label: "Access" };

/** The last section whose top has reached the container's top edge. */
function readScrollAnchor(
	root: HTMLElement,
	sections: EditorSection[],
): ScrollAnchor {
	const rootTop = root.getBoundingClientRect().top;
	const base = { scrollTop: root.scrollTop, scrollHeight: root.scrollHeight };
	let anchor: ScrollAnchor = { id: null, offset: 0, ...base };
	for (const { id } of sections) {
		const el = document.getElementById(id);
		if (!el) continue;
		const offset = el.getBoundingClientRect().top - rootTop;
		if (offset > 0) break;
		anchor = { id, offset, ...base };
	}
	return anchor;
}

export default function AgentEditor({
	agent,
	readOnly = false,
	onEdit,
	onSaved,
	onCancel,
	scrollAnchor,
	animateIn = true,
}: AgentEditorProps) {
	const router = useRouter();
	const { resolvedTheme } = useTheme();
	const updateAgent = useAgentsStore((state) => state.updateAgent);
	const createAgent = useAgentsStore((state) => state.createAgent);
	const saveAgentConfig = useAgentsStore((state) => state.saveAgentConfig);
	const refreshAgent = useAgentsStore((state) => state.refreshAgent);
	const archiveAgent = useAgentsStore((state) => state.archiveAgent);
	const setAgentTag = useAgentsStore((state) => state.setAgentTag);
	const markAgentArchived = useThreadsStore((state) => state.markAgentArchived);
	const librarySkills = useSkillsStore((state) => state.skills);
	const isWorkspaceAdmin = useUserStore((state) => state.user?.role === "admin");

	const canManageAgent =
		agent?.currentUserPermission === "owner" ||
		agent?.currentUserPermission === "admin";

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
	// subagents — saved together) plus Sharing, which has its own endpoints
	// but is saved by the same Save. What applies instantly and sits outside
	// the draft opens from the page: versions.
	const sharingRef = useRef<AgentSharingHandle>(null);
	const [sharingDirty, setSharingDirty] = useState(false);
	// Sharing reads and writes admin-gated endpoints: owners and admins only.
	const showSharing = Boolean(agent && canManageAgent);
	const sections = useMemo(
		() => (showSharing ? [...EDITOR_SECTIONS, SHARING_SECTION] : EDITOR_SECTIONS),
		[showSharing],
	);
	const [tagOpen, setTagOpen] = useState(false);
	// The gallery tag is part of the draft too: Save writes it, Cancel drops it.
	const [draftTag, setDraftTag] = useState<AgentTag | null>(agent?.tag ?? null);
	const tagDirty = (draftTag?.id ?? null) !== (agent?.tag?.id ?? null);
	const [versionsOpen, setVersionsOpen] = useState(false);
	const [isSaving, setIsSaving] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [showEmojiPicker, setShowEmojiPicker] = useState(false);
	// Watched by the page's rail: it takes the name once the title scrolls away.
	const titleRef = useRef<HTMLElement | null>(null);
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
		!readOnly &&
		(isFormDirty(form, initialForm) || langfuseVersion !== null || sharingDirty || tagDirty);
	// Read by callbacks that fire after an await (the subagent gate waits for
	// the agents store), so they see the draft as it is then, not at click.
	const isDirtyRef = useRef(isDirty);
	const scrollRef = useRef<HTMLDivElement>(null);
	isDirtyRef.current = isDirty;
	// Where the reader is, kept for the next mode switch.
	useEffect(() => {
		const root = scrollRef.current;
		if (!root || !scrollAnchor) return;
		const update = () => {
			scrollAnchor.current = readScrollAnchor(root, sections);
		};
		update();
		root.addEventListener("scroll", update, { passive: true });
		return () => {
			root.removeEventListener("scroll", update);
		};
	}, [scrollAnchor, sections]);

	// Back where the reader was before the mode switch, before first paint.
	// Runs ahead of the scroll effect above (layout effects precede passive
	// ones), so it reads the anchor the previous mode left.
	// The tool, skill and subagent lists refetch on mount and start empty, so
	// the page is briefly shorter than the one it replaces: pad its bottom by
	// the difference (below the fold, nothing visible moves) and shrink the
	// pad as the lists fill in.
	useLayoutEffect(() => {
		const root = scrollRef.current;
		const anchor = scrollAnchor?.current;
		if (!root || !anchor) return;
		const basePadding = getComputedStyle(root).paddingBottom;
		const fitPad = () => {
			const top = root.scrollTop;
			root.style.paddingBottom = "";
			const deficit = anchor.scrollHeight - root.scrollHeight;
			if (deficit > 0) {
				root.style.paddingBottom = `calc(${basePadding} + ${deficit}px)`;
			}
			root.scrollTop = top;
			return deficit > 0;
		};
		fitPad();
		root.scrollTop = anchor.scrollTop;
		const el = anchor.id ? document.getElementById(anchor.id) : null;
		if (el) {
			const offset =
				el.getBoundingClientRect().top - root.getBoundingClientRect().top;
			root.scrollTop += offset - anchor.offset;
		}
		const observer = new ResizeObserver(() => {
			if (!fitPad()) observer.disconnect();
		});
		for (const child of root.children) observer.observe(child);
		// Lists that never grow back (an item removed elsewhere) don't leave
		// the pad behind for good.
		const timeout = window.setTimeout(() => {
			observer.disconnect();
			root.style.paddingBottom = "";
		}, 3000);
		return () => {
			observer.disconnect();
			window.clearTimeout(timeout);
			root.style.paddingBottom = "";
		};
		// Mount only: later scrolls are the reader's own.
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, []);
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
			let saved: Agent = agent
				? await saveAgentConfig(agent.id, toPayload(form))
				: await createAgent(toPayload(form));
			// The tag has its own endpoint; it returns the agent with the tag on.
			if (tagDirty) saved = await setAgentTag(saved.id, draftTag?.id ?? null);
			// Grants go through their own endpoints; a no-op when unchanged.
			await sharingRef.current?.save();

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

	const handleDiscard = async () => {
		if (isDirty && !(await confirmDiscard())) return;
		onCancel();
	};

	const handleArchive = async () => {
		if (!agent) return;
		const archived = await confirmDialog({
			title: `Archive ${agent.name}?`,
			description:
				"It disappears from the agents list and can't be chatted with. You can restore it from the archived agents.",
			confirmLabel: "Archive",
			destructive: true,
			errorMessage: "Failed to archive the agent.",
			onConfirm: async () => {
				await archiveAgent(agent.id);
				markAgentArchived(agent.id);
			},
		});
		if (archived) router.push("/agents");
	};

	const figure = (
		<>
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
				<AgentAvatar color={form.color} emoji={form.emoji} size="hero" motion />
			</button>
			{!readOnly && (
				<span className="pointer-events-none absolute bottom-0 right-1 flex size-8 items-center justify-center rounded-full bg-raised shadow-pill">
					<Pencil className="size-3.5 text-foreground" />
				</span>
			)}
			{showEmojiPicker && (
				<div ref={emojiPickerRef} className="absolute left-0 top-full z-50 mt-2">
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
		</>
	);

	return (
		<DocumentPage
			scrollRef={scrollRef}
			titleRef={titleRef}
			animateIn={animateIn}
			parent={{ label: "agents", href: "/agents" }}
			identity={
				<>
					<AgentAvatar color={form.color} emoji={form.emoji} size="2xs" />
					<span>{form.name}</span>
				</>
			}
			actions={
				<>
					{/* Reading: archive, history, Edit, Test in chat. Editing: Cancel and Save where
					    Edit was, and nothing else — the rest returns once you finish. */}
					{readOnly && agent && canManageAgent && (
						<>
							<RailAction
								onClick={() => {
									void handleArchive();
								}}
							>
								<ArchiveIcon className="size-[14px]" />
								Archive
							</RailAction>
							<RailAction
								onClick={() => {
									router.push(`/agents/${agent.id}/threads`);
								}}
							>
								<History className="size-[14px]" />
								History
							</RailAction>
						</>
					)}
					{readOnly && onEdit && (
						<RailAction onClick={onEdit}>
							<Pencil className="size-[14px]" />
							Edit
						</RailAction>
					)}
					{readOnly && agent && (
						<RailAction
							primary
							title="Opens the real chat with the saved configuration"
							onClick={() => {
								router.push(`/agents/${agent.id}/chat`);
							}}
						>
							<Play className="size-[13px]" fill="currentColor" />
							Test in chat
						</RailAction>
					)}
					{!readOnly && isDirty && agent && <RailUnsaved />}
					{!readOnly && (
						<RailAction
							disabled={isSaving}
							onClick={() => {
								void handleDiscard();
							}}
						>
							<X className="size-[14px]" />
							Cancel
						</RailAction>
					)}
					{!readOnly && (
						<RailAction
							primary
							disabled={isSaving || !canSave || Boolean(agent && !isDirty)}
							onClick={() => {
								void handleSave();
							}}
						>
							<Check className="size-[14px]" />
							{isSaving ? "Saving…" : agent ? "Save" : "Create agent"}
						</RailAction>
					)}
				</>
			}
		>
			{error && (
				<div className={cn(DOCUMENT_COLUMN, "shrink-0 rounded-[18px] bg-destructive/10 px-4 py-3 text-[13.5px] text-destructive")}>
					{error}
				</div>
			)}

			{/* Identity and configuration share one centred column, a page you
			    read top to bottom; the action rail above stays full width. */}
			<div className={DOCUMENT_COLUMN}>
				<DocumentIdentity
					figure={figure}
					name={form.name}
					description={form.description}
					titleRef={titleRef}
					onNameChange={
						readOnly
							? undefined
							: (name) => {
									setField("name", name);
								}
					}
					onDescriptionChange={
						readOnly
							? undefined
							: (description) => {
									setField("description", description);
								}
					}
					nameLabel="Agent name"
					namePlaceholder="Agent name"
					descriptionPlaceholder="Describe what this agent does"
					nameInputProps={{ maxLength: 255 }}
					descriptionInputProps={{ maxLength: 255 }}
				>
					{readOnly ? (
						// Read mode: the tag as plain text on its chip; edit mode makes it a picker.
						<TagChip
							size="md"
							className={cn("self-start", !agent?.tag && "text-muted-foreground")}
						>
							{agent?.tag?.name ?? "No tag"}
						</TagChip>
					) : (
						<button
							type="button"
							onClick={() => {
								setTagOpen(true);
							}}
							title="The gallery section this agent appears under"
							className={cn(
								TAG_CHIP,
								TAG_CHIP_SIZE.md,
								"self-start cursor-pointer transition-colors hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-petrol/40",
								!draftTag && "text-muted-foreground",
							)}
						>
							{draftTag?.name ?? "No tag"}
							<ChevronDown className="size-3.5 text-muted-foreground" />
						</button>
					)}
				</DocumentIdentity>
			</div>

			{/* The agent's configuration — everything Edit and Save act on —
			    as one vertical flow: instructions, then what it can use. */}
			<div className={cn(DOCUMENT_COLUMN, "relative flex shrink-0 flex-col gap-10")}>
				{/* Long instructions push the rest out of view: a table of
				    contents in the left margin, when there is room for one. */}
				<div className="absolute inset-y-0 right-full mr-12 hidden w-32 @6xl:block">
					<SectionNav sections={sections} scrollRef={scrollRef} />
				</div>
				<DocumentSection
					as="main"
					id="instructions"
					title="Instructions"
					aside={
						showVersions && (
							<button
								type="button"
								onClick={() => {
									setVersionsOpen(true);
								}}
								className={cn(SECTION_ACTION, "gap-1.5")}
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
						)
					}
				>
					<MarkdownField
						value={form.instructions}
						onChange={
							readOnly
								? undefined
								: (instructions) => {
										setField("instructions", instructions);
									}
						}
						startOpen={!agent}
						ariaLabel="Instructions"
						placeholder="Enter instructions for your agent…"
						emptyText="No instructions yet."
					/>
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
				</DocumentSection>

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
						confirmLeave={async () => !isDirtyRef.current || (await confirmDiscard())}
					/>
					{agent && showSharing && (
						<AgentSharingSection
							ref={sharingRef}
							agentId={agent.id}
							ownerId={agent.ownerId}
							readOnly={readOnly}
							onDirtyChange={setSharingDirty}
						/>
					)}
				</aside>
			</div>
			{!readOnly && (
				<Modal
					open={tagOpen}
					onOpenChange={setTagOpen}
					title="Tag"
					description="The section this agent appears under in the gallery. Pick the selected tag again to clear it."
				>
					<AgentTagsPanel
						value={draftTag}
						onChange={setDraftTag}
						onPicked={() => {
							setTagOpen(false);
						}}
					/>
				</Modal>
			)}
			{agent && showVersions && (
				<Modal
					open={versionsOpen}
					onOpenChange={setVersionsOpen}
					size="lg"
					title="Instruction versions"
					description="Versions of these instructions published to Langfuse."
				>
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
				</Modal>
			)}
		</DocumentPage>
	);
}
