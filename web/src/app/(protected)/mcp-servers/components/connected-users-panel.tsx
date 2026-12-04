"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import * as mcpServersApi from "@/lib/api/resources/mcp-servers";
import { getApiErrorMessage } from "@/lib/api/errors";
import { UserAvatar } from "@/components/ui/user-avatar";
import { MCPAuthType, MCPServerConnection } from "@/types/mcp-servers";
import { confirmDialog } from "@/components/ui/confirm-dialog";
import {
	DocumentSection,
	SECTION_LIST,
	SectionEmpty,
} from "@/components/editor/document-section";

function StatusBadge({ status }: { status: MCPServerConnection["status"] }) {
	const active = status === "active";
	return (
		<span
			title={
				active
					? undefined
					: "Token expired — runs using this connection will fail until the user re-authenticates."
			}
			className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2 py-[3px] text-xs font-medium ${
				active
					? "bg-success-bg text-success dark:bg-emerald-950 dark:text-emerald-300"
					: "bg-warning-bg text-warning dark:bg-amber-950 dark:text-amber-300"
			}`}
		>
			<span
				className={`size-[5px] rounded-full ${active ? "bg-success" : "bg-warning"}`}
			/>
			{active ? "ACTIVE" : "EXPIRED"}
		</span>
	);
}

/** What the section says for a non-OAuth server: nothing per-user to manage. */
function credentialNote(authType: Exclude<MCPAuthType, "oauth2">): string {
	return authType === "api_key"
		? "Everyone uses the single API key configured on this server — there are no per-user connections to manage."
		: "This server requires no credentials — there are no per-user connections to manage.";
}

const ROW = "flex items-center gap-3 py-3";
const ROW_NAME = "block truncate text-sm font-semibold text-foreground";
const ROW_META = "mt-0.5 block truncate text-xs text-muted-foreground";

interface ConnectedUsersPanelProps {
	serverId: string;
	authType: MCPAuthType;
	isAdmin: boolean;
	/** Confirms + calls the reset endpoint; resolves true when it ran. */
	onResetAll: () => Promise<boolean>;
}

/**
 * The server page's Connected users section (OAuth servers): every user
 * holding a stored token, with status and a per-user Revoke. Admin-only —
 * the backend endpoints are admin-gated.
 */
export function ConnectedUsersPanel({
	serverId,
	authType,
	isAdmin,
	onResetAll,
}: ConnectedUsersPanelProps) {
	const [connections, setConnections] = useState<MCPServerConnection[]>([]);
	const [isLoading, setIsLoading] = useState(true);
	const [error, setError] = useState<string | null>(null);
	const [revokingId, setRevokingId] = useState<string | null>(null);
	const canView = authType === "oauth2" && isAdmin;

	const fetchConnections = useCallback(async () => {
		try {
			setConnections(await mcpServersApi.listMcpServerConnections(serverId));
			setError(null);
		} catch (err) {
			setError(getApiErrorMessage(err, "Failed to load connections."));
		} finally {
			setIsLoading(false);
		}
	}, [serverId]);

	useEffect(() => {
		if (!canView) return;
		void fetchConnections();
	}, [canView, fetchConnections]);

	if (authType !== "oauth2") {
		return (
			<DocumentSection id="connections" title="Connected users">
				<SectionEmpty>{credentialNote(authType)}</SectionEmpty>
			</DocumentSection>
		);
	}

	if (!isAdmin) {
		return (
			<DocumentSection id="connections" title="Connected users">
				<SectionEmpty>
					Only workspace admins can view and manage user connections.
				</SectionEmpty>
			</DocumentSection>
		);
	}

	const handleResetAll = async () => {
		if (await onResetAll()) {
			await fetchConnections();
		}
	};

	const handleRevoke = async (connection: MCPServerConnection) => {
		const who = connection.name || connection.email || "this user";
		if (
			!(await confirmDialog({
				title: `Revoke ${who}'s connection?`,
				description: "They'll need to sign in again to use this server.",
				confirmLabel: "Revoke",
				destructive: true,
			}))
		)
			return;
		setRevokingId(connection.userId);
		try {
			await mcpServersApi.deleteMcpServerConnection(serverId, connection.userId);
			setConnections((prev) =>
				prev.filter((c) => c.userId !== connection.userId),
			);
			setError(null);
		} catch (err) {
			setError(getApiErrorMessage(err, "Failed to revoke the connection."));
		} finally {
			setRevokingId(null);
		}
	};

	let body: ReactNode;
	if (isLoading) {
		body = <SectionEmpty>Loading connections…</SectionEmpty>;
	} else if (error && connections.length === 0) {
		// A failed load must not masquerade as "no one is connected".
		body = (
			<button
				type="button"
				onClick={() => {
					setIsLoading(true);
					void fetchConnections();
				}}
				className="cursor-pointer self-start text-[13px] font-semibold text-petrol hover:underline dark:text-panel-terminal"
			>
				Retry loading connections
			</button>
		);
	} else if (connections.length === 0) {
		body = <SectionEmpty>No one is connected to this server yet.</SectionEmpty>;
	} else {
		body = (
			<div className={SECTION_LIST}>
				{connections.map((connection) => (
					<div key={connection.userId} className={ROW}>
						<UserAvatar
							name={connection.name}
							pictureUrl={connection.pictureUrl}
							className="size-[26px] shrink-0"
							fallbackClassName="bg-primary text-[10px] text-primary-foreground dark:bg-primary"
						/>
						<span className="min-w-0 flex-1">
							<span className={ROW_NAME}>{connection.name || "Unknown user"}</span>
							<span className={`${ROW_META} tabular-nums`}>
								{connection.email || connection.userId}
							</span>
						</span>
						<StatusBadge status={connection.status} />
						<button
							type="button"
							disabled={revokingId === connection.userId}
							onClick={() => {
								void handleRevoke(connection);
							}}
							className="cursor-pointer text-[13px] font-medium text-muted-foreground underline-offset-[5px] transition-colors hover:text-destructive hover:underline disabled:cursor-default disabled:opacity-50"
						>
							{revokingId === connection.userId ? "Revoking…" : "Revoke"}
						</button>
					</div>
				))}
			</div>
		);
	}

	return (
		<DocumentSection
			id="connections"
			title="Connected users"
			count={isLoading || (error && connections.length === 0) ? undefined : connections.length}
			aside={
				connections.length > 0 && (
					<button
						type="button"
						title="Revokes all user connections — users will need to re-authenticate."
						onClick={() => {
							void handleResetAll();
						}}
						className="-mr-2 flex min-h-8 shrink-0 cursor-pointer items-center rounded-full px-2.5 text-[12.5px] font-semibold text-destructive transition-colors hover:bg-destructive/10"
					>
						Reset all connections
					</button>
				)
			}
		>
			{error && connections.length > 0 && (
				<div className="rounded-[14px] bg-destructive/10 px-3.5 py-2.5 text-[13px] text-destructive">
					{error}
				</div>
			)}
			{body}
		</DocumentSection>
	);
}
