"use client";

import { useState } from "react";
import { Modal, ModalAction, ModalField, ModalInput } from "@/components/ui/modal";
import * as authApi from "@/lib/api/resources/auth";
import { getApiErrorMessage } from "@/lib/api/errors";
import type { PersonalAccessToken } from "@/types/auth";

export type { PersonalAccessToken };

interface CreateTokenDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	/** Fires once on success with the one-time plaintext — the page shows the
	 * reveal banner (design 18a); the dialog closes immediately. */
	onTokenCreated?: (token: PersonalAccessToken, plaintext: string) => void;
}

export default function CreateTokenDialog({
	open,
	onOpenChange,
	onTokenCreated,
}: CreateTokenDialogProps) {
	const [name, setName] = useState("");
	const [isLoading, setIsLoading] = useState(false);
	const [error, setError] = useState<string | null>(null);

	const handleSubmit = async () => {
		setError(null);
		setIsLoading(true);

		try {
			const { token, ...created } = await authApi.createToken(name);
			onTokenCreated?.(created, token);
			handleClose(false);
		} catch (err: unknown) {
			setError(getApiErrorMessage(err, "An error occurred"));
		} finally {
			setIsLoading(false);
		}
	};

	const handleClose = (isOpen: boolean) => {
		if (!isOpen) {
			setName("");
			setError(null);
		}
		onOpenChange(isOpen);
	};

	return (
		<Modal
			open={open}
			onOpenChange={handleClose}
			title="Generate a token"
			description="The token acts as you. You'll see it once — store it in the service that needs it."
			error={error}
			busy={isLoading}
			onSubmit={() => {
				void handleSubmit();
			}}
			actions={
				<>
					<ModalAction
						variant="cancel"
						onClick={() => {
							handleClose(false);
						}}
					>
						Cancel
					</ModalAction>
					<ModalAction variant="primary" type="submit" disabled={isLoading || !name.trim()}>
						{isLoading ? "Creating…" : "Create token"}
					</ModalAction>
				</>
			}
		>
			<ModalField label="Name" htmlFor="token-name">
				<ModalInput
					id="token-name"
					type="text"
					autoFocus
					placeholder="e.g. n8n integration"
					value={name}
					onChange={(e) => {
						setName(e.target.value);
					}}
					required
				/>
			</ModalField>
		</Modal>
	);
}
