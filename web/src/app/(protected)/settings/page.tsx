"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { useTheme } from "next-themes";
import { Copy, Check, KeyRound, Plus, Trash2 } from "lucide-react";
import ForbiddenErrorDialog from "@/components/forbidden-error-dialog";
import CreateTokenDialog, { type PersonalAccessToken } from "./create-token-dialog";
import {
	RoundFigure,
	SettingsAction,
	SettingsIntro,
} from "@/components/layout/settings-ui";
import { ListEmptyState } from "@/components/layout/list-toolbar";
import {
	ListCell,
	ListHeader,
	ListRow,
	ListRowActions,
	ListRowLead,
	ListRows,
	type ListColumn,
} from "@/components/layout/list-rows";
import { WorkspacePage } from "@/components/layout/workspace-page";
import { DropdownMenu } from "@/components/ui/dropdown-menu";
import { UnderlineTabs } from "@/components/ui/underline-tabs";
import { UserAvatar } from "@/components/ui/user-avatar";
import * as authApi from "@/lib/api/resources/auth";
import { cn } from "@/lib/utils";
import { useUserStore } from "@/stores/user-store";
import { confirmDialog } from "@/components/ui/confirm-dialog";

function formatDate(dateStr: string): string {
	return new Date(dateStr)
		.toLocaleDateString("en-US", {
			year: "numeric",
			month: "short",
			day: "numeric",
		});
}

/** One-time reveal of a freshly created token: a white card over the list,
 * the token in mono, Copy as a text action. */
function TokenRevealBanner({ plaintext }: { plaintext: string }) {
	const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">(
		"idle",
	);
	const copied = copyState === "copied";

	const handleCopy = () => {
		// navigator.clipboard is absent on insecure origins (self-hosted over
		// plain HTTP) even though the DOM types claim otherwise — widen the
		// type so the guard survives type-aware lint, and the click can't
		// throw before the fallback.
		const clipboard = navigator.clipboard as Clipboard | undefined;
		if (!clipboard) {
			setCopyState("failed");
			return;
		}
		clipboard
			.writeText(plaintext)
			.then(() => {
				setCopyState("copied");
				setTimeout(() => {
					setCopyState("idle");
				}, 2000);
			})
			.catch(() => {
				// Clipboard permission denied — the token is visible in the
				// banner, so point the user at manual selection.
				setCopyState("failed");
			});
	};

	return (
		<div className="mb-10 flex items-center gap-4 rounded-[20px] bg-raised px-5 py-4 shadow-card animate-in fade-in slide-in-from-bottom-1 duration-300">
			<RoundFigure>
				<KeyRound className="size-4 text-petrol dark:text-panel-terminal" />
			</RoundFigure>
			<span className="min-w-0 flex-1">
				<span className="block text-[15px] font-semibold tracking-[-0.01em] text-foreground">
					Copy your new token now
				</span>
				<span className="mt-0.5 block text-[13px] text-muted-foreground">
					You won&apos;t be able to see it again.
				</span>
				<span className="mt-2 block truncate font-mono text-[13px] text-petrol dark:text-panel-terminal">
					{plaintext}
				</span>
				{copyState === "failed" && (
					<span className="mt-1.5 block text-[12.5px] font-medium text-destructive">
						Copying failed — select the token above and copy it manually.
					</span>
				)}
			</span>
			<SettingsAction
				onClick={handleCopy}
				className="text-petrol dark:text-panel-terminal"
			>
				{copied ? <Check /> : <Copy />}
				{copied ? "Copied" : "Copy"}
			</SettingsAction>
		</div>
	);
}

// Token, Created, the row's menu.
const TOKEN_GRID =
	"grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-6 md:grid-cols-[minmax(0,1fr)_140px_32px]";

const TOKEN_COLUMNS: ListColumn[] = [
	{ label: "Token" },
	{ label: "Created", wide: true },
	{},
];

