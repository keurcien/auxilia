"use client";

import { cloneElement, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
	Check,
	CircleAlert,
	Lock,
	Pencil,
	TerminalSquare,
	Trash2,
	TriangleAlert,
	Unplug,
	X,
} from "lucide-react";
import ConfirmDialog, { confirmDiscard } from "@/components/ui/confirm-dialog";
import {
	DOCUMENT_COLUMN,
	DocumentPage,
	RailAction,
	RailNote,
	RailUnsaved,
} from "@/components/editor/document-page";
import { DocumentIdentity } from "@/components/editor/document-identity";
import { DocumentSection } from "@/components/editor/document-section";
import { MarkdownField } from "@/components/editor/markdown-field";
import { SectionNav, type EditorSection } from "@/components/editor/section-nav";
import { getApiErrorMessage } from "@/lib/api/errors";
import { SkillDeleteDescription } from "./skill-delete-description";
import { cn } from "@/lib/utils";
import { useSkillsStore } from "@/stores/skills-store";
import {
	countScripts,
	isDetached,
	isSourced,
	repoLabel,
	shortRevision,
	type Skill,
	type SkillFile,
} from "@/types/skills";
import {
	composeSkillMarkdown,
	skillBody,
	skillDescriptionError,
	skillNameError,
	splitSkillMarkdown,
} from "../lib/skill-form";
import { useDeleteSkill } from "../lib/use-delete-skill";
import SkillFilesPanel from "./skill-files-panel";
import SkillInUseDialog from "./skill-in-use-dialog";
import SkillUsedBy from "./skill-used-by";

type NoticeTone = "plain" | "warning" | "alert";

// A switch, not a keyed object: the
// compiler checks every tone is covered so there is no missing-key case to
// fall back from, and a bracket lookup — even on a typed union — reads to
// static analysis as an object injection sink.
function noticeTone(tone: NoticeTone): { box: string; icon: string } {
	switch (tone) {
		case "warning":
			return {
				box: "border-[#F0DCC2] bg-[#FDF9F0] text-[#7A5C1E] dark:border-[#7A5C1E]/40 dark:bg-[#7A5C1E]/10 dark:text-[#E8C27A]",
				icon: "text-[#B98B2E] dark:text-[#E8C27A]",
			};
		case "alert":
			return {
				box: "border-destructive/20 bg-destructive/10 text-destructive",
				icon: "text-destructive",
			};
		case "plain":
			return {
				box: "border-input bg-petrol-tint text-body dark:border-white/10 dark:bg-white/[0.04] dark:text-panel-body",
				icon: "text-petrol",
			};
	}
}

/**
 * Everything the editor has to say about the skill it is showing, in one
 * shape: an icon and a line, in the column between the identity and the
 * instructions — notes about the definition, which is what they are.
 */
function EditorNotice({
	icon,
	tone = "plain",
	children,
}: {
	icon: React.ReactElement<{ className?: string }>;
	tone?: NoticeTone;
	children: React.ReactNode;
}) {
	const style = noticeTone(tone);
	return (
		<div
			className={cn(
				"flex shrink-0 items-start gap-2.5 rounded-[14px] border px-3.5 py-2.5",
				style.box,
			)}
		>
			{cloneElement(icon, { className: cn("mt-px size-3.5 shrink-0", style.icon) })}
			<span className="min-w-0 text-[12.5px] leading-[1.5]">{children}</span>
		</div>
	);
}

const NEW_SKILL = composeSkillMarkdown({
	name: "",
	description: "",
	extra: [],
	body: "# When to use\n\n# Steps\n\n1. \n",
});

interface SkillEditorProps {
	/** Undefined = create mode (`/skills/new`). */
	skill?: Skill;
	/** Read mode — the document renders as markdown, nothing is editable. */
	readOnly?: boolean;
	/** Provided in read mode when the viewer may edit — shows the Edit button. */
	onEdit?: () => void;
	onSaved: (skill: Skill) => void;
	/** Discard/Cancel: back to read mode (detail) or leave the page (create). */
	onCancel: () => void;
	onDeleted?: () => void;
	/** Play the page's fade-in. Off when the editor remounts for a mode
	 * switch: the page is already on screen. */
	animateIn?: boolean;
}

