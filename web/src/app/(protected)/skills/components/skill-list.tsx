"use client";

import { useMemo } from "react";
import { useRouter } from "next/navigation";
import { Pencil, PencilLine, Plus, ScrollText, Search, Trash2, Unplug } from "lucide-react";
import { ListEmptyState, ListToolbar } from "@/components/layout/list-toolbar";
import {
	AgentStack,
	ListCell,
	ListHeader,
	ListRow,
	ListRowActions,
	ListRowLead,
	ListRows,
	type ListColumn,
} from "@/components/layout/list-rows";
import { DropdownMenu } from "@/components/ui/dropdown-menu";
import { isDetached, isSourced, repoLabel, shortRevision, type SkillSummary } from "@/types/skills";
import { relativeTime } from "../lib/relative-time";
import { SkillRequirementChip } from "./skill-requirement-chip";
import { SourceHostTile } from "./source-host-tile";

const GRID =
	"grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-6 md:grid-cols-[minmax(0,1fr)_152px_124px_88px_72px_32px]";

const COLUMNS: ListColumn[] = [
	{ label: "Skill" },
	{ label: "Source", wide: true },
	{ label: "Requires", wide: true },
	{ label: "Used by", wide: true },
	{ label: "Updated", wide: true },
	{},
];

/** A skill's figure says where it comes from: its host's mark when pinned to
 * a connected repository, a pencil when written here, a cut plug once its
 * repository is disconnected. */
function SkillFigure({ skill }: { skill: SkillSummary }) {
	if (isSourced(skill) && !isDetached(skill)) {
		return <SourceHostTile url={skill.sourceUrl ?? undefined} kind={skill.sourceKind ?? "github"} size={38} />;
	}
	const Icon = isDetached(skill) ? Unplug : PencilLine;
	return (
		<span className="flex size-[38px] shrink-0 items-center justify-center rounded-[18px] bg-raised text-muted-foreground shadow-[0_2px_6px_rgba(10,25,30,0.14)] dark:bg-white/10">
			<Icon className="size-4" />
		</span>
	);
}

/** Where a skill comes from — and so where it is edited — in words, with
 * the full story (path, pinned commit) on hover. */
function sourceOf(skill: SkillSummary): { label: string; title: string } {
	if (!isSourced(skill)) {
		return { label: "In-app", title: "Written in auxilia — edit it here" };
	}
	const at = `${skill.sourcePath ? ` · ${skill.sourcePath}` : ""}${
		skill.sourceRevision ? ` at ${shortRevision(skill.sourceRevision)}` : ""
	}`;
	if (isDetached(skill)) {
		// The repository is named even though it is gone: `sourceUrl` outlives
		// the link precisely so "connect it again" is an instruction and not a
		// riddle.
		const repo = repoLabel(skill.sourceUrl);
		return {
			label: repo ? `${repo} · disconnected` : "Disconnected",
			title: `From ${skill.sourceUrl ?? "a repository"}, which is no longer connected${at} — connect it again to change this skill`,
		};
	}
	return {
		label: skill.sourceName ?? "Repository",
		title: `Synced from ${skill.sourceName ?? "a repository"}${at} — edited there, not here`,
	};
}

interface SkillListProps {
	skills: SkillSummary[];
	isLoading: boolean;
	search: string;
	onSearchChange: (value: string) => void;
	onClearSearch: () => void;
	/** Omit when the user can't write one. */
	onWrite?: () => void;
	onDelete: (skill: SkillSummary) => void;
}

/** The library, in the workspace lists' language: each skill a hairline row
 * (where it comes from, name, description), what it needs, who uses it, when
 * it last changed, and a row menu. The whole row opens the skill. */