/** A titled block of the Settings page. */
function SettingsSection({
	id,
	title,
	children,
}: {
	id: string;
	title: string;
	children: React.ReactNode;
}) {
	return (
		<section aria-labelledby={id}>
			<h2
				id={id}
				className="mb-4 text-xl font-semibold tracking-[-0.015em] text-foreground"
			>
				{title}
			</h2>
			{children}
		</section>
	);
}

/** A label and its value (or control) on one hairline row. A value reads
 * in a column beside its label; a control sits at the row's end. */
function SettingsField({
	label,
	hint,
	control = false,
	children,
}: {
	label: string;
	hint?: string;
	control?: boolean;
	children: React.ReactNode;
}) {
	return (
		<div
			className={cn(
				"grid min-h-16 grid-cols-1 items-center gap-x-6 gap-y-2 border-t border-hover py-3 dark:border-white/5",
				control
					? "sm:grid-cols-[minmax(0,1fr)_auto]"
					: "sm:grid-cols-[180px_minmax(0,1fr)]",
			)}
		>
			<span>
				<span className="block text-[15px] font-medium text-foreground">{label}</span>
				{hint && (
					<span className="mt-0.5 block text-[13px] text-muted-foreground">{hint}</span>
				)}
			</span>
			<span className="flex min-w-0 items-center gap-3 text-[15px] text-foreground">
				{children}
			</span>
		</div>
	);
}

const ROLE_LABEL = { admin: "Admin", editor: "Editor", member: "Member" } as const;

type ThemeChoice = "light" | "dark" | "system";
const THEME_CHOICES = [
	{ key: "light", label: "Light" },
	{ key: "dark", label: "Dark" },
	{ key: "system", label: "System" },
] as const;

const subscribeNever = () => () => {};

