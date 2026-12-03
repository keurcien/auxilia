"use client";

import {
	useEffect,
	useImperativeHandle,
	useMemo,
	useState,
	type Ref,
} from "react";
import { ChevronDown, Users, X } from "lucide-react";
import * as agentsApi from "@/lib/api/resources/agents";
import * as teamsApi from "@/lib/api/resources/teams";
import * as usersApi from "@/lib/api/resources/users";
import { DropdownMenu } from "@/components/ui/dropdown-menu";
import { UserAvatar } from "@/components/ui/user-avatar";
import AddAgentAccessDialog from "./add-agent-access-dialog";
import type { Team as WorkspaceTeam, User as WorkspaceUser } from "@/types/users";
import {
	CAPABILITY_LIST,
	CapabilitySection,
} from "../[id]/components/capability-section";

type PermissionLevel = agentsApi.GrantLevel;
type PermissionRow = agentsApi.AgentPermissionRow;

type User = Pick<WorkspaceUser, "id" | "name" | "email" | "pictureUrl">;
type Team = Pick<WorkspaceTeam, "id" | "name" | "color">;

const PERMISSION_LABELS: Record<PermissionLevel, string> = {
	admin: "Admin",
	editor: "Editor",
	member: "Member",
};

/** What the editor calls on Save; sharing has its own endpoints. */
export interface AgentSharingHandle {
	save: () => Promise<void>;
}

interface AgentSharingSectionProps {
	agentId: string;
	ownerId: string;
	/** Read mode: who has access, as plain rows. Edit mode adds the controls. */
	readOnly: boolean;
	/** Reports whether the grants differ from what's saved — the page's Save covers them. */
	onDirtyChange?: (dirty: boolean) => void;
	ref?: Ref<AgentSharingHandle>;
}

const snapshotOf = (perms: PermissionRow[], teamIds: string[]) =>
	JSON.stringify({
		perms: [...perms].sort((a, b) => a.userId.localeCompare(b.userId)),
		teams: [...teamIds].sort(),
	});

const ROW = "flex items-center gap-3 py-3";
const ROW_NAME = "block truncate text-sm font-semibold text-foreground";
const ROW_META = "mt-0.5 block truncate text-xs text-muted-foreground";
const REMOVE =
	"cursor-pointer rounded p-1 text-meta transition-colors hover:text-destructive dark:text-panel-dim";

/**
 * Access, as a section of the agent page: who can use this agent and who
 * can change it. Read mode lists the owner, people and teams; edit mode adds
 * an Add people dialog, a role per person and remove buttons. Changes
 * are saved by the page's Save, through `ref.save()`.
 */
