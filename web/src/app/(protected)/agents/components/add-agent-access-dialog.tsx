"use client";

import { useMemo, useState } from "react";
import { Users } from "lucide-react";
import { UserAvatar } from "@/components/ui/user-avatar";
import type { Team as WorkspaceTeam, User as WorkspaceUser } from "@/types/users";
import { AddDialog, AddDialogRow } from "../[id]/components/add-dialog";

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
		<AddDialog
			open={open}
			onOpenChange={onOpenChange}
			title="Add people"
			searchPlaceholder="Search people or teams"
			search={search}
			onSearchChange={setSearch}
			isEmpty={shownUsers.length + shownTeams.length === 0}
			empty={
				users.length + teams.length === 0
					? "Everyone in the workspace already has access."
					: "No one by that name."
			}
		>
			{shownUsers.map((user) => (
				<AddDialogRow
					key={user.id}
					figure={
						<UserAvatar
							name={user.name}
							pictureUrl={user.pictureUrl}
							className="size-9"
							fallbackClassName="bg-primary text-[11px] text-primary-foreground dark:bg-primary"
						/>
					}
					title={user.name || "Unnamed"}
					subtitle={user.email}
					onAdd={() => {
						onAddUser(user.id);
						closeIfLast();
					}}
				/>
			))}
			{shownTeams.map((team) => (
				<AddDialogRow
					key={team.id}
					figure={
						<span className="flex size-9 items-center justify-center rounded-full bg-track">
							<Users className="size-4" style={{ color: team.color ?? "#56646A" }} />
						</span>
					}
					title={team.name}
					onAdd={() => {
						onAddTeam(team.id);
						closeIfLast();
					}}
				/>
			))}
		</AddDialog>
	);
}
