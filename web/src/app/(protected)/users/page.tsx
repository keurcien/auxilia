"use client";

import { useEffect, useState, useMemo, useCallback } from "react";
import {
	X,
	Plus,
	Copy,
	Check,
	Mail,
	ChevronDown,
	Pencil,
	Search,
	Trash2,
	Users,
} from "lucide-react";
import ForbiddenErrorDialog from "@/components/forbidden-error-dialog";
import InviteDialog from "./invite-dialog";
import NewTeamDialog, { type Team } from "./new-team-dialog";
import {
	WorkspacePage,
	WorkspaceTopBarButton,
} from "@/components/layout/workspace-page";
import { ListEmptyState, ListToolbar } from "@/components/layout/list-toolbar";
import {
	ListCell,
	ListHeader,
	ListRow,
	ListRowActions,
	ListRowLead,
	ListRows,
	type ListColumn,
} from "@/components/layout/list-rows";
import { UserAvatar } from "@/components/ui/user-avatar";
import { PaginationFooter } from "@/components/ui/pagination-footer";
import { cn } from "@/lib/utils";
import { DropdownMenu } from "@/components/ui/dropdown-menu";
import * as invitesApi from "@/lib/api/resources/invites";
import * as teamsApi from "@/lib/api/resources/teams";
import * as usersApi from "@/lib/api/resources/users";
import { useUserStore } from "@/stores/user-store";
import { useQueryParamState } from "@/hooks/use-query-param-state";
import type { Invite, RoleCounts, User, WorkspaceRole } from "@/types/users";
import { confirmDialog } from "@/components/ui/confirm-dialog";

type Role = WorkspaceRole;

const PAGE_SIZE = 20;

const ROLE_LABELS: Record<Role, string> = {
	admin: "Admin",
	editor: "Editor",
	member: "Member",
};

// Only the dot is tinted; the role-control chrome stays neutral (design 13c).
const ROLE_DOT: Record<Role, string> = {
	admin: "#1E7A56",
	editor: "#B07A2A",
	member: "#8A9AA0",
};

// A quiet text control, shared by the role and team menus and Copy link.
const CONTROL_CLASS =
	"inline-flex h-8 min-w-0 cursor-pointer items-center gap-[7px] rounded-full px-2 text-[13.5px] text-muted-foreground transition-colors hover:bg-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-petrol/40 data-[state=open]:bg-hover data-[state=open]:text-foreground dark:hover:bg-white/5 dark:data-[state=open]:bg-white/5";

const SECTION_ACTION_CLASS =
	"inline-flex cursor-pointer items-center gap-1.5 rounded-md text-[14px] font-medium text-foreground underline-offset-[5px] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40";

// Role stays on small screens too: it's what the page is for.
const USER_GRID =
	"grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-6 md:grid-cols-[minmax(0,1fr)_136px_176px_32px]";

const USER_COLUMNS: ListColumn[] = [
	{ label: "User" },
	{ label: "Role" },
	{ label: "Team", wide: true },
	{},
];

// Teams and invites: a name, one fact, the row's controls.
const SIDE_GRID =
	"grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-6 md:grid-cols-[minmax(0,1fr)_120px_auto]";

function timeAgo(dateStr: string): string {
	const diff = Date.now() - new Date(dateStr).getTime();
	const days = Math.floor(diff / (1000 * 60 * 60 * 24));
	if (days === 0) return "today";
	if (days === 1) return "1 day ago";
	return `${days} days ago`;
}

function getInviterShortName(name: string | null): string {
	if (!name) return "Unknown";
	const parts = name.trim().split(" ");
	if (parts.length >= 2) {
		return `${parts[0]} ${parts[parts.length - 1][0]}.`;
	}
	return parts[0];
}

