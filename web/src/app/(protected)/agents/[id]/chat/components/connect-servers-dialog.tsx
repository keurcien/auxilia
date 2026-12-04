"use client";

import { useState, useCallback, useEffect, useRef } from "react";
import Image from "next/image";
import { Modal, ModalAction, ModalList, ModalRow } from "@/components/ui/modal";
import * as mcpServersApi from "@/lib/api/resources/mcp-servers";
import { MCPServer } from "@/types/mcp-servers";
import { CheckCircle2Icon, LoaderIcon } from "lucide-react";
import { getApiErrorMessage } from "@/lib/api/errors";

interface ConnectServersDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	disconnectedServers: MCPServer[];
	onAllConnected: () => void;
}

export function ConnectServersDialog({
	open,
	onOpenChange,
	disconnectedServers,
	onAllConnected,
}: ConnectServersDialogProps) {
	const [connectedIds, setConnectedIds] = useState<Set<string>>(new Set());
	const [connectingId, setConnectingId] = useState<string | null>(null);
	const [error, setError] = useState<string | null>(null);
	const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
	const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

	const remainingServers = disconnectedServers.filter(
		(s) => !connectedIds.has(s.id),
	);

	// When all servers are connected, notify parent and close
	useEffect(() => {
		if (
			open &&
			disconnectedServers.length > 0 &&
			remainingServers.length === 0
		) {
			onAllConnected();
			onOpenChange(false);
		}
	}, [
		remainingServers.length,
		disconnectedServers.length,
		open,
		onAllConnected,
		onOpenChange,
	]);

	// Cleanup on unmount or close
	useEffect(() => {
		if (!open) {
			if (pollRef.current) clearInterval(pollRef.current);
			if (timeoutRef.current) clearTimeout(timeoutRef.current);
			// Resetting on close is intentional and safe here.
			// eslint-disable-next-line react-hooks/set-state-in-effect
			setConnectingId(null);
		}
	}, [open]);

	const handleConnect = useCallback(async (server: MCPServer) => {
		setConnectingId(server.id);
		setError(null);

		try {
			// list-tools answers with the tools, or with the URL the user must
			// open first — both are 200s (a discriminated union on `status`).
			const result = await mcpServersApi.listMcpServerTools(server.id);

			if (result.status === "ok") {
				setConnectedIds((prev) => new Set(prev).add(server.id));
				setConnectingId(null);
			} else {
				const popup = window.open(
					result.authUrl,
					"_blank",
					"width=600,height=700",
				);
				if (!popup) {
					// Popup blocked: tell the user instead of silently timing out.
					console.error("Popup blocked for", server.name);
					setError(
						`Your browser blocked the sign-in window for ${server.name}. Allow pop-ups for this site, then try again.`,
					);
					setConnectingId(null);
					return;
				}

				// Poll is-connected until connected
				const poll = async () => {
					try {
						if (await mcpServersApi.isMcpServerConnected(server.id)) {
							if (pollRef.current) clearInterval(pollRef.current);
							if (timeoutRef.current) clearTimeout(timeoutRef.current);

							setConnectedIds((prev) => new Set(prev).add(server.id));
							setConnectingId(null);

							if (popup && !popup.closed) {
								popup.close();
							}
						}
					} catch {
						// continue polling
					}
				};
				pollRef.current = setInterval(() => {
					void poll();
				}, 2000);

				// Timeout after 60s
				timeoutRef.current = setTimeout(() => {
					if (pollRef.current) clearInterval(pollRef.current);
					setError(`Still waiting for ${server.name}. Finish signing in, then try again.`);
					setConnectingId(null);
				}, 60000);
			}
		} catch (error: unknown) {
			// Only a real failure lands here now — needing authorization is a
			// 200 with `status: "auth_required"`, handled above.
			console.error("Failed to connect:", error);
			setError(getApiErrorMessage(error, `Could not connect to ${server.name}.`));
			setConnectingId(null);
		}
	}, []);

	const currentServer =
		remainingServers.length > 0 ? remainingServers[0] : null;

	return (
		<Modal
			open={open}
			onOpenChange={onOpenChange}
			size="sm"
			title="Authentication required"
			description={
				<>
					To use this agent, you need to authenticate with{" "}
					{disconnectedServers.length === 1
						? disconnectedServers[0].name
						: `${disconnectedServers.length} services`}
					.
				</>
			}
			error={error}
			actions={
				currentServer && (
					<ModalAction
						variant="primary"
						onClick={() => {
							void handleConnect(currentServer);
						}}
						disabled={connectingId !== null}
					>
						{connectingId === currentServer.id ? (
							<>
								<LoaderIcon className="animate-spin" />
								Waiting for authentication…
							</>
						) : (
							<>Authenticate with {currentServer.name}</>
						)}
					</ModalAction>
				)
			}
		>
			<ModalList>
				{disconnectedServers.map((server) => {
					const isConnected = connectedIds.has(server.id);
					const isCurrent = currentServer?.id === server.id && !isConnected;
					return (
						<ModalRow
							key={server.id}
							figure={
								<span className="flex size-9 items-center justify-center rounded-full bg-raised shadow-pill">
									<Image
										unoptimized
										width={18}
										height={18}
										src={
											server.iconUrl ??
											"https://pub-7a6e8912b3c448b8a8bfa47a0363f7bc.r2.dev/assets/icons/mcp.png"
										}
										alt={server.name}
										className="rounded-[3px] object-contain"
									/>
								</span>
							}
							title={server.name}
							subtitle={isConnected ? "Connected" : isCurrent ? "Current" : undefined}
							trailing={
								isConnected ? (
									<CheckCircle2Icon className="text-success" />
								) : undefined
							}
						/>
					);
				})}
			</ModalList>
		</Modal>
	);
}
