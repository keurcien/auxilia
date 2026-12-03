"use client";

import {
	useState,
	useMemo,
	useRef,
	useEffect,
	useLayoutEffect,
	type KeyboardEvent,
	type RefObject,
	type MouseEvent as ReactMouseEvent,
} from "react";
import Link from "next/link";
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
import { AgentSectionNav, type EditorSection } from "./agent-section-nav";
import { MessageResponse } from "@/components/ai-elements/message";
import { getApiErrorMessage } from "@/lib/api/errors";
import * as langfuseApi from "@/lib/api/resources/langfuse";
import { toast } from "sonner";
import { useAgentsStore } from "@/stores/agents-store";
import { useThreadsStore } from "@/stores/threads-store";
import { useSkillsStore } from "@/stores/skills-store";
import { useUserStore } from "@/stores/user-store";
import {
	Dialog,
	DialogContent,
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
// Header actions are text, not buttons: no fill, no border, an underline on
// hover — the same treatment as the pages' "New …" actions. The primary one
// (Test in chat, Save) is told apart by colour alone.
const HEADER_ACTION =
	"inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-md text-sm underline-offset-[5px] transition-opacity hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-petrol/40 active:opacity-70 disabled:cursor-not-allowed disabled:opacity-40 disabled:no-underline";
const SECONDARY_ACTION = cn(HEADER_ACTION, "font-medium text-foreground");
const PRIMARY_ACTION = cn(
	HEADER_ACTION,
	"font-semibold text-petrol dark:text-panel-terminal",
);

// Edit mode keeps the read view's type and place: the name and description
// stay where they read, tint on hover with a pencil, and take a soft field
// on focus. Negative margins cancel the padding the tint needs, so the text
// itself never moves.
const INLINE_FIELD =
	"group/field relative -mx-4 -my-1 inline-flex max-w-[calc(100%+2rem)] cursor-text items-center self-start rounded-md px-4 py-1 transition-colors hover:bg-foreground/[0.04] focus-within:bg-foreground/[0.04] dark:hover:bg-white/[0.05] dark:focus-within:bg-white/[0.05]";
// Hugs its text so the pencil sits beside the words; full width where the
// browser can't size a field to its content.
const INLINE_INPUT =
	"field-sizing-content min-w-[8ch] max-w-full bg-transparent p-0 outline-none placeholder:text-muted-foreground/70 supports-[not_(field-sizing:content)]:w-full";
// Outside the field, so the tint keeps equal room on both sides of the text.
const INLINE_PENCIL =
	"pointer-events-none absolute left-full top-1/2 ml-2 size-3.5 -translate-y-1/2 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover/field:opacity-100 group-focus-within/field:opacity-0!";

const blurOnEnterOrEscape = (e: KeyboardEvent<HTMLInputElement>) => {
	if (e.key === "Enter" || e.key === "Escape") e.currentTarget.blur();
};

/**
 * Where a click on the rendered instructions lands in the raw markdown, so
 * the textarea opens with the caret under the pointer. Maps the clicked text
 * node back into the source (rendered text mostly appears verbatim there);
 * null when it can't, and the caller falls back to the start.
 */
function caretInSource(x: number, y: number, source: string): number | null {
	let node: Node | null = null;
	let offset = 0;
	if ("caretPositionFromPoint" in document) {
		const pos = document.caretPositionFromPoint(x, y);
		node = pos?.offsetNode ?? null;
		offset = pos?.offset ?? 0;
	} else if ("caretRangeFromPoint" in document) {
		const range = (document as Document).caretRangeFromPoint(x, y);
		node = range?.startContainer ?? null;
		offset = range?.startOffset ?? 0;
	}
	if (node?.nodeType !== Node.TEXT_NODE) return null;
	const text = node.textContent ?? "";
	const at = source.indexOf(text);
	if (at !== -1) return at + offset;
	// The node was reshaped (inline code, escapes): match the words before the caret.
	const before = text.slice(Math.max(0, offset - 40), offset);
	const near = before ? source.indexOf(before) : -1;
	return near === -1 ? null : near + before.length;
}

/**
 * How far a glyph's ink starts to the right of its box, in px. Large type
 * carries a visible side bearing (a 44px "D" starts ~4px in, an 18px "A"
 * ~0px), so a title and the line above it look misaligned at the same x.
 */
function inkInset(char: string, el: HTMLElement): number {
	if (!char) return 0;
	const ctx = document.createElement("canvas").getContext("2d");
	if (!ctx) return 0;
	const cs = getComputedStyle(el);
	ctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
	return -ctx.measureText(char).actualBoundingBoxLeft;
}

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
	// Optical alignment: the title's first letter is pulled left by the
	// difference between its side bearing and the description's, so their
	// ink lines up. Measured per letter (an "A" title needs none).
	// Applied as a translate, not a margin: a margin would take the width
	// from the name field and clip its last letter.
	const titleRef = useRef<HTMLElement | null>(null);
	const descriptionRef = useRef<HTMLElement | null>(null);
	const [titleNudge, setTitleNudge] = useState(0);
	// Edit mode shows the instructions rendered, as in read mode, until they
	// are clicked; the create page starts on the textarea (nothing to read).
	const [editingInstructions, setEditingInstructions] = useState(!agent);
	const instructionsRef = useRef<HTMLTextAreaElement>(null);
	// Caret index for the textarea about to open; null = from the keyboard.
	const pendingCaret = useRef<number | null>(null);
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
	// The action rail docks into a glass pill once the page leaves the top,
	// and takes the agent's name once the title has scrolled under it.
	const railRef = useRef<HTMLDivElement>(null);
	const [railDocked, setRailDocked] = useState(false);
	const [railShowsName, setRailShowsName] = useState(false);
	useEffect(() => {
		const root = scrollRef.current;
		if (!root) return;
		const update = () => {
			setRailDocked(root.scrollTop > 4);
			if (scrollAnchor) scrollAnchor.current = readScrollAnchor(root, sections);
			const title = titleRef.current;
			const rail = railRef.current;
			setRailShowsName(
				Boolean(
					title &&
						rail &&
						// Once the title has all but left the page, not while it still
						// shares the rail's line: the name hands over, never repeats.
						title.getBoundingClientRect().bottom <
							rail.getBoundingClientRect().top,
				),
			);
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

	// Open the textarea where the reader clicked, without scrolling the page:
	// the text under the pointer stays under the pointer.
	useEffect(() => {
		if (!editingInstructions || !agent) return;
		const el = instructionsRef.current;
		if (!el) return;
		const caret = pendingCaret.current;
		pendingCaret.current = null;
		el.focus({ preventScroll: caret !== null });
		const at = caret ?? 0;
		el.setSelectionRange(at, at);
	}, [editingInstructions, agent]);

	const openInstructionsAt = (event: ReactMouseEvent<HTMLDivElement>) => {
		// Links in the instructions stay links.
		if ((event.target as HTMLElement).closest("a")) return;
		pendingCaret.current = caretInSource(
			event.clientX,
			event.clientY,
			form.instructions,
		);
		setEditingInstructions(true);
	};

	const titleChar = form.name.trim().charAt(0);
	const descriptionChar = form.description.trim().charAt(0);
	useEffect(() => {
		let cancelled = false;
		// Measure once the web font is in, or the fallback's metrics leak in.
		void document.fonts.ready.then(() => {
			const title = titleRef.current;
			if (cancelled || !title) return;
			const description = descriptionRef.current;
			const nudge =
				inkInset(titleChar, title) -
				(description ? inkInset(descriptionChar, description) : 0);
			setTitleNudge(Math.max(0, Math.round(nudge * 10) / 10));
		});
		return () => {
			cancelled = true;
		};
	}, [titleChar, descriptionChar, readOnly]);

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

	return (
		<div
			ref={scrollRef}
			className={`@container flex h-full min-w-0 flex-1 flex-col gap-6 overflow-y-auto px-4 pt-5 pb-9 sm:px-7 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${animateIn ? "animate-in fade-in duration-300" : ""}`}>
			{/* Action rail. A zero-height sticky row, so at rest the actions sit
			    on the breadcrumb's line exactly where a header would put them.
			    Once the page scrolls they dock into a glass pill pinned to the
			    panel's top edge; when the title passes beneath, the agent's
			    name slides in ahead of them. */}
			<div className="pointer-events-none sticky top-0 z-20 -mb-6 flex h-0 shrink-0 justify-end">
				<div
					ref={railRef}
					data-docked={railDocked}
					className="pointer-events-auto -mt-2 -mr-6 flex h-[52px] items-center rounded-[20px] border border-transparent px-6 transition-[background,border-color,box-shadow,backdrop-filter] duration-300 ease-out data-[docked=true]:glass-rail"
				>
					<div
						aria-hidden={!railShowsName}
						data-show={railShowsName}
						className="grid grid-cols-[0fr] opacity-0 transition-[grid-template-columns,opacity] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] data-[show=true]:grid-cols-[1fr] data-[show=true]:opacity-100"
					>
						<div className="min-w-0 overflow-hidden">
							<button
								type="button"
								tabIndex={railShowsName ? 0 : -1}
								title="Back to top"
								onClick={() => {
									const reduce = window.matchMedia(
										"(prefers-reduced-motion: reduce)",
									).matches;
									scrollRef.current?.scrollTo({
										top: 0,
										behavior: reduce ? "auto" : "smooth",
									});
								}}
								className="mr-5 flex cursor-pointer items-center gap-2 whitespace-nowrap border-r border-hover pr-5 dark:border-white/10"
							>
								<AgentAvatar color={form.color} emoji={form.emoji} size="2xs" />
								<span className="max-w-[240px] truncate text-sm font-medium text-foreground">
									{form.name}
								</span>
							</button>
						</div>
					</div>
					<div className="flex shrink-0 items-center gap-x-6">
							{/* Reading: archive, history, Edit, Test in chat. Editing: Cancel and Save where
							    Edit was, and nothing else — the rest returns once you finish. */}
							{readOnly && agent && canManageAgent && (
								<>
									<button
										type="button"
										onClick={() => {
											void handleArchive();
										}}
										className={SECONDARY_ACTION}
									>
										<ArchiveIcon className="size-[14px]" />
										Archive
									</button>
									<button
										type="button"
										onClick={() => {
											router.push(`/agents/${agent.id}/threads`);
										}}
										className={SECONDARY_ACTION}
									>
										<History className="size-[14px]" />
										History
									</button>
								</>
							)}
							{readOnly && onEdit && (
								<button type="button" onClick={onEdit} className={SECONDARY_ACTION}>
									<Pencil className="size-[14px]" />
									Edit
								</button>
							)}
							{readOnly && agent && (
								<button
									type="button"
									title="Opens the real chat with the saved configuration"
									onClick={() => {
										router.push(`/agents/${agent.id}/chat`);
									}}
									className={PRIMARY_ACTION}
								>
									<Play className="size-[13px]" fill="currentColor" />
									Test in chat
								</button>
							)}
							{!readOnly && isDirty && agent && (
								<span className="text-[13px] font-medium text-warning">
									Unsaved
								</span>
							)}
							{!readOnly && (
								<button
									type="button"
									disabled={isSaving}
									onClick={handleDiscard}
									className={SECONDARY_ACTION}
								>
									<X className="size-[14px]" />
									Cancel
								</button>
							)}
							{!readOnly && (
								<button
									type="button"
									disabled={isSaving || !canSave || Boolean(agent && !isDirty)}
									onClick={() => {
										void handleSave();
									}}
									className={PRIMARY_ACTION}
								>
									<Check className="size-[14px]" />
									{isSaving ? "Saving…" : agent ? "Save" : "Create agent"}
								</button>
							)}
					</div>
				</div>
			</div>

			{/* Breadcrumb: stays in the page and scrolls away with it. */}
			<header className="flex min-h-9 shrink-0 items-center pl-12 md:pl-0">
				<span className="min-w-0 truncate tabular-nums text-[13px] text-muted-foreground">
					<Link href="/agents" className="transition-colors hover:text-petrol">
						agents
					</Link>{" "}
					/{" "}
					<span className="font-medium text-foreground">
						{slugify(form.name)}
					</span>
				</span>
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
							<p
								ref={(el) => {
									descriptionRef.current = el;
								}}
								className="text-lg leading-6 text-muted-foreground text-pretty"
							>
								{form.description}
							</p>
						)}
						<h1
							ref={(el) => {
								titleRef.current = el;
							}}
							style={{ translate: `${-titleNudge}px 0` }}
							className="font-display text-[44px] font-medium leading-[48px] tracking-[-0.035em] text-foreground text-balance"
						>
							{form.name}
						</h1>
						{/* Read mode: the tag as plain text on its chip; edit mode makes it a picker. */}
						<TagChip
							size="md"
							className={cn("self-start", !agent?.tag && "text-muted-foreground")}
						>
							{agent?.tag?.name ?? "No tag"}
						</TagChip>
					</div>
				) : (
					// Same type, size and place as the read view above.
					<div className="flex min-w-0 flex-[1_1_280px] flex-col gap-2.5">
						<label className={INLINE_FIELD}>
							<input
								type="text"
								maxLength={255}
								value={form.description}
								onChange={(e) => {
									setField("description", e.target.value);
								}}
								onKeyDown={blurOnEnterOrEscape}
								aria-label="Description"
								ref={(el) => {
									descriptionRef.current = el;
								}}
								placeholder="Describe what this agent does"
								className={cn(INLINE_INPUT, "h-6 text-lg leading-6 text-muted-foreground")}
							/>
							<Pencil aria-hidden="true" className={INLINE_PENCIL} />
						</label>
						{/* The title's tint gets room in proportion to its size. */}
						<label className={INLINE_FIELD}>
							<input
								type="text"
								maxLength={255}
								value={form.name}
								onChange={(e) => {
									setField("name", e.target.value);
								}}
								onKeyDown={blurOnEnterOrEscape}
								aria-label="Agent name"
								ref={(el) => {
									titleRef.current = el;
								}}
								style={{ translate: `${-titleNudge}px 0` }}
								placeholder="Agent name"
								className={cn(
									INLINE_INPUT,
									"h-12 font-display text-[44px] font-medium leading-[48px] tracking-[-0.035em] text-foreground",
								)}
							/>
							<Pencil aria-hidden="true" className={cn(INLINE_PENCIL, "size-4")} />
						</label>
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
					</div>
				)}
			</div>

			{/* The agent's configuration — everything Edit and Save act on —
			    as one vertical flow: instructions, then what it can use. */}
			<div className="relative mx-auto flex w-full max-w-3xl shrink-0 flex-col gap-10">
				{/* Long instructions push the rest out of view: a table of
				    contents in the left margin, when there is room for one. */}
				<div className="absolute inset-y-0 right-full mr-12 hidden w-32 @6xl:block">
					<AgentSectionNav sections={sections} scrollRef={scrollRef} />
				</div>
				<main id="instructions" className="flex min-w-0 scroll-mt-20 flex-col gap-2.5">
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
					) : editingInstructions || !form.instructions ? (
						<textarea
							ref={instructionsRef}
							value={form.instructions}
							onChange={(e) => {
								setField("instructions", e.target.value);
							}}
							onBlur={() => {
								if (agent && form.instructions.trim()) {
									setEditingInstructions(false);
								}
							}}
							onKeyDown={(e) => {
								if (e.key === "Escape") e.currentTarget.blur();
							}}
							aria-label="Instructions"
							placeholder="Enter instructions for your agent…"
							// The rendered text's metrics and place: opening it only adds
							// the tint and a caret. Grows with the text (no inner scroll).
							className="-mx-4 -my-3 block field-sizing-content min-h-[200px] w-[calc(100%+2rem)] resize-none rounded-md bg-foreground/[0.035] px-4 py-3 text-[15px] leading-[1.65] text-foreground outline-none placeholder:text-muted-foreground dark:bg-white/[0.04] [scrollbar-width:thin]"
						/>
					) : (
						// Reads exactly like read mode; a hover tint says it's
						// editable, a click opens the textarea with the caret where
						// the pointer was.
						// Keyboard path: Tab to it, Enter opens the textarea.
						<div
							role="button"
							tabIndex={0}
							aria-label="Edit instructions"
							onClick={openInstructionsAt}
							onKeyDown={(e) => {
								if (e.key === "Enter" || e.key === " ") {
									e.preventDefault();
									setEditingInstructions(true);
								}
							}}
							className="-mx-4 -my-3 cursor-text outline-none focus-visible:ring-2 focus-visible:ring-petrol/40 rounded-md px-4 py-3 transition-colors hover:bg-foreground/[0.035] dark:hover:bg-white/[0.04]"
						>
							<MessageResponse className="text-[15px] leading-[1.65] text-foreground">
								{form.instructions}
							</MessageResponse>
						</div>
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
				<Dialog open={tagOpen} onOpenChange={setTagOpen}>
					<DialogContent>
						<DialogHeader>
							<DialogTitle>Tag</DialogTitle>
						</DialogHeader>
						<AgentTagsPanel
							value={draftTag}
							onChange={setDraftTag}
							onPicked={() => {
								setTagOpen(false);
							}}
						/>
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