export default function SkillList({
	skills,
	isLoading,
	search,
	onSearchChange,
	onClearSearch,
	onWrite,
	onDelete,
}: SkillListProps) {
	const visible = useMemo(() => {
		const term = search.trim().toLowerCase();
		if (!term) return skills;
		return skills.filter(
			(skill) =>
				skill.name.toLowerCase().includes(term) ||
				skill.description.toLowerCase().includes(term),
		);
	}, [skills, search]);

	if (isLoading) return null;

	const workspaceEmpty = skills.length === 0;

	const body = () => {
		if (workspaceEmpty) {
			return (
				<ListEmptyState
					icon={<ScrollText className="size-[22px] text-[#4CA882]" />}
					title={onWrite ? "Write your first skill" : "Your library is empty"}
					subtitle={
						onWrite
							? "A SKILL.md says when to use it and what to do; any agent can be given it. Skills with scripts come from a connected repository."
							: "An editor can add one. Every skill in the library is yours to use once it is there."
					}
					action={
						onWrite
							? {
									label: "Write a skill",
									icon: <Plus className="size-[15px] text-[#4CA882]" />,
									onClick: onWrite,
								}
							: undefined
					}
				/>
			);
		}

		if (search && visible.length === 0) {
			return (
				<ListEmptyState
					icon={<Search className="size-[22px] text-[#4CA882]" />}
					title="No skills found"
					subtitle="Try adjusting your search to find what you're looking for."
					action={{
						label: "Clear search",
						icon: <Search className="size-[15px] text-[#4CA882]" />,
						onClick: onClearSearch,
					}}
				/>
			);
		}

		return (
			<ListRows>
				{visible.map((skill) => (
					<li key={skill.id}>
						<SkillRow
							skill={skill}
							onDelete={() => {
								onDelete(skill);
							}}
						/>
					</li>
				))}
			</ListRows>
		);
	};

	return (
		<div className="w-full">
			<ListToolbar
				placeholder="Search skills"
				search={search}
				onSearchChange={onSearchChange}
				summary={`${visible.length} of ${skills.length} skills`}
			/>
			{!workspaceEmpty && (
				// Indented past the figure (38) and its gap (14), over the names.
				<ListHeader grid={GRID} columns={COLUMNS} indent={52} />
			)}
			{body()}
		</div>
	);
}

function SkillRow({ skill, onDelete }: { skill: SkillSummary; onDelete: () => void }) {
	const router = useRouter();
	const source = sourceOf(skill);

	return (
		<ListRow grid={GRID} label={skill.name} href={`/skills/${skill.id}`}>
			<ListRowLead
				figure={<SkillFigure skill={skill} />}
				title={skill.name}
				meta={
					skill.missingUpstream ? (
						<span title="The last sync no longer found this skill in its repository. It keeps working as pinned.">
							Gone upstream
						</span>
					) : undefined
				}
				subtitle={skill.description}
			/>

			{/* Where it comes from */}
			<ListCell title={source.title}>{source.label}</ListCell>

			{/* What it needs from its agent: only the exception is marked */}
			<span className="hidden min-w-0 md:flex">
				<SkillRequirementChip scriptCount={skill.scriptCount} />
			</span>

			{/* The agents it is enabled on */}
			<span className="hidden min-w-0 items-center md:flex">
				<AgentStack agents={skill.agents} label="Used by" />
			</span>

			{/* When it last changed */}
			<ListCell className="tabular-nums">{relativeTime(skill.updatedAt)}</ListCell>

			<ListRowActions>
				<DropdownMenu
					items={[
						{
							label: skill.canEdit ? "Edit" : "Open",
							icon: <Pencil />,
							onClick: () => {
								router.push(`/skills/${skill.id}${skill.canEdit ? "?edit=1" : ""}`);
							},
						},
						...(skill.canManage
							? [
									{ separator: true as const },
									{
										label: "Delete skill",
										icon: <Trash2 />,
										destructive: true,
										onClick: onDelete,
									},
								]
							: []),
					]}
				/>
			</ListRowActions>
		</ListRow>
	);
}
