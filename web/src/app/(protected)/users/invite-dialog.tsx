"use client";

import { useState } from "react";
import { Copy, Check } from "lucide-react";
import {
	Modal,
	ModalAction,
	ModalField,
	ModalInput,
	ModalSelect,
} from "@/components/ui/modal";
import * as invitesApi from "@/lib/api/resources/invites";
import { getApiErrorMessage } from "@/lib/api/errors";
import type { Invite, Team, WorkspaceRole as Role } from "@/types/users";

interface InviteDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	teams: Team[];
	onInviteCreated?: (invite: Invite) => void;
}

export default function InviteDialog({
	open,
	onOpenChange,
	teams,
	onInviteCreated,
}: InviteDialogProps) {
	const [email, setEmail] = useState("");
	const [role, setRole] = useState<Role>("member");
	const [teamId, setTeamId] = useState("");
	const [isLoading, setIsLoading] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [inviteUrl, setInviteUrl] = useState<string | null>(null);
	const [copied, setCopied] = useState(false);

	const handleSubmit = async () => {
		setError(null);
		setIsLoading(true);

		try {
			const invite = await invitesApi.createInvite({
				email,
				role,
				teamId: teamId || null,
			});
			setInviteUrl(invite.inviteUrl);
			onInviteCreated?.(invite);
		} catch (err: unknown) {
			setError(getApiErrorMessage(err, "An error occurred"));
		} finally {
			setIsLoading(false);
		}
	};

	const handleCopy = async () => {
		if (!inviteUrl) return;
		await navigator.clipboard.writeText(inviteUrl);
		setCopied(true);
		setTimeout(() => { setCopied(false); }, 2000);
	};

	const handleClose = () => {
		setEmail("");
		setRole("member");
		setTeamId("");
		setError(null);
		setInviteUrl(null);
		setCopied(false);
		onOpenChange(false);
	};

	return (
		<Modal
			open={open}
			onOpenChange={(next) => {
				if (!next) handleClose();
			}}
			title="Invite a member"
			description={
				inviteUrl ? (
					<>
						Share this link with <span className="font-medium text-foreground">{email}</span>{" "}
						to invite them to the workspace.
					</>
				) : (
					"They join with the role and team you pick here."
				)
			}
			error={error}
			busy={isLoading}
			onSubmit={
				inviteUrl
					? undefined
					: () => {
							void handleSubmit();
						}
			}
			actions={
				inviteUrl ? (
					<ModalAction variant="primary" onClick={handleClose}>
						Done
					</ModalAction>
				) : (
					<>
						<ModalAction variant="cancel" onClick={handleClose}>
							Cancel
						</ModalAction>
						<ModalAction variant="primary" type="submit" disabled={isLoading || !email.trim()}>
							{isLoading ? "Creating invite…" : "Create invite"}
						</ModalAction>
					</>
				)
			}
		>
			{inviteUrl ? (
				<ModalField label="Invite link" htmlFor="invite-url">
					<div className="flex items-center gap-4">
						<ModalInput
							id="invite-url"
							readOnly
							value={inviteUrl}
							onFocus={(e) => {
								e.currentTarget.select();
							}}
							className="truncate text-[14px]"
						/>
						<ModalAction
							variant={copied ? "default" : "primary"}
							onClick={() => {
								void handleCopy();
							}}
						>
							{copied ? <Check /> : <Copy />}
							{copied ? "Copied" : "Copy"}
						</ModalAction>
					</div>
				</ModalField>
			) : (
				<>
					<ModalField label="Email" htmlFor="invite-email">
						<ModalInput
							id="invite-email"
							type="email"
							autoFocus
							placeholder="colleague@example.com"
							value={email}
							onChange={(e) => {
								setEmail(e.target.value);
							}}
							required
						/>
					</ModalField>
					<div className="grid grid-cols-2 gap-5">
						<ModalField label="Role">
							<ModalSelect<Role>
								aria-label="Role"
								value={role}
								onChange={setRole}
								options={[
									{ value: "member", label: "Member" },
									{ value: "editor", label: "Editor" },
									{ value: "admin", label: "Admin" },
								]}
							/>
						</ModalField>
						<ModalField label="Team" optional>
							<ModalSelect
								aria-label="Team"
								value={teamId}
								onChange={setTeamId}
								options={[
									{ value: "", label: "No team" },
									...teams.map((t) => ({ value: t.id, label: t.name })),
								]}
							/>
						</ModalField>
					</div>
				</>
			)}
		</Modal>
	);
}
