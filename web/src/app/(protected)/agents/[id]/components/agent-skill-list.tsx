"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { FileText, X } from "lucide-react";
import { CAPABILITY_LIST, CapabilityEmpty, CapabilitySection } from "./capability-section";
import { AddDialog, AddDialogRow } from "./add-dialog";
import { SkillRequirementChip } from "@/app/(protected)/skills/components/skill-requirement-chip";
import { useSkillsStore } from "@/stores/skills-store";
import type { AgentSkill } from "@/types/skills";

interface AgentSkillListProps {
	skillIds: string[];
	/** Display info for ids the store may not know yet (from agent.skills). */
	fallbackSkills?: AgentSkill[];
	/** Whether the agent has a sandbox bound — what a skill's scripts need. */
	runsCode: boolean;
	readOnly?: boolean;
	onChange?: (skillIds: string[]) => void;
	/** Edit mode: open the tool picker on its sandbox choice. */
	onEnableCodeExecution?: () => void;
}

/**
 * The skills enabled on an agent — part of the config draft, saved with
 * the rest of the agent. A supervisor and its subagents share one skill set
 * at run time; the server refuses a save that would put two different
 * skills of one name in a graph.
 *
 * Attaching is always allowed (design 23c): a skill with scripts on an
 * agent without code execution stays attached and its instructions still
 * apply — the row says so, and in edit mode offers the fix in place.
 */
export default function AgentSkillList({
	skillIds,
	fallbackSkills = [],
	runsCode,
	readOnly,
	onChange,
	onEnableCodeExecution,
}: AgentSkillListProps) {
	const skills = useSkillsStore((state) => state.skills);
	const fetchSkills = useSkillsStore((state) => state.fetchSkills);
	const [dialogOpen, setDialogOpen] = useState(false);
	const [search, setSearch] = useState("");

	useEffect(() => {
		fetchSkills().catch(() => {});
	}, [fetchSkills]);

	const resolve = (id: string): AgentSkill =>
		skills.find((s) => s.id === id) ??
		fallbackSkills.find((s) => s.id === id) ?? {
			id,
			name: "unknown skill",
			description: "",
			scriptCount: 0,
		};
	const enabled = skillIds.map(resolve);

	const available = useMemo(() => {
		const taken = new Set(skillIds);
		return skills
			.filter((s) => !taken.has(s.id))
			.sort((a, b) => a.name.localeCompare(b.name));
	}, [skills, skillIds]);
	const candidates = useMemo(() => {
		const term = search.trim().toLowerCase();
		if (!term) return available;
		return available.filter(
			(s) =>
				s.name.toLowerCase().includes(term) ||
				s.description.toLowerCase().includes(term),
		);
	}, [available, search]);

	return (
		<CapabilitySection
			id="skills"
			title="Skills"
			action={
				readOnly
					? undefined
					: {
							label: "Add skill",
							onClick: () => {
								setDialogOpen(true);
							},
						}
			}
		>

			{enabled.length > 0 ? (
				<div className={CAPABILITY_LIST}>
					{enabled.map((skill) => {
						const scriptsInactive = skill.scriptCount > 0 && !runsCode;
						return (
							<div
								key={skill.id}
								className="py-3"
							>
								<div className="flex items-center gap-3">
									<SkillMark size="size-[26px]" />
									<div className="min-w-0 flex-1">
										<div className="flex min-w-0 items-center gap-2">
											<Link
												href={`/skills/${skill.id}`}
												className="truncate text-sm font-semibold text-foreground hover:underline"
											>
												{skill.name}
											</Link>
											{skill.scriptCount > 0 && (
												<SkillRequirementChip scriptCount={skill.scriptCount} />
											)}
										</div>
										{skill.description && (
											<p className="mt-0.5 truncate text-xs text-muted-foreground">
												{skill.description}
											</p>
										)}
									</div>
									{!readOnly && (
										<button
											type="button"
											aria-label={`Remove ${skill.name}`}
											className="cursor-pointer rounded p-1 text-meta transition-colors hover:text-destructive dark:text-panel-dim"
											onClick={() => {
												onChange?.(skillIds.filter((id) => id !== skill.id));
											}}
										>
											<X className="size-3.5" />
										</button>
									)}
								</div>
								{scriptsInactive &&
									(readOnly ? (
										<p className="mt-2 pl-[38px] tabular-nums text-xs leading-[1.5] text-meta dark:text-panel-dim">
											scripts inactive — this agent doesn&apos;t run code. Instructions
											still apply.
										</p>
									) : (
										<div className="mt-2.5 ml-[38px] flex items-center gap-2.5 rounded-full border border-[#F0DCC2] bg-[#FDF9F0] px-3 py-2 dark:border-[#7A5C1E]/40 dark:bg-[#7A5C1E]/10">
											<span className="min-w-0 flex-1 text-[11.5px] leading-[1.45] text-[#7A5C1E] dark:text-[#E8C27A]">
												Attached, but its {skill.scriptCount} script
												{skill.scriptCount === 1 ? "" : "s"} won&apos;t run here — this
												agent doesn&apos;t run code. Instructions still apply.
											</span>
											{onEnableCodeExecution && (
												<button
													type="button"
													className="shrink-0 cursor-pointer rounded-[14px] border border-[#E2C89A] bg-card px-2.5 py-[5px] text-[11.5px] font-semibold text-[#7A5C1E] transition-colors hover:bg-[#FBF3E2] dark:border-[#7A5C1E]/50 dark:text-[#E8C27A] dark:hover:bg-[#7A5C1E]/20"
													onClick={onEnableCodeExecution}
												>
													Turn on code execution
												</button>
											)}
										</div>
									))}
							</div>
						);
					})}
				</div>
			) : (
				<CapabilityEmpty>No skills enabled</CapabilityEmpty>
			)}

			{!readOnly && (
				<AddDialog
					open={dialogOpen}
					onOpenChange={setDialogOpen}
					title="Add skill"
					description="Instructions apply to every agent; scripts only run on agents with code execution."
					searchPlaceholder="Search skills"
					search={search}
					onSearchChange={setSearch}
					isEmpty={candidates.length === 0}
					empty={
						skills.length === 0 ? (
							<>
								No skills in the workspace yet.{" "}
								<Link
									href="/skills/new"
									className="font-semibold text-petrol hover:underline dark:text-panel-terminal"
								>
									Write one
								</Link>
							</>
						) : available.length === 0 ? (
							"Every skill is already enabled."
						) : (
							"No skill by that name."
						)
					}
				>
					{candidates.map((candidate) => (
						<AddDialogRow
							key={candidate.id}
							figure={<SkillMark size="size-9" />}
							title={candidate.name}
							meta={<SkillRequirementChip scriptCount={candidate.scriptCount} />}
							subtitle={candidate.description}
							note={
								candidate.scriptCount > 0 && !runsCode
									? "Scripts won't run here: this agent doesn't run code."
									: undefined
							}
							onAdd={() => {
								onChange?.([...skillIds, candidate.id]);
								// Close once the last one is added — counted on the whole
								// set, so a narrow search doesn't close it early.
								if (available.length <= 1) setDialogOpen(false);
							}}
						/>
					))}
				</AddDialog>
			)}
		</CapabilitySection>
	);
}

/** A skill's figure: a page on a petrol disc. */
function SkillMark({ size }: { size: string }) {
	return (
		<span
			aria-hidden="true"
			className={`flex ${size} shrink-0 items-center justify-center rounded-full border border-input bg-petrol-tint text-petrol dark:border-white/10 dark:bg-white/10`}
		>
			<FileText className="size-3.5" />
		</span>
	);
}