export default function SettingsPage() {
	const [tokens, setTokens] = useState<PersonalAccessToken[]>([]);
	const [isLoading, setIsLoading] = useState(true);
	const [revealedToken, setRevealedToken] = useState<string | null>(null);
	const [errorDialogOpen, setErrorDialogOpen] = useState(false);
	const [createDialogOpen, setCreateDialogOpen] = useState(false);
	const user = useUserStore((state) => state.user);
	const fetchUser = useUserStore((state) => state.fetchUser);
	const isAdmin = user?.role === "admin";

	const { theme, setTheme } = useTheme();
	// The stored theme is only known in the browser: render "System" until then.
	const hydrated = useSyncExternalStore(subscribeNever, () => true, () => false);
	const themeChoice: ThemeChoice =
		hydrated && (theme === "light" || theme === "dark") ? theme : "system";

	useEffect(() => {
		void fetchUser();
	}, [fetchUser]);

	// The token routes are admin-only — fetching as a member would just 403.
	useEffect(() => {
		if (!isAdmin) return;
		const fetchTokens = async () => {
			try {
				setTokens(await authApi.listTokens());
			} catch (error: unknown) {
				if (
					error instanceof Object &&
					"status" in error &&
					error.status === 403
				) {
					setErrorDialogOpen(true);
				} else {
					console.error("Error fetching tokens:", error);
				}
			} finally {
				setIsLoading(false);
			}
		};
		void fetchTokens();
	}, [isAdmin]);

	const handleDelete = async (token: PersonalAccessToken) => {
		await confirmDialog({
			title: `Revoke ${token.name}?`,
			description: "Any service using this token loses access at once.",
			confirmLabel: "Revoke token",
			destructive: true,
			errorMessage: "Could not revoke the token. Please try again.",
			onConfirm: async () => {
				try {
					await authApi.deleteToken(token.id);
				} catch (error: unknown) {
					if (error instanceof Object && "status" in error && error.status === 403) {
						setErrorDialogOpen(true);
						return;
					}
					throw error;
				}
				setTokens((prev) => prev.filter((t) => t.id !== token.id));
			},
		});
	};

	const tokenList = () => {
		if (!isAdmin) {
			return (
				<ListEmptyState
					icon={<KeyRound className="size-[22px] text-[#4CA882]" />}
					title="Managed by admins"
					subtitle="Personal access tokens are created and revoked by workspace admins."
				/>
			);
		}
		if (isLoading) return null;
		if (tokens.length === 0) {
			return (
				<ListEmptyState
					icon={<KeyRound className="size-[22px] text-[#4CA882]" />}
					title="No access tokens yet"
					subtitle="Generate a token to authenticate an external service against the API."
					action={{
						label: "Generate token",
						icon: <Plus className="size-[15px] text-[#4CA882]" />,
						onClick: () => {
							setCreateDialogOpen(true);
						},
					}}
				/>
			);
		}
		return (
			<>
				{/* Indented past the figure (40) and its gap (14), over the names. */}
				<ListHeader grid={TOKEN_GRID} columns={TOKEN_COLUMNS} indent={54} />
				<ListRows>
					{tokens.map((token) => (
						<li key={token.id}>
							<ListRow grid={TOKEN_GRID} label={token.name}>
								<ListRowLead
									figure={
										<RoundFigure>
											<KeyRound className="size-4" />
										</RoundFigure>
									}
									title={token.name}
									subtitle={
										<span className="font-mono text-[12.5px]">
											{token.prefix}…
										</span>
									}
								/>
								<ListCell className="tabular-nums">
									{formatDate(token.createdAt)}
								</ListCell>
								<ListRowActions>
									<DropdownMenu
										items={[
											{
												label: "Revoke token",
												icon: <Trash2 />,
												destructive: true,
												onClick: () => {
													void handleDelete(token);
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
		);
	};

	return (
		<WorkspacePage slug="settings" title="Settings" column>
			<ForbiddenErrorDialog
				open={errorDialogOpen}
				onOpenChange={setErrorDialogOpen}
				title="Insufficient privileges"
				message="You are not allowed to perform this action."
			/>
			<CreateTokenDialog
				open={createDialogOpen}
				onOpenChange={setCreateDialogOpen}
				onTokenCreated={(token, plaintext) => {
					setTokens((prev) => [token, ...prev]);
					setRevealedToken(plaintext);
				}}
			/>

			<div className="flex flex-col gap-14">
				<SettingsSection id="settings-profile" title="Profile">
					<div className="border-b border-hover dark:border-white/5">
						<SettingsField label="Picture">
							<UserAvatar
								name={user?.name}
								pictureUrl={user?.pictureUrl}
								className="size-11"
								fallbackClassName="bg-primary text-[15px] font-semibold text-primary-foreground dark:bg-primary"
							/>
						</SettingsField>
						<SettingsField label="Name">{user?.name || "—"}</SettingsField>
						<SettingsField label="Email" hint="From your sign-in">
							{user?.email || "—"}
						</SettingsField>
						<SettingsField label="Role" hint="Set by a workspace admin">
							{user ? ROLE_LABEL[user.role] : "—"}
						</SettingsField>
					</div>
				</SettingsSection>

				<SettingsSection id="settings-preferences" title="Preferences">
					<div className="border-b border-hover dark:border-white/5">
						<SettingsField
							label="Theme"
							hint="Follows your system unless you pick one"
							control
						>
							<UnderlineTabs<ThemeChoice>
								tabs={THEME_CHOICES}
								value={themeChoice}
								onChange={setTheme}
							/>
						</SettingsField>
					</div>
				</SettingsSection>

				<SettingsSection id="settings-tokens" title="Access tokens">
					<SettingsIntro
						action={
							isAdmin && tokens.length > 0 ? (
								<SettingsAction
									onClick={() => {
										setCreateDialogOpen(true);
									}}
								>
									<Plus />
									Generate token
								</SettingsAction>
							) : undefined
						}
					>
						Authenticate external services against the API: n8n, the invoke
						endpoint, scripts. A token acts as you.
					</SettingsIntro>
					{revealedToken && <TokenRevealBanner plaintext={revealedToken} />}
					{tokenList()}
				</SettingsSection>
			</div>
		</WorkspacePage>
	);
}
