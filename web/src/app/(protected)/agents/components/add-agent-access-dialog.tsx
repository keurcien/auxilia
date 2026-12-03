"use client";

import { useMemo, useState } from "react";
import { Plus, Users } from "lucide-react";
import {
	Dialog,
	DialogContent,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { SearchBar } from "@/components/ui/search-bar";
import { UserAvatar } from "@/components/ui/user-avatar";
import type { Team as WorkspaceTeam, User as WorkspaceUser } from "@/types/users";

type User = Pick<WorkspaceUser, "id" | "name" | "email" | "pictureUrl">;
type Team = Pick<WorkspaceTeam, "id" | "name" | "color">;

interface AddAgentAccessDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	/** People who can be given access (not the owner, not already granted). */
	users: User[];
	/** Teams not yet bound to the agent. */
	teams: Team[];
	onAddUser: (userId: string) => void;
	onAddTeam: (teamId: string) => void;
}

/** One candidate: same card as the Add subagent / Add skill dialogs. */
function CandidateCard({
	avatar,
	name,
	detail,
	onAdd,
}: {
	avatar: React.ReactNode;
	name: string;
	detail: string;
	onAdd: () => void;
}) {
	return (
		<div className="flex items-center justify-between rounded-[18px] bg-card px-4 py-3 shadow-card transition-colors hover:bg-sidebar dark:bg-white/5 dark:hover:bg-white/10">
			<div className="flex min-w-0 flex-1 items-center gap-3">
				{avatar}
				<div className="min-w-0 flex-1">
					<p className="truncate text-[13.5px] font-semibold text-ink dark:text-panel-button">
						{name}
					</p>
					<p className="truncate text-[12px] text-label dark:text-panel-dim">
						{detail}
					</p>
				</div>
			</div>
			<button
				type="button"
				onClick={onAdd}
				aria-label={`Add ${name}`}
				className="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-full border border-input text-label outline-none transition-colors hover:border-border-hover hover:text-ink focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 dark:border-white/10 dark:hover:bg-white/10 dark:hover:text-panel-button"
			>
				<Plus className="size-3.5" />
			</button>
		</div>
	);
}

/**
 * Give people or teams access to the agent. Adds into the page's draft (the
 * page's Save writes it), and stays open so several can be added in a row.
 */
export default function AddAgentAccessDialog({
	open,
	onOpenChange,
	users,
	teams,
	onAddUser,
	onAddTeam,
}: AddAgentAccessDialogProps) {
	const [search, setSearch] = useState("");

	const term = search.trim().toLowerCase();
	const shownUsers = useMemo(
		() =>
			term
				? users.filter(
						(u) =>
							u.name?.toLowerCase().includes(term) ||
							u.email?.toLowerCase().includes(term),
					)
				: users,
		[users, term],
	);
	const shownTeams = useMemo(
		() => (term ? teams.filter((t) => t.name.toLowerCase().includes(term)) : teams),
		[teams, term],
	);

	// Close once the last candidate is added (across the full lists, not the
	// filtered view — a narrow search must not close it early).
	const closeIfLast = () => {
		if (users.length + teams.length <= 1) onOpenChange(false);
	};

	return (
		<Dialog
			open={open}
			onOpenChange={(next) => {
				if (!next) setSearch("");
				onOpenChange(next);
			}}
		>
			<DialogContent className="max-h-[600px] sm:max-w-[560px]">
				<DialogHeader>
					<DialogTitle>Add people</DialogTitle>
				</DialogHeader>
				<div className="flex flex-col gap-4 overflow-y-auto">
					<SearchBar
						placeholder="Search people or teams..."
						value={search}
						onChange={setSearch}
					/>
					{shownUsers.length + shownTeams.length > 0 ? (
						<div className="flex max-h-[400px] flex-col gap-2 overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
							{shownUsers.map((user) => (
								<CandidateCard
									key={user.id}
									avatar={
										<UserAvatar
											name={user.name}
											pictureUrl={user.pictureUrl}
											className="size-8 shrink-0"
											fallbackClassName="bg-primary text-[10px] text-primary-foreground dark:bg-primary"
										/>
									}
									name={user.name || "Unnamed"}
									detail={user.email ?? ""}
									onAdd={() => {
										onAddUser(user.id);
										closeIfLast();
									}}
								/>
							))}
							{shownTeams.map((team) => (
								<CandidateCard
									key={team.id}
									avatar={
										<span
											aria-hidden="true"
											className="flex size-8 shrink-0 items-center justify-center rounded-full bg-track"
										>
											<Users
												className="size-4"
												style={{ color: team.color ?? "#56646A" }}
											/>
										</span>
									}
									name={team.name}
									detail="Team · everyone in it can use the agent"
									onAdd={() => {
										onAddTeam(team.id);
										closeIfLast();
									}}
								/>
							))}
						</div>
					) : (
						<div className="py-8 text-center text-muted-foreground">
							<p className="text-sm">
								{term
									? "No one by that name."
									: "Everyone in the workspace already has access."}
							</p>
						</div>
					)}
				</div>
			</DialogContent>
		</Dialog>
	);
}
