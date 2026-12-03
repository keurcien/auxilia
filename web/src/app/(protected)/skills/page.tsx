"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import ConfirmDialog from "@/components/ui/confirm-dialog";
import { UnderlineTabs } from "@/components/ui/underline-tabs";
import { WorkspacePage, WorkspaceTopBarButton } from "@/components/layout/workspace-page";
import { useQueryParamState } from "@/hooks/use-query-param-state";
import { getApiErrorMessage } from "@/lib/api/errors";
import { useSkillsStore } from "@/stores/skills-store";
import { useUserStore } from "@/stores/user-store";
import { SkillDeleteDescription } from "./components/skill-delete-description";
import SkillInUseDialog from "./components/skill-in-use-dialog";
import SkillList from "./components/skill-list";
import SkillSourceList from "./components/skill-source-list";
import { useDeleteSkill } from "./lib/use-delete-skill";

type View = "library" | "sources";

export default function SkillsPage() {
	const router = useRouter();
	const user = useUserStore((state) => state.user);
	const isAdmin = user?.role === "admin";
	// Editors curate the library; admins cover editors. Reading and using a
	// skill stays open to everyone, so only the *write* affordances check this.
	const isEditor = isAdmin || user?.role === "editor";
	const skills = useSkillsStore((state) => state.skills);
	const isInitialized = useSkillsStore((state) => state.isInitialized);
	const fetchSkills = useSkillsStore((state) => state.fetchSkills);
	const sources = useSkillsStore((state) => state.sources);
	const sourcesInitialized = useSkillsStore((state) => state.sourcesInitialized);
	const fetchSources = useSkillsStore((state) => state.fetchSources);
	const [search, setSearch] = useQueryParamState("q");
	const [viewParam, setViewParam] = useQueryParamState("view", "library");
	const view: View = viewParam === "sources" ? "sources" : "library";
	const [error, setError] = useState<string | null>(null);

	useEffect(() => {
		fetchSkills().catch((err: unknown) => {
			setError(getApiErrorMessage(err, "Failed to load the skills."));
		});
		fetchSources().catch((err: unknown) => {
			setError(getApiErrorMessage(err, "Failed to load the skill sources."));
		});
	}, [fetchSkills, fetchSources]);

	const handleWrite = () => {
		router.push("/skills/new");
	};

	const handleConnect = () => {
		router.push("/skills/sources/new");
	};

	const remove = useDeleteSkill({
		onError: (err) => {
			setError(getApiErrorMessage(err, "Failed to delete the skill."));
		},
	});

	return (
		<WorkspacePage
			slug="skills"
			title="Skills"
			column
			headerRight={
				<UnderlineTabs<View>
					tabs={[
						{ key: "library", label: "Library", count: isInitialized ? skills.length : undefined },
						{ key: "sources", label: "Sources", count: sourcesInitialized ? sources.length : undefined },
					]}
					value={view}
					onChange={(key) => {
						setViewParam(key);
						// Each tab searches its own list.
						setSearch("");
					}}
				/>
			}
			actions={
				view === "sources" ? (
					isAdmin ? (
						<WorkspaceTopBarButton onClick={handleConnect}>
							<Plus className="size-3.5" />
							Connect repository
						</WorkspaceTopBarButton>
					) : null
				) : isEditor ? (
					<WorkspaceTopBarButton onClick={handleWrite}>
						<Plus className="size-3.5" />
						New skill
					</WorkspaceTopBarButton>
				) : null
			}
		>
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
				description={<SkillDeleteDescription skill={remove.pending} />}
				confirmLabel="Delete skill"
				destructive
				onConfirm={remove.confirmDelete}
				errorMessage="Could not delete the skill. Please try again."
			/>
			{error && (
				<p className="-mt-6 mb-6 text-[13px] font-medium text-destructive">
					{error}
				</p>
			)}
			{view === "sources" ? (
				<SkillSourceList
					sources={sources}
					isLoading={!sourcesInitialized}
					canManage={isAdmin}
					search={search}
					onSearchChange={setSearch}
					onClearSearch={() => {
						setSearch("");
					}}
					onConnect={handleConnect}
					onError={setError}
				/>
			) : (
				<SkillList
					skills={skills}
					isLoading={!isInitialized}
					search={search}
					onSearchChange={setSearch}
					onClearSearch={() => {
						setSearch("");
					}}
					onWrite={isEditor ? handleWrite : undefined}
					onDelete={(skill) => {
						setError(null);
						remove.requestDelete(skill);
					}}
				/>
			)}
		</WorkspacePage>
	);
}
