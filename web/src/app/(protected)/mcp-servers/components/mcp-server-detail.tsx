"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Check, Eye, EyeOff, Pencil, Plug, RotateCcw, Trash2, X } from "lucide-react";
import ForbiddenErrorDialog from "@/components/forbidden-error-dialog";
import ResourceInUseDialog from "@/components/resource-in-use-dialog";
import { useDeleteMcpServer } from "@/hooks/use-delete-mcp-server";
import * as mcpServersApi from "@/lib/api/resources/mcp-servers";
import { getApiErrorMessage } from "@/lib/api/errors";
import { cn } from "@/lib/utils";
import { useMcpServersStore } from "@/stores/mcp-servers-store";
import { useUserStore } from "@/stores/user-store";
import {
	MCPServer,
	MCPServerUpdate,
	OAuthSecretHint,
} from "@/types/mcp-servers";
import {
	DOCUMENT_COLUMN,
	DocumentPage,
	RailAction,
	RailUnsaved,
} from "@/components/editor/document-page";
import { DocumentIdentity } from "@/components/editor/document-identity";
import { DocumentSection, SECTION_LIST } from "@/components/editor/document-section";
import { MODAL_CONTROL } from "@/components/ui/modal";
import { confirmDialog, confirmDiscard } from "@/components/ui/confirm-dialog";
import { AuthTypeBadge } from "./auth-type-badge";
import { ConnectedUsersPanel } from "./connected-users-panel";
import { ConnectionTestBanner } from "./connection-test-banner";
import { ServerIconTile } from "./server-icon-tile";
import { isOfficialIcon } from "../lib/constants";
import { useConnectionTest } from "../lib/use-connection-test";

const AUTH_TYPE_LABELS: Record<MCPServer["authType"], string> = {
	none: "None",
	api_key: "API key",
	oauth2: "OAuth 2.0",
};

// Values are read like the agent page's rows; edit mode swaps them for the
// glass design's underline field, in place.
const MONO_CONTROL = cn(MODAL_CONTROL, "font-mono text-[13px]");
const VALUE = "min-w-0 break-all text-sm text-foreground";
const MONO_VALUE = "min-w-0 break-all font-mono text-[13px] text-foreground";
const EMPTY_VALUE = "text-sm text-muted-foreground";
const MASK = "font-mono text-[13px] tracking-[0.08em] text-muted-foreground";

interface EditFormValues {
	name: string;
	url: string;
	iconUrl: string;
	description: string;
	apiKey: string;
	oauthClientId: string;
	oauthClientSecret: string;
}

function formFromServer(server: MCPServer): EditFormValues {
	return {
		name: server.name,
		url: server.url,
		iconUrl: server.iconUrl ?? "",
		description: server.description ?? "",
		apiKey: "",
		// client_id is a public identifier — prefill it so it's editable; the
		// secret is write-only and stays blank ("leave blank to keep").
		oauthClientId: server.oauthClientId ?? "",
		oauthClientSecret: "",
	};
}

/** One label/value row of a section's list, like the trigger page's
 * "Runs with" rows. */
function ConfigRow({
	label,
	htmlFor,
	error,
	children,
}: {
	label: string;
	htmlFor?: string;
	error?: string;
	children: ReactNode;
}) {
	return (
		<div className="flex min-h-[52px] flex-col gap-1 py-2.5 sm:flex-row sm:items-center sm:gap-4">
			<label
				htmlFor={htmlFor}
				className="w-36 shrink-0 text-[13px] text-muted-foreground"
			>
				{label}
			</label>
			<div className="flex min-w-0 flex-1 flex-col gap-1">
				{children}
				{error && <span className="text-[12.5px] text-destructive">{error}</span>}
			</div>
		</div>
	);
}

interface MCPServerDetailProps {
	server: MCPServer;
	initialEdit: boolean;
}