interface Draft {
	content: string;
	files: SkillFile[];
}

/**
 * The skill editor. The draft *is* the SKILL.md document plus its files —
 * exactly what the API stores — and the name / description / body inputs
 * are a view over that document (`splitSkillMarkdown`). A document whose
 * frontmatter cannot be round-tripped through those inputs is edited raw.
 *
 * Laid out like the agent page: one centred column read top to bottom —
 * the skill's name and description, its instructions, its files, and the
 * agents using it — under the same docking action rail. The script notice
 * follows the draft, so adding a first script shows it before the save does.
 */
export default function SkillEditor({
	skill,
	readOnly = false,
	onEdit,
	onSaved,
	onCancel,
	onDeleted,
	animateIn = true,
}: SkillEditorProps) {
	const createSkill = useSkillsStore((state) => state.createSkill);
	const updateSkill = useSkillsStore((state) => state.updateSkill);
	// The repository's, whether or not it is still connected: the files and
	// scripts are in the row either way, so they are shown either way.
	const sourced = skill ? isSourced(skill) : false;
	const detached = skill ? isDetached(skill) : false;

	const initial = useMemo<Draft>(
		() =>
			skill
				? { content: skill.content, files: skill.files }
				: { content: NEW_SKILL, files: [] },
		[skill],
	);
	const [draft, setDraft] = useState<Draft>(initial);
	const fields = useMemo(() => splitSkillMarkdown(draft.content), [draft.content]);
	// The form edits only a flat frontmatter; reading needs just the body.
	const body = useMemo(() => fields?.body ?? skillBody(draft.content), [fields, draft.content]);
	// A document whose frontmatter the form cannot round-trip (a folded
	// scalar, a flow collection) is shown, not edited: export it, edit the
	// file, import it again.
	const locked = fields === null;
	const [isSaving, setIsSaving] = useState(false);
	const [error, setError] = useState<string | null>(null);

	const isDirty = !readOnly && JSON.stringify(draft) !== JSON.stringify(initial);
	const name = fields?.name ?? skill?.name ?? "";
	const description = fields?.description ?? skill?.description ?? "";
	const agents = skill?.agents ?? [];
	const scriptCount = countScripts(draft.files);

	const setFields = (patch: Partial<NonNullable<typeof fields>>) => {
		if (!fields) return;
		setDraft((prev) => ({
			...prev,
			content: composeSkillMarkdown({ ...fields, ...patch }),
		}));
	};

	const nameError = fields ? skillNameError(fields.name) : null;
	const descriptionError = fields ? skillDescriptionError(fields.description) : null;
	const bodyError = fields && !fields.body.trim() ? "Instructions are required" : null;
	const canSave =
		!locked &&
		draft.content.trim().length > 0 &&
		!nameError &&
		!descriptionError &&
		!bodyError;

	useEffect(() => {
		if (!isDirty) return;
		const warn = (event: BeforeUnloadEvent) => {
			event.preventDefault();
		};
		window.addEventListener("beforeunload", warn);
		return () => {
			window.removeEventListener("beforeunload", warn);
		};
	}, [isDirty]);

	const handleSave = async () => {
		if (!canSave) return;
		setIsSaving(true);
		setError(null);
		try {
			const saved = skill
				? await updateSkill(skill.id, { ...draft, revision: skill.revision })
				: await createSkill(draft);
			onSaved(saved);
		} catch (err) {
			setError(getApiErrorMessage(err, "Failed to save the skill."));
		} finally {
			setIsSaving(false);
		}
	};

	const handleCancel = async () => {
		if (isDirty && !(await confirmDiscard())) return;
		onCancel();
	};

	const remove = useDeleteSkill({
		onDeleted: () => {
			onDeleted?.();
		},
		onError: (err) => {
			setError(getApiErrorMessage(err, "Failed to delete the skill."));
		},
	});

	const scrollRef = useRef<HTMLDivElement>(null);
	// Watched by the page's rail: it takes the name once the title scrolls away.
	const titleRef = useRef<HTMLElement | null>(null);
	const editable = !readOnly && !locked;
	const sections = useMemo<EditorSection[]>(
		() => [
			{ id: "instructions", label: "Instructions" },
			// Files come only from a repository: a skill written here has none.
			...(sourced ? [{ id: "files", label: "Files" }] : []),
			...(skill ? [{ id: "used-by", label: "Used by" }] : []),
		],
		[skill, sourced],
	);

	return (
		<DocumentPage
			scrollRef={scrollRef}
			titleRef={titleRef}
			animateIn={animateIn}
			parent={{ label: "skills", href: "/skills" }}
			identity={<span>{name || "untitled"}</span>}
			actions={
				<>
					{/* Reading: Delete, Edit. Editing: Cancel and Save where Edit was,
					    and nothing else — the rest returns once you finish. */}
					{readOnly && skill?.canManage && (
						<RailAction
							onClick={() => {
								setError(null);
								remove.requestDelete(skill);
							}}
						>
							<Trash2 className="size-[14px]" />
							Delete
						</RailAction>
					)}
					{readOnly && skill && sourced && (
						<RailNote
							title={
								detached
									? `From a repository that is no longer connected${
											skill.sourcePath ? ` · ${skill.sourcePath}` : ""
										} — connect it again to change this skill`
									: `Synced from ${skill.sourceName ?? "a repository"}${
											skill.sourcePath ? ` · ${skill.sourcePath}` : ""
										} — edited in the repository, not here`
							}
						>
							<Lock className="size-[14px]" />
							Read-only
						</RailNote>
					)}
					{readOnly && onEdit && !sourced && (
						<RailAction primary onClick={onEdit}>
							<Pencil className="size-[14px]" />
							Edit
						</RailAction>
					)}
					{!readOnly && isDirty && skill && <RailUnsaved />}
					{!readOnly && (
						<RailAction
							disabled={isSaving}
							onClick={() => {
								void handleCancel();
							}}
						>
							<X className="size-[14px]" />
							Cancel
						</RailAction>
					)}
					{!readOnly && (
						<RailAction
							primary
							disabled={isSaving || !canSave || Boolean(skill && !isDirty)}
							onClick={() => {
								void handleSave();
							}}
						>
							<Check className="size-[14px]" />
							{isSaving ? "Saving…" : skill ? "Save" : "Create skill"}
						</RailAction>
					)}
				</>
			}
		>
			{skill && (
				<>
					<SkillInUseDialog
						open={remove.guard !== null}
						onOpenChange={(open) => {
							if (!open) remove.clearGuard();
						}}
						skillName={remove.guard?.skill.name ?? null}
						agents={remove.guard?.agents ?? []}
					/>
					<ConfirmDialog
						open={remove.pending !== null}
						onOpenChange={(open) => {
							if (!open) remove.clearPending();
						}}
						title="Delete this skill?"
						description={<SkillDeleteDescription skill={skill} />}
						confirmLabel="Delete skill"
						destructive
						onConfirm={remove.confirmDelete}
						errorMessage="Could not delete the skill. Please try again."
					/>
				</>
			)}

			<div className={DOCUMENT_COLUMN}>
				<DocumentIdentity
					name={name}
					description={description}
					titleRef={titleRef}
					fallbackName="untitled"
					onNameChange={
						editable
							? (next) => {
									setFields({ name: next.trim().toLowerCase() });
								}
							: undefined
					}
					onDescriptionChange={
						editable
							? (next) => {
									setFields({ description: next });
								}
							: undefined
					}
					nameLabel="Skill name"
					namePlaceholder="skill-name"
					descriptionPlaceholder="What it does and when to use it — agents pick skills by this"
					nameInputProps={{ maxLength: 64, spellCheck: false }}
					descriptionInputProps={{ maxLength: 1024 }}
				>
					{/* Rule violations only — an empty required field is what the
					    disabled Create button says, not a red line on a blank form. */}
					{fields && editable &&
						((nameError && fields.name) || (descriptionError && fields.description)) ? (
						<p className="text-[13px] text-destructive">
							{(fields.name && nameError) || descriptionError}
						</p>
					) : null}
				</DocumentIdentity>
			</div>

			{/* The skill as one vertical flow: notes about it, its instructions,
			    its files, then the agents using it. */}
			<div className={cn(DOCUMENT_COLUMN, "relative flex shrink-0 flex-col gap-10")}>
				<div className="absolute inset-y-0 right-full mr-12 hidden w-32 @6xl:block">
					<SectionNav sections={sections} scrollRef={scrollRef} />
				</div>

				{(error ||
					(locked && !readOnly) ||
					(skill && detached) ||
					(skill && sourced && skill.missingUpstream) ||
					scriptCount > 0) && (
					<div className="flex flex-col gap-2.5">
						{error && (
							<EditorNotice tone="alert" icon={<CircleAlert />}>
								{error}
							</EditorNotice>
						)}

						{locked && !readOnly && (
							<EditorNotice tone="warning" icon={<TriangleAlert />}>
								This SKILL.md uses YAML the editor cannot rewrite safely (a folded or
								multi-line value). Export it, and keep it in a connected repository.
							</EditorNotice>
						)}

						{skill && detached && (
							<EditorNotice icon={<Unplug />}>
								{/* The URL, not the word "repository": reconnecting is matched on
								    it, so the one action this suggests needs it spelled out. */}
								<Link href="/skills?view=sources" className="font-semibold text-petrol hover:underline">
									{repoLabel(skill.sourceUrl) || "Its repository"}
								</Link>{" "}
								is no longer connected. The skill keeps running, pinned to{" "}
								<span className="font-mono text-[11.5px]">{shortRevision(skill.sourceRevision)}</span> — connect{" "}
								<span className="tabular-nums text-[12.5px]">{skill.sourceUrl ?? "the repository"}</span> again to
								change it, and this skill is re-pinned rather than imported a second time. Deleting it from the
								library still works.
							</EditorNotice>
						)}

						{skill && sourced && skill.missingUpstream && (
							<EditorNotice tone="warning" icon={<TriangleAlert />}>
								No longer in{" "}
								<Link href="/skills?view=sources" className="font-semibold underline">
									{skill.sourceName ?? "its repository"}
								</Link>{" "}
								as of the last sync — it keeps working, pinned to{" "}
								<span className="font-mono text-[11.5px]">{shortRevision(skill.sourceRevision)}</span>.
							</EditorNotice>
						)}

						{scriptCount > 0 && (
							<EditorNotice icon={<TerminalSquare />}>
								This skill requires an agent with code execution. Its {scriptCount}{" "}
								script{scriptCount === 1 ? "" : "s"} only run there — the instructions
								apply on any agent.
							</EditorNotice>
						)}
					</div>
				)}

				<DocumentSection
					as="main"
					id="instructions"
					title="Instructions"
				>
					<MarkdownField
						value={editable ? (fields?.body ?? "") : (body?.trim() ?? "")}
						onChange={
							editable
								? (next) => {
										setFields({ body: next });
									}
								: undefined
						}
						startOpen={!skill}
						ariaLabel="Instructions"
						placeholder="The procedure the agent follows once it picks this skill…"
						emptyText="No instructions yet."
					/>
				</DocumentSection>

				{skill && sourced && <SkillFilesPanel id="files" files={draft.files} skill={skill} />}

				{skill && <SkillUsedBy id="used-by" agents={agents} />}
			</div>
		</DocumentPage>
	);
}