export default function UsersPage() {
	const currentUser = useUserStore((state) => state.user);
	const [users, setUsers] = useState<User[]>([]);
	const [total, setTotal] = useState(0);
	const [offset, setOffset] = useState(0);
	const [roleCounts, setRoleCounts] = useState<RoleCounts | null>(null);
	const [invites, setInvites] = useState<Invite[]>([]);
	const [teams, setTeams] = useState<Team[]>([]);
	const [search, setSearch] = useQueryParamState("q");
	// Seed the debounced value from the restored search so back navigation
	// doesn't flash an unfiltered page before the debounce settles.
	const [debouncedSearch, setDebouncedSearch] = useState(search.trim());
	const [isLoading, setIsLoading] = useState(true);
	const [errorDialogOpen, setErrorDialogOpen] = useState(false);
	const [inviteDialogOpen, setInviteDialogOpen] = useState(false);
	const [newTeamDialogOpen, setNewTeamDialogOpen] = useState(false);
	const [pendingTeamUserId, setPendingTeamUserId] = useState<string | null>(null);
	const [editingTeam, setEditingTeam] = useState<Team | null>(null);
	const [copiedInviteId, setCopiedInviteId] = useState<string | null>(null);

	useEffect(() => {
		const timeout = setTimeout(() => {
			setDebouncedSearch(search.trim());
			setOffset(0);
		}, 300);
		return () => {
			clearTimeout(timeout);
		};
	}, [search]);

	const fetchUsers = useCallback(async () => {
		setIsLoading(true);
		try {
			const page = await usersApi.listUsers({
				limit: PAGE_SIZE,
				offset,
				...(debouncedSearch && { search: debouncedSearch }),
			});
			setUsers(page.items);
			setTotal(page.total);
		} catch (error) {
			console.error("Error fetching users:", error);
		} finally {
			setIsLoading(false);
		}
	}, [offset, debouncedSearch]);

	const fetchRoleCounts = useCallback(async () => {
		try {
			setRoleCounts(await usersApi.getRoleCounts());
		} catch (error) {
			console.error("Error fetching role counts:", error);
		}
	}, []);

	const fetchTeams = useCallback(async () => {
		try {
			setTeams(await teamsApi.listTeams());
		} catch (error) {
			console.error("Error fetching teams:", error);
		}
	}, []);

	useEffect(() => {
		void fetchUsers();
	}, [fetchUsers]);

	useEffect(() => {
		void fetchRoleCounts();
		void fetchTeams();
		const fetchInvites = async () => {
			try {
				setInvites(await invitesApi.listInvites());
			} catch (error) {
				console.error("Error fetching invites:", error);
			}
		};
		void fetchInvites();
	}, [fetchRoleCounts, fetchTeams]);

	const teamsById = useMemo(
		() => new Map(teams.map((t) => [t.id, t])),
		[teams],
	);

	const handleCopyInviteLink = async (invite: Invite) => {
		await navigator.clipboard.writeText(invite.inviteUrl);
		setCopiedInviteId(invite.id);
		setTimeout(() => { setCopiedInviteId(null); }, 2000);
	};

	const handleDeleteInvite = async (inviteId: string) => {
		try {
			await invitesApi.deleteInvite(inviteId);
			setInvites((prev) => prev.filter((i) => i.id !== inviteId));
		} catch (error: unknown) {
			if (
				error instanceof Object &&
				"status" in error &&
				error.status === 403
			) {
				setErrorDialogOpen(true);
			} else {
				console.error("Error deleting invite:", error);
			}
		}
	};

	const handleRoleChange = async (userId: string, newRole: Role) => {
		try {
			await usersApi.setUserRole(userId, newRole);
			setUsers((prev) =>
				prev.map((u) => (u.id === userId ? { ...u, role: newRole } : u)),
			);
			void fetchRoleCounts();
		} catch (error: unknown) {
			if (
				error instanceof Object &&
				"status" in error &&
				error.status === 403
			) {
				setErrorDialogOpen(true);
			} else {
				console.error("Error updating role:", error);
			}
		}
	};

	const handleTeamChange = async (userId: string, teamId: string | null) => {
		try {
			await usersApi.setUserTeam(userId, teamId);
			setUsers((prev) =>
				prev.map((u) => (u.id === userId ? { ...u, teamId } : u)),
			);
			// Team member counts come from the backend — resync them.
			void fetchTeams();
		} catch (error: unknown) {
			if (
				error instanceof Object &&
				"status" in error &&
				error.status === 403
			) {
				setErrorDialogOpen(true);
			} else {
				console.error("Error updating team:", error);
			}
		}
	};

	const handleOpenNewTeam = (userId: string) => {
		setEditingTeam(null);
		setPendingTeamUserId(userId);
		setNewTeamDialogOpen(true);
	};

	const handleTeamCreated = (team: Team) => {
		setTeams((prev) =>
			[...prev, team].sort((a, b) => a.name.localeCompare(b.name)),
		);
		if (pendingTeamUserId) {
			void handleTeamChange(pendingTeamUserId, team.id);
			setPendingTeamUserId(null);
		}
	};

	const handleTeamUpdated = (team: Team) => {
		// The PATCH response reports memberCount 0 — keep the count we have.
		setTeams((prev) =>
			prev
				.map((t) => (t.id === team.id ? { ...team, memberCount: t.memberCount } : t))
				.sort((a, b) => a.name.localeCompare(b.name)),
		);
	};

	const openCreateTeam = () => {
		setEditingTeam(null);
		setPendingTeamUserId(null);
		setNewTeamDialogOpen(true);
	};

	const openEditTeam = (team: Team) => {
		setEditingTeam(team);
		setPendingTeamUserId(null);
		setNewTeamDialogOpen(true);
	};

	const handleDeleteTeam = async (team: Team) => {
		const memberCount = team.memberCount;
		await confirmDialog({
			title: `Delete ${team.name}?`,
			description: `${
				memberCount > 0
					? `${memberCount} member${memberCount === 1 ? "" : "s"} will be unassigned and its`
					: "Its"
			} agent links will be removed.`,
			confirmLabel: "Delete team",
			destructive: true,
			errorMessage: "Could not delete the team. Please try again.",
			onConfirm: async () => {
				try {
					await teamsApi.deleteTeam(team.id);
				} catch (error: unknown) {
					if (error instanceof Object && "status" in error && error.status === 403) {
						setErrorDialogOpen(true);
						return;
					}
					throw error;
				}
				setTeams((prev) => prev.filter((t) => t.id !== team.id));
				// Mirror the DB's ON DELETE SET NULL so the table reflects reality.
				setUsers((prev) =>
					prev.map((u) => (u.teamId === team.id ? { ...u, teamId: null } : u)),
				);
			},
		});
	};

	const handleRemoveUser = async (userId: string, userName: string | null) => {
		await confirmDialog({
			title: `Remove ${userName || "this user"}?`,
			description: "They lose access to the workspace and its agents.",
			confirmLabel: "Remove",
			destructive: true,
			errorMessage: "Could not remove the user. Please try again.",
			onConfirm: async () => {
				try {
					await usersApi.deleteUser(userId);
				} catch (error: unknown) {
					if (error instanceof Object && "status" in error && error.status === 403) {
						setErrorDialogOpen(true);
						return;
					}
					throw error;
				}
				// Resync page, counts and team membership from the server.
				void fetchUsers();
				void fetchRoleCounts();
				void fetchTeams();
			},
		});
	};

	const roleControl = (user: User) => {
		const dot = (
			<span
				className="size-1.5 shrink-0 rounded-full"
				style={{ background: ROLE_DOT[user.role] }}
			/>
		);
		// You can't change your own role.
		if (user.id === currentUser?.id) {
			return (
				<span className={cn(CONTROL_CLASS, "cursor-default hover:bg-transparent hover:text-muted-foreground dark:hover:bg-transparent")}>
					{dot}
					{ROLE_LABELS[user.role]}
				</span>
			);
		}
		return (
			<DropdownMenu
				align="start"
				trigger={
					<button type="button" className={CONTROL_CLASS}>
						{dot}
						{ROLE_LABELS[user.role]}
						<ChevronDown className="size-3.5 shrink-0" />
					</button>
				}
				items={(["admin", "editor", "member"] as const).map((role) => ({
					label: ROLE_LABELS[role],
					onClick: () => {
						void handleRoleChange(user.id, role);
					},
					active: user.role === role,
				}))}
			/>
		);
	};

	const teamControl = (user: User) => {
		const team = user.teamId ? teamsById.get(user.teamId) : undefined;
		return (
			<DropdownMenu
				align="start"
				trigger={
					<button type="button" className={cn(CONTROL_CLASS, "max-w-full")}>
						{team ? (
							<span
								className="size-1.5 shrink-0 rounded-full"
								style={{ background: team.color ?? "#9E9E9E" }}
							/>
						) : (
							<span className="size-1.5 shrink-0 rounded-full border border-faint dark:border-white/20" />
						)}
						<span className="truncate">{team?.name ?? "No team"}</span>
						<ChevronDown className="size-3.5 shrink-0" />
					</button>
				}
				items={[
					{
						label: "No team",
						icon: (
							<span className="block size-2 rounded-full border border-[#c3d2cb] dark:border-white/25" />
						),
						onClick: () => {
							void handleTeamChange(user.id, null);
						},
						active: !user.teamId,
					},
					...teams.map((t) => ({
						label: t.name,
						icon: (
							<span
								className="block size-2 rounded-full"
								style={{ background: t.color ?? "#9E9E9E" }}
							/>
						),
						onClick: () => {
							void handleTeamChange(user.id, t.id);
						},
						active: user.teamId === t.id,
					})),
					{ separator: true as const },
					{
						label: "New team",
						icon: <Plus />,
						onClick: () => {
							handleOpenNewTeam(user.id);
						},
					},
				]}
			/>
		);
	};

	const narrowed = !!debouncedSearch;
	const workspaceTotal = roleCounts?.total ?? total;

	const body = () => {
		// The first page is still on its way.
		if (isLoading && users.length === 0) return null;

		if (users.length === 0) {
			if (debouncedSearch) {
				return (
					<ListEmptyState
						icon={<Search className="size-[22px] text-[#4CA882]" />}
						title="No users found"
						subtitle="Try adjusting your search to find who you're looking for."
						action={{
							label: "Clear search",
							icon: <Search className="size-[15px] text-[#4CA882]" />,
							onClick: () => {
								setSearch("");
							},
						}}
					/>
				);
			}
			return (
				<ListEmptyState
					icon={<Users className="size-[22px] text-[#4CA882]" />}
					title="No members yet"
					subtitle="Invite people by email: they join with the role you pick."
					action={{
						label: "Invite user",
						icon: <Plus className="size-[15px] text-[#4CA882]" />,
						onClick: () => {
							setInviteDialogOpen(true);
						},
					}}
				/>
			);
		}

		return (
			<div
				className={cn(
					"transition-opacity",
					isLoading ? "pointer-events-none opacity-40 delay-150" : "opacity-100",
				)}
			>
				<ListRows>
					{users.map((user) => {
						const isCurrentUser = user.id === currentUser?.id;
						return (
							<li key={user.id}>
								<ListRow grid={USER_GRID} label={user.name || user.email || "User"}>
									<ListRowLead
										figure={
											<UserAvatar
												name={user.name}
												pictureUrl={user.pictureUrl}
												className="size-10 shrink-0"
												fallbackClassName="text-[12px]"
											/>
										}
										title={user.name || "Unnamed"}
										meta={isCurrentUser ? "You" : undefined}
										subtitle={user.email}
									/>
									<span className="flex min-w-0">{roleControl(user)}</span>
									<span className="hidden min-w-0 md:flex">{teamControl(user)}</span>
									<ListRowActions>
										{!isCurrentUser && (
											<DropdownMenu
												items={[
													{
														label: "Remove from workspace",
														icon: <Trash2 />,
														destructive: true,
														onClick: () => {
															void handleRemoveUser(user.id, user.name);
														},
													},
												]}
											/>
										)}
									</ListRowActions>
								</ListRow>
							</li>
						);
					})}
				</ListRows>
				<PaginationFooter
					total={total}
					limit={PAGE_SIZE}
					offset={offset}
					onOffsetChange={setOffset}
					itemLabel={total === 1 ? "user" : "users"}
				/>
			</div>
		);
	};

	return (
		<WorkspacePage
			slug="users"
			title="Users"
			column
			actions={
				<WorkspaceTopBarButton
					onClick={() => {
						setInviteDialogOpen(true);
					}}
				>
					<Plus className="size-3.5" />
					Invite user
				</WorkspaceTopBarButton>
			}
		>
			<ForbiddenErrorDialog
				open={errorDialogOpen}
				onOpenChange={setErrorDialogOpen}
				title="Insufficient privileges"
				message="You are not allowed to perform this action."
			/>
			<InviteDialog
				open={inviteDialogOpen}
				onOpenChange={setInviteDialogOpen}
				teams={teams}
				onInviteCreated={(invite) => { setInvites((prev) => [...prev, invite]); }}
			/>
			<NewTeamDialog
				open={newTeamDialogOpen}
				onOpenChange={(open) => {
					setNewTeamDialogOpen(open);
					if (!open) {
						setPendingTeamUserId(null);
						setEditingTeam(null);
					}
				}}
				team={editingTeam}
				onTeamCreated={handleTeamCreated}
				onTeamUpdated={handleTeamUpdated}
			/>

			<ListToolbar
				placeholder="Search users"
				search={search}
				onSearchChange={setSearch}
				summary={narrowed ? `${total} of ${workspaceTotal} users` : undefined}
			/>
			{(users.length > 0 || isLoading) && (
				// Indented past the avatar (40) and its gap (14), over the names.
				<ListHeader grid={USER_GRID} columns={USER_COLUMNS} indent={54} />
			)}
			{body()}

			{/* Teams */}
			<ListSection
				title="Teams"
				action={
					<button type="button" onClick={openCreateTeam} className={SECTION_ACTION_CLASS}>
						<Plus className="size-4" />
						New team
					</button>
				}
			/>
			{teams.length === 0 ? (
				<p className="py-6 text-[13.5px] text-muted-foreground">
					No teams yet. Create one to group members and share agents with them.
				</p>
			) : (
				<ListRows>
					{teams.map((team) => (
						<li key={team.id}>
							<ListRow grid={SIDE_GRID} label={team.name}>
								<ListRowLead
									figure={
										<RoundFigure>
											<span
												className="block size-2.5 rounded-full"
												style={{ background: team.color ?? "#9E9E9E" }}
											/>
										</RoundFigure>
									}
									title={team.name}
								/>
								<ListCell className="tabular-nums">
									{team.memberCount} member{team.memberCount === 1 ? "" : "s"}
								</ListCell>
								<ListRowActions>
									<DropdownMenu
										items={[
											{
												label: "Rename",
												icon: <Pencil />,
												onClick: () => {
													openEditTeam(team);
												},
											},
											{ separator: true as const },
											{
												label: "Delete team",
												icon: <Trash2 />,
												destructive: true,
												onClick: () => {
													void handleDeleteTeam(team);
												},
											},
										]}
									/>
								</ListRowActions>
							</ListRow>
						</li>
					))}
				</ListRows>
			)}

			{/* Pending invites */}
			{invites.length > 0 && (
				<>
					<ListSection title="Pending invites" count={invites.length} />
					<ListRows>
						{invites.map((invite) => (
							<li key={invite.id}>
								<ListRow grid={SIDE_GRID} label={invite.email}>
									<ListRowLead
										figure={
											<RoundFigure>
												<Mail className="size-4" />
											</RoundFigure>
										}
										title={invite.email}
										subtitle={`Invited ${timeAgo(invite.createdAt)} · by ${getInviterShortName(invite.invitedByName)}`}
									/>
									<ListCell>
										{invite.role in ROLE_LABELS
											? ROLE_LABELS[invite.role as Role]
											: invite.role}
									</ListCell>
									<ListRowActions>
										<button
											type="button"
											onClick={() => {
												void handleCopyInviteLink(invite);
											}}
											className={cn(
												CONTROL_CLASS,
												copiedInviteId === invite.id && "text-petrol dark:text-panel-terminal",
											)}
										>
											{copiedInviteId === invite.id ? (
												<Check className="size-3.5" />
											) : (
												<Copy className="size-3.5" />
											)}
											{copiedInviteId === invite.id ? "Copied" : "Copy link"}
										</button>
										<DropdownMenu
											items={[
												{
													label: "Revoke invite",
													icon: <X />,
													destructive: true,
													onClick: () => {
														void handleDeleteInvite(invite.id);
													},
												},
											]}
										/>
									</ListRowActions>
								</ListRow>
							</li>
						))}
					</ListRows>
				</>
			)}
		</WorkspacePage>
	);
}

/** A section under the users: a title, an optional count, an optional quiet action. */
function ListSection({
	title,
	count,
	action,
}: {
	title: string;
	count?: number;
	action?: React.ReactNode;
}) {
	return (
		<div className="mt-14 mb-4 flex items-baseline gap-2.5">
			<h2 className="text-lg font-semibold tracking-[-0.01em] text-foreground">
				{title}
			</h2>
			{count !== undefined && (
				<span className="tabular-nums text-[13px] text-muted-foreground">{count}</span>
			)}
			{action && <span className="ml-auto">{action}</span>}
		</div>
	);
}

/** A round figure for rows that have no picture of their own. */
function RoundFigure({ children }: { children: React.ReactNode }) {
	return (
		<span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-raised text-muted-foreground shadow-pill">
			{children}
		</span>
	);
}