export default function MCPServerDetail({
	server: initialServer,
	initialEdit,
}: MCPServerDetailProps) {
	const router = useRouter();
	const user = useUserStore((state) => state.user);
	const isAdmin = user?.role === "admin";
	const { updateMcpServer, resetMcpServerConnections } = useMcpServersStore();

	const [server, setServer] = useState<MCPServer>(initialServer);
	const [isEditing, setIsEditing] = useState(initialEdit);
	// ?edit=1 must not expose the editor to non-admins — the backend would
	// 403 the save, but the destructive controls shouldn't render at all.
	const editing = isEditing && isAdmin;
	const [form, setForm] = useState<EditFormValues>(formFromServer(initialServer));
	const [fieldErrors, setFieldErrors] = useState<
		Partial<Record<keyof EditFormValues, string>>
	>({});
	const [submitError, setSubmitError] = useState<string | null>(null);
	const [isSubmitting, setIsSubmitting] = useState(false);
	const [isResetting, setIsResetting] = useState(false);
	const [forbiddenOpen, setForbiddenOpen] = useState(false);
	const [showSecret, setShowSecret] = useState(false);
	// Whether the saved server already has a static client secret; the secret
	// itself is never returned by the API.
	const [hasStoredSecret, setHasStoredSecret] = useState(
		!!initialServer.oauthClientId,
	);
	// Admin-only, non-reversible hint (last 4 + length) about the stored secret.
	const [secretHint, setSecretHint] = useState<OAuthSecretHint | null>(null);
	// Don't let the async hint fetch clobber a Client ID the admin is editing.
	const clientIdDirtyRef = useRef(false);

	const {
		status: testStatus,
		message: testMessage,
		reset: resetTest,
		runSavedTest,
		runCandidateTest,
	} = useConnectionTest();

	// Admin-only secret hint for OAuth servers (403 for non-admins is expected).
	useEffect(() => {
		if (server.authType !== "oauth2") return;
		const controller = new AbortController();
		void (async () => {
			try {
				const hint = await mcpServersApi.getMcpServerOAuthSecretHint(server.id, {
					signal: controller.signal,
				});
				setSecretHint(hint);
				if (hint.isSet) setHasStoredSecret(true);
			} catch {
				// Aborted, non-admin, or no hint — leave the generic mask.
			}
		})();
		return () => {
			controller.abort();
		};
	}, [server.id, server.authType]);

	const scrollRef = useRef<HTMLDivElement>(null);
	// Watched by the page's rail: it takes the name once the title scrolls away.
	const titleRef = useRef<HTMLElement | null>(null);

	const isDirty =
		editing &&
		JSON.stringify(form) !== JSON.stringify(formFromServer(server));

	// Warn before leaving the page with unsaved changes.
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

	// Keep ?edit=1 in sync so a refresh restores the mode (shallow rewrite).
	const setMode = (editing: boolean) => {
		setIsEditing(editing);
		const url = new URL(window.location.href);
		if (editing) url.searchParams.set("edit", "1");
		else url.searchParams.delete("edit");
		window.history.replaceState(null, "", url);
	};

	const startEdit = () => {
		setForm(formFromServer(server));
		setFieldErrors({});
		setSubmitError(null);
		setShowSecret(false);
		clientIdDirtyRef.current = false;
		resetTest();
		setMode(true);
	};

	const cancelEdit = async () => {
		if (isDirty && !(await confirmDiscard())) return;
		setFieldErrors({});
		setSubmitError(null);
		resetTest();
		setMode(false);
	};

	const handleFormChange = (field: keyof EditFormValues, value: string) => {
		setForm((prev) => ({ ...prev, [field]: value }));
		if (field === "oauthClientId") clientIdDirtyRef.current = true;
		// Editing a field clears its error (rebuild without the key — no
		// dynamic access/delete, which static analysis flags as injection).
		setFieldErrors(
			(prev) =>
				Object.fromEntries(
					Object.entries(prev).filter(([key]) => key !== field),
				) as typeof fieldErrors,
		);
		// A prior test result no longer reflects the edited config.
		if (testStatus !== "idle") resetTest();
	};

	const handleTest = () => {
		// OAuth is per-user and interactive, so it's tested against the saved
		// server. An api_key edit with a blank field means "keep the stored
		// key", which likewise requires the saved config; everything else tests
		// the current form values without saving.
		const useSavedTest =
			!editing ||
			server.authType === "oauth2" ||
			(server.authType === "api_key" && !form.apiKey.trim());
		if (useSavedTest) {
			void runSavedTest(server);
		} else {
			void runCandidateTest({
				url: form.url,
				authType: server.authType,
				apiKey: form.apiKey,
			});
		}
	};

	const handleSave = async () => {
		const errors: typeof fieldErrors = {};
		if (!form.name.trim()) errors.name = "Name is required.";
		if (!form.url.trim()) errors.url = "Server address is required.";
		// Setting static OAuth credentials on a server without them requires
		// both fields — one alone would be silently dropped by the backend.
		if (server.authType === "oauth2" && !hasStoredSecret) {
			const id = form.oauthClientId.trim();
			const secret = form.oauthClientSecret.trim();
			if (id && !secret) {
				errors.oauthClientSecret =
					"Client secret is required when providing a Client ID.";
			} else if (secret && !id) {
				errors.oauthClientId =
					"Client ID is required when providing a client secret.";
			}
		}
		setFieldErrors(errors);
		if (Object.keys(errors).length > 0) return;

		setSubmitError(null);
		setIsSubmitting(true);
		try {
			const payload: MCPServerUpdate = {
				name: form.name,
				url: form.url,
				// Explicit null clears the stored value — undefined would be
				// dropped from the PATCH and silently keep the old one.
				description: form.description.trim() ? form.description : null,
				iconUrl: form.iconUrl.trim() ? form.iconUrl : null,
				// Credentials are sent only when the field was filled in; a blank
				// field keeps the stored secret untouched.
				apiKey:
					server.authType === "api_key" && form.apiKey ? form.apiKey : undefined,
				oauthClientId:
					server.authType === "oauth2" && form.oauthClientId
						? form.oauthClientId
						: undefined,
				oauthClientSecret:
					server.authType === "oauth2" && form.oauthClientSecret
						? form.oauthClientSecret
						: undefined,
			};
			const updated = await updateMcpServer(server.id, payload);
			setServer(updated);
			if (server.authType === "oauth2" && form.oauthClientSecret) {
				setHasStoredSecret(true);
				setSecretHint(null); // stale — the stored secret just changed
			}
			setMode(false);
		} catch (error: unknown) {
			if (error instanceof Object && "status" in error && error.status === 403) {
				setForbiddenOpen(true);
			} else {
				setSubmitError(getApiErrorMessage(error, "Failed to update MCP server."));
			}
		} finally {
			setIsSubmitting(false);
		}
	};

	const {
		guard: deleteGuard,
		clearGuard: clearDeleteGuard,
		requestDelete,
		confirmDetachAndDelete,
	} = useDeleteMcpServer({
		onDeleted: () => {
			router.push("/mcp-servers");
		},
		onError: (error) => {
			setSubmitError(getApiErrorMessage(error, "Failed to delete MCP server."));
			setIsSubmitting(false);
		},
		onForbidden: () => {
			setForbiddenOpen(true);
			setIsSubmitting(false);
		},
	});

	const handleDelete = async () => {
		setSubmitError(null);
		setIsSubmitting(true);
		await requestDelete(server);
		// Reset unless we navigated away — also covers the guard-dialog path,
		// where the delete continues from the dialog's own confirm.
		setIsSubmitting(false);
	};

	// Shared by the header ⋮ menu, the edit footer, and the connected-users
	// panel ("Reset all connections"). Returns true when the reset ran.
	const handleReset = async (): Promise<boolean> => {
		if (!(await confirmDialog({
				title: "Reset all connections?",
				description:
					"Every user's connection to this MCP server is revoked. They'll need to sign in again to use it.",
				confirmLabel: "Reset connections",
				destructive: true,
			}))) return false;
		setSubmitError(null);
		setIsResetting(true);
		try {
			await resetMcpServerConnections(server.id);
			return true;
		} catch (error: unknown) {
			if (error instanceof Object && "status" in error && error.status === 403) {
				setForbiddenOpen(true);
			} else {
				setSubmitError(
					getApiErrorMessage(error, "Failed to reset MCP server connections."),
				);
			}
			return false;
		} finally {
			setIsResetting(false);
		}
	};

	// Masked hint for the stored client secret: bullets for the hidden portion
	// plus the revealed suffix (when any), so the mask always spans the
	// secret's full length. Falls back to a generic mask without the hint.
	let secretMask: string | null = null;
	if (secretHint?.isSet) {
		const suffix = secretHint.last4 ?? "";
		const bulletCount = Math.max(0, (secretHint.length ?? 0) - suffix.length);
		secretMask = "•".repeat(bulletCount) + suffix || "••••••••";
	} else if (hasStoredSecret) {
		secretMask = "••••••••";
	}

	const isOauth = server.authType === "oauth2";
	const busy = isSubmitting || isResetting;
	const showsNotices = testStatus !== "idle" || Boolean(submitError);

	return (
		<DocumentPage
			scrollRef={scrollRef}
			titleRef={titleRef}
			parent={{ label: "MCP servers", href: "/mcp-servers" }}
			identity={
				<>
					<ServerIconTile
						iconUrl={editing ? form.iconUrl || null : server.iconUrl}
						name={server.name}
						size={32}
						className="size-6 rounded-lg shadow-none"
					/>
					<span>{(editing ? form.name : server.name) || "Untitled server"}</span>
				</>
			}
			actions={
				<>
					{/* Reading: Delete, Reset, Edit, Test connection. Editing: Cancel
					    and Save where Edit was; Test stays, it checks the draft. */}
					{!editing && isAdmin && (
						<>
							<RailAction
								disabled={busy}
								onClick={() => {
									void handleDelete();
								}}
							>
								<Trash2 className="size-[14px]" />
								Delete
							</RailAction>
							{isOauth && (
								<RailAction
									disabled={busy}
									title="Revokes all user connections — users will need to re-authenticate."
									onClick={() => {
										void handleReset();
									}}
								>
									<RotateCcw className="size-[14px]" />
									{isResetting ? "Resetting…" : "Reset connections"}
								</RailAction>
							)}
							<RailAction onClick={startEdit}>
								<Pencil className="size-[14px]" />
								Edit
							</RailAction>
						</>
					)}
					<RailAction
						primary={!editing}
						disabled={testStatus === "testing" || busy}
						onClick={handleTest}
					>
						<Plug className="size-[14px]" />
						{testStatus === "testing" ? "Testing…" : "Test connection"}
					</RailAction>
					{editing && isDirty && <RailUnsaved />}
					{editing && (
						<>
							<RailAction
								disabled={busy}
								onClick={() => {
									void cancelEdit();
								}}
							>
								<X className="size-[14px]" />
								Cancel
							</RailAction>
							<RailAction
								primary
								disabled={busy || !isDirty}
								onClick={() => {
									void handleSave();
								}}
							>
								<Check className="size-[14px]" />
								{isSubmitting ? "Saving…" : "Save"}
							</RailAction>
						</>
					)}
				</>
			}
		>
			<div className={DOCUMENT_COLUMN}>
				<DocumentIdentity
					figure={
						<ServerIconTile
							iconUrl={editing ? form.iconUrl || null : server.iconUrl}
							name={server.name}
							size={112}
						/>
					}
					name={editing ? form.name : server.name}
					description={editing ? form.description : (server.description ?? "")}
					titleRef={titleRef}
					fallbackName="Untitled server"
					onNameChange={
						editing
							? (name) => {
									handleFormChange("name", name);
								}
							: undefined
					}
					onDescriptionChange={
						editing
							? (description) => {
									handleFormChange("description", description);
								}
							: undefined
					}
					nameLabel="Server name"
					namePlaceholder="Server name"
					descriptionPlaceholder="Describe what this server provides"
					nameInputProps={{ maxLength: 255, "aria-invalid": !!fieldErrors.name }}
				>
					{fieldErrors.name && (
						<span className="text-[12.5px] text-destructive">{fieldErrors.name}</span>
					)}
					<div className="flex flex-wrap items-center gap-2">
						<AuthTypeBadge authType={server.authType} />
						{isOfficialIcon(server.iconUrl) && (
							<span className="inline-flex shrink-0 items-center rounded-full bg-neutral-bg px-2 py-[3px] text-xs font-medium text-subtle dark:bg-white/10 dark:text-panel-body">
								Official
							</span>
						)}
					</div>
				</DocumentIdentity>
			</div>

			<div className={cn(DOCUMENT_COLUMN, "flex shrink-0 flex-col gap-10")}>
				{showsNotices && (
					<div className="flex flex-col gap-2.5">
						<ConnectionTestBanner status={testStatus} message={testMessage} />
						{submitError && (
							<div className="rounded-[14px] bg-destructive/10 px-3.5 py-2.5 text-[13px] text-destructive">
								{submitError}
							</div>
						)}
					</div>
				)}

				<DocumentSection as="main" id="connection" title="Connection">
					<div className={SECTION_LIST}>
						<ConfigRow label="Server address" htmlFor="mcp-edit-url" error={fieldErrors.url}>
							{editing ? (
								<input
									id="mcp-edit-url"
									value={form.url}
									onChange={(e) => {
										handleFormChange("url", e.target.value);
									}}
									aria-invalid={!!fieldErrors.url}
									className={MONO_CONTROL}
								/>
							) : (
								<span className={MONO_VALUE}>{server.url}</span>
							)}
						</ConfigRow>
						<ConfigRow label="Icon URL" htmlFor="mcp-edit-icon">
							{editing ? (
								<input
									id="mcp-edit-icon"
									placeholder="https://…/icon.svg"
									value={form.iconUrl}
									onChange={(e) => {
										handleFormChange("iconUrl", e.target.value);
									}}
									className={MONO_CONTROL}
								/>
							) : server.iconUrl ? (
								<span className={MONO_VALUE}>{server.iconUrl}</span>
							) : (
								<span className={EMPTY_VALUE}>—</span>
							)}
						</ConfigRow>
					</div>
				</DocumentSection>

				<DocumentSection
					id="authentication"
					title="Authentication"
					aside={
						editing && (
							<span className="text-[12px] text-muted-foreground">
								Can&apos;t be changed after creation
							</span>
						)
					}
				>
					{editing && isOauth && (
						<p className="text-[13px] leading-[1.55] text-muted-foreground">
							{hasStoredSecret
								? "Client ID and secret are configured. Edit the Client ID as needed; leave the secret blank to keep it, or enter a new one to replace it."
								: "This server uses Dynamic Client Registration. Fill both fields to switch it to static credentials."}
						</p>
					)}
					<div className={SECTION_LIST}>
						<ConfigRow label="Method">
							<span className={VALUE}>{AUTH_TYPE_LABELS[server.authType]}</span>
						</ConfigRow>
						{server.authType === "api_key" && (
							<ConfigRow label="API key" htmlFor="mcp-edit-api-key">
								{editing ? (
									<input
										id="mcp-edit-api-key"
										type="password"
										placeholder="Leave blank to keep the current key"
										value={form.apiKey}
										onChange={(e) => {
											handleFormChange("apiKey", e.target.value);
										}}
										className={MONO_CONTROL}
									/>
								) : (
									<span className="inline-flex items-center gap-2.5">
										<span className={MASK}>••••••••</span>
										<span className="text-[12px] text-muted-foreground">write-only</span>
									</span>
								)}
							</ConfigRow>
						)}
						{isOauth && (
							<>
								<ConfigRow
									label="Client ID"
									htmlFor="mcp-edit-client-id"
									error={fieldErrors.oauthClientId}
								>
									{editing ? (
										<input
											id="mcp-edit-client-id"
											placeholder="Enter your OAuth client ID"
											value={form.oauthClientId}
											onChange={(e) => {
												handleFormChange("oauthClientId", e.target.value);
											}}
											aria-invalid={!!fieldErrors.oauthClientId}
											className={MONO_CONTROL}
										/>
									) : server.oauthClientId ? (
										<span className={MONO_VALUE}>{server.oauthClientId}</span>
									) : (
										<span className={EMPTY_VALUE}>Dynamic Client Registration</span>
									)}
								</ConfigRow>
								<ConfigRow
									label="Client secret"
									htmlFor="mcp-edit-client-secret"
									error={fieldErrors.oauthClientSecret}
								>
									{editing ? (
										<div className="relative">
											<input
												id="mcp-edit-client-secret"
												type={showSecret ? "text" : "password"}
												placeholder={secretMask ?? "Enter your OAuth client secret"}
												value={form.oauthClientSecret}
												onChange={(e) => {
													handleFormChange("oauthClientSecret", e.target.value);
												}}
												aria-invalid={!!fieldErrors.oauthClientSecret}
												className={cn(MONO_CONTROL, "pr-8")}
											/>
											<button
												type="button"
												onClick={() => {
													setShowSecret((v) => !v);
												}}
												aria-label={showSecret ? "Hide secret" : "Show secret"}
												className="absolute right-0 top-1/2 -translate-y-1/2 cursor-pointer p-1 text-muted-foreground transition-colors hover:text-foreground"
											>
												{showSecret ? (
													<EyeOff className="size-[15px]" />
												) : (
													<Eye className="size-[15px]" />
												)}
											</button>
										</div>
									) : secretMask ? (
										<span className="inline-flex items-center gap-2.5">
											<span className={MASK}>{secretMask}</span>
											<span className="text-[12px] text-muted-foreground">write-only</span>
										</span>
									) : (
										<span className={EMPTY_VALUE}>
											Not set — using Dynamic Client Registration
										</span>
									)}
								</ConfigRow>
							</>
						)}
					</div>
				</DocumentSection>

				<ConnectedUsersPanel
					serverId={server.id}
					authType={server.authType}
					isAdmin={isAdmin}
					onResetAll={handleReset}
				/>
			</div>

			<ForbiddenErrorDialog
				open={forbiddenOpen}
				onOpenChange={setForbiddenOpen}
				title="Insufficient privileges"
				message="You are not allowed to perform this action."
			/>
			<ResourceInUseDialog
				open={deleteGuard !== null}
				onOpenChange={(open) => {
					if (!open) clearDeleteGuard();
				}}
				resourceLabel="MCP server"
				resourceName={deleteGuard?.server.name ?? null}
				agents={deleteGuard?.agents ?? []}
				consequence="they lose its tools"
				onConfirm={confirmDetachAndDelete}
			/>
		</DocumentPage>
	);
}
