"use client";

import { useState } from "react";
import Link from "next/link";
import { DocumentSection, SectionEmpty } from "@/components/editor/document-section";
import {
	isDetached,
	isScriptPath,
	shortRevision,
	type Skill,
	type SkillFile,
} from "@/types/skills";
import { CodeBlock } from "@/components/ai-elements/code-block";
import { PETROL_MONO_THEME } from "@/lib/shiki-petrol-mono";
import { cn } from "@/lib/utils";
import { formatBytes, skillFileSize } from "../lib/skill-form";
import { FileTypeIcon, skillFileLanguage } from "./file-type-icon";

interface SkillFilesPanelProps {
	/** Anchor for the page's section nav. */
	id?: string;
	files: SkillFile[];
	/** A sourced skill: files reach the library only through a repository. */
	skill: Skill;
}

/**
 * The supporting files of a skill, as a section of the skill page: one tab
 * per file, the selected one shown with syntax highlighting for its
 * extension.
 *
 * Read-only, always. Files reach the library only through a repository, so
 * this section, shown only for a sourced skill, renders its pinned content and nothing here can
 * change it — the repository is the editor, a detached skill included: its
 * files are still in the row, and still run. Anything under `scripts/` is
 * what makes a skill need an agent with code execution.
 */
export default function SkillFilesPanel({ id, files, skill }: SkillFilesPanelProps) {
	const [selected, setSelected] = useState(0);
	const current = files[Math.min(selected, files.length - 1)];

	return (
		<DocumentSection
			id={id}
			title="Files"
			count={files.length}
			aside={<Provenance skill={skill} />}
		>
			{files.length === 0 ? (
				<SectionEmpty>No supporting files — this skill runs on any agent.</SectionEmpty>
			) : (
				<div className="flex flex-col overflow-hidden rounded-[18px] bg-card shadow-card">
					<div className="flex shrink-0 overflow-x-auto border-b border-border [scrollbar-width:thin]">
						{files.map((file, index) => (
							<button
								key={`${index}-${file.path}`}
								type="button"
								onClick={() => {
									setSelected(index);
								}}
								className={cn(
									"flex shrink-0 cursor-pointer items-center gap-1.5 border-r border-border px-3 py-2 font-mono text-[11.5px] transition-colors",
									file === current
										? "bg-sidebar text-foreground dark:bg-white/5"
										: "text-meta hover:text-foreground dark:text-panel-dim",
								)}
							>
								<FileTypeIcon path={file.path} className="size-3.5" />
								{file.path.split("/").pop() || "…"}
							</button>
						))}
					</div>
					{current && (
						<div className="flex flex-col">
							<div className="flex shrink-0 items-center gap-2 border-b border-border px-3 py-2">
								<span className="min-w-0 flex-1 truncate font-mono text-[12px] text-foreground">
									{current.path}
								</span>
								{isScriptPath(current.path) && (
									<span className="shrink-0 rounded-full bg-petrol-tint px-1.5 py-px text-xs font-medium text-petrol dark:bg-white/10">
										Script
									</span>
								)}
								<span className="shrink-0 tabular-nums text-[11.5px] text-meta dark:text-panel-dim">
									{formatBytes(skillFileSize(current))}
								</span>
							</div>
							{current.encoding === "base64" ? (
								<div className="flex items-center justify-center bg-panel p-8 text-center text-[13px] text-panel-dim">
									Binary file — {formatBytes(skillFileSize(current))}.
								</div>
							) : (
								// The dark panel the login showcase and the landing terminal
								// use: code here is read, not edited, and it reads as the
								// same surface in either app theme. Bounded, so a long file
								// scrolls in place rather than pushing the page.
								<div className="max-h-[480px] min-h-[160px] overflow-auto bg-panel [scrollbar-width:thin]">
									<CodeBlock
										code={current.content}
										language={skillFileLanguage(current.path)}
										theme={PETROL_MONO_THEME}
										className="rounded-none"
									/>
								</div>
							)}
						</div>
					)}
				</div>
			)}
		</DocumentSection>
	);
}

/** Where the files come from: the repository and the pinned revision. */
function Provenance({ skill }: { skill: Skill }) {
	return (
		<span className="truncate tabular-nums text-[12px] text-muted-foreground">
			<Link
				href="/skills?view=sources"
				className="font-semibold text-petrol hover:underline dark:text-panel-terminal"
			>
				{skill.sourceName ?? (isDetached(skill) ? "disconnected" : "repository")}
			</Link>
			{skill.sourceRevision ? ` · ${shortRevision(skill.sourceRevision)}` : ""}
		</span>
	);
}