export default function AgentSharingSection({
	agentId,
	ownerId,
	readOnly,
	onDirtyChange,
	ref,
}: AgentSharingSectionProps) {
	const [allUsers, setAllUsers] = useState<User[]>([]);
	const [permissions, setPermissions] = useState<PermissionRow[]>([]);
	const [allTeams, setAllTeams] = useState<Team[]>([]);
	const [teamIds, setTeamIds] = useState<string[]>([]);
	const [savedSnapshot, setSavedSnapshot] = useState("");
	const [isLoading, setIsLoading] = useState(true);
	const [dialogOpen, setDialogOpen] = useState(false);

	// The page remounts the editor per agent, so loading starts true once.
	useEffect(() => {
		Promise.all([
			// The picker needs the whole workspace; 200 is the API's max page size.
			usersApi.listUsers({ limit: 200, offset: 0 }),
			agentsApi.listAgentPermissions(agentId),
			teamsApi.listTeams(),
			agentsApi.listAgentTeamIds(agentId),
		])
			.then(([usersPage, permissionRows, teams, boundTeamIds]) => {
				setAllUsers(usersPage.items);
				const perms = permissionRows.map((p) => ({
					userId: p.userId,
					permission: p.permission,
				}));
				setPermissions(perms);
				setAllTeams(teams);
				setTeamIds(boundTeamIds);
				setSavedSnapshot(snapshotOf(perms, boundTeamIds));
			})
			.catch((err: unknown) => {
				console.error("Failed to load sharing:", err);
			})
			.finally(() => {
				setIsLoading(false);
			});
	}, [agentId]);

	const isDirty =
		savedSnapshot !== "" && snapshotOf(permissions, teamIds) !== savedSnapshot;

	useEffect(() => {
		onDirtyChange?.(isDirty);
	}, [isDirty, onDirtyChange]);

	useImperativeHandle(
		ref,
		() => ({
			save: async () => {
				if (!isDirty) return;
				await Promise.all([
					agentsApi.setAgentPermissions(agentId, permissions),
					agentsApi.setAgentTeamIds(agentId, teamIds),
				]);
				setSavedSnapshot(snapshotOf(permissions, teamIds));
			},
		}),
		[isDirty, agentId, permissions, teamIds],
	);

	const owner = useMemo(
		() => allUsers.find((u) => u.id === ownerId) ?? null,
		[allUsers, ownerId],
	);

	const people = useMemo(
		() =>
			permissions
				.map((p) => {
					const user = allUsers.find((u) => u.id === p.userId);
					return user ? { ...user, permission: p.permission } : null;
				})
				.filter((u): u is User & { permission: PermissionLevel } => u !== null),
		[permissions, allUsers],
	);

	const teams = useMemo(
		() => allTeams.filter((t) => teamIds.includes(t.id)),
		[allTeams, teamIds],
	);

	// Who the dialog offers: everyone not yet in the list.
	const candidates = useMemo(() => {
		const granted = new Set(permissions.map((p) => p.userId));
		return {
			users: allUsers.filter((u) => u.id !== ownerId && !granted.has(u.id)),
			teams: allTeams.filter((t) => !teamIds.includes(t.id)),
		};
	}, [allUsers, allTeams, permissions, teamIds, ownerId]);

	const grantUser = (userId: string) => {
		setPermissions((prev) => [...prev, { userId, permission: "member" }]);
	};

	const grantTeam = (teamId: string) => {
		setTeamIds((prev) => [...prev, teamId]);
	};

	return (
		<CapabilitySection
			id="access"
			title="Access"
			action={
				readOnly
					? undefined
					: {
							label: "Add people",
							onClick: () => {
								setDialogOpen(true);
							},
						}
			}
		>
			{isLoading ? (
				<p className="text-[13px] text-muted-foreground">Loading…</p>
			) : (
				<div className={CAPABILITY_LIST}>
					{owner && (
						<div className={ROW}>
							<UserAvatar
								name={owner.name}
								pictureUrl={owner.pictureUrl}
								className="size-[26px] shrink-0"
								fallbackClassName="bg-primary text-[10px] text-primary-foreground dark:bg-primary"
							/>
							<span className="min-w-0 flex-1">
								<span className={ROW_NAME}>{owner.name || "Unnamed"}</span>
								<span className={ROW_META}>{owner.email}</span>
							</span>
							<span className="text-[13px] text-muted-foreground">Owner</span>
						</div>
					)}
					{people.map((user) => (
						<div key={user.id} className={ROW}>
							<UserAvatar
								name={user.name}
								pictureUrl={user.pictureUrl}
								className="size-[26px] shrink-0"
								fallbackClassName="bg-primary text-[10px] text-primary-foreground dark:bg-primary"
							/>
							<span className="min-w-0 flex-1">
								<span className={ROW_NAME}>{user.name || "Unnamed"}</span>
								<span className={ROW_META}>{user.email}</span>
							</span>
							{readOnly ? (
								<span className="text-[13px] text-muted-foreground">
									{PERMISSION_LABELS[user.permission]}
								</span>
							) : (
								<>
									<DropdownMenu
										trigger={
											<button
												type="button"
												className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-full px-2.5 text-[13px] font-medium text-foreground transition-colors hover:bg-track data-[state=open]:bg-track"
											>
												{PERMISSION_LABELS[user.permission]}
												<ChevronDown className="size-3.5 text-muted-foreground" />
											</button>
										}
										items={(["admin", "editor", "member"] as const).map((level) => ({
											label: PERMISSION_LABELS[level],
											active: user.permission === level,
											onClick: () => {
												setPermissions((prev) =>
													prev.map((p) =>
														p.userId === user.id ? { ...p, permission: level } : p,
													),
												);
											},
										}))}
									/>
									<button
										type="button"
										aria-label={`Remove ${user.name ?? user.email}`}
										onClick={() => {
											setPermissions((prev) => prev.filter((p) => p.userId !== user.id));
										}}
										className={REMOVE}
									>
										<X className="size-3.5" />
									</button>
								</>
							)}
						</div>
					))}
					{teams.map((team) => (
						<div key={team.id} className={ROW}>
							<TeamMark color={team.color} />
							<span className="min-w-0 flex-1">
								<span className={ROW_NAME}>{team.name}</span>
								<span className={ROW_META}>Everyone in the team can use it</span>
							</span>
							{readOnly ? (
								<span className="text-[13px] text-muted-foreground">Member</span>
							) : (
								<button
									type="button"
									aria-label={`Remove ${team.name}`}
									onClick={() => {
										setTeamIds((prev) => prev.filter((id) => id !== team.id));
									}}
									className={REMOVE}
								>
									<X className="size-3.5" />
								</button>
							)}
						</div>
					))}
				</div>
			)}
			{!readOnly && (
				<AddAgentAccessDialog
					open={dialogOpen}
					onOpenChange={setDialogOpen}
					users={candidates.users}
					teams={candidates.teams}
					onAddUser={grantUser}
					onAddTeam={grantTeam}
				/>
			)}
		</CapabilitySection>
	);
}

/** A team in a row: its colour on a soft disc, sized like an avatar. */
function TeamMark({ color }: { color: string | null }) {
	return (
		<span
			aria-hidden="true"
			className="flex size-[26px] shrink-0 items-center justify-center rounded-full bg-track"
		>
			<Users className="size-3.5" style={{ color: color ?? "#56646A" }} />
		</span>
	);
}
