"use client";

import { useEffect, useState } from "react";
import { Modal, ModalAction, ModalField, ModalInput } from "@/components/ui/modal";
import * as agentsApi from "@/lib/api/resources/agents";
import { getApiErrorMessage } from "@/lib/api/errors";
import { AgentTag } from "@/types/agents";

interface NewTagDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	tag?: AgentTag | null;
	onTagCreated?: (tag: AgentTag) => void;
	onTagUpdated?: (tag: AgentTag) => void;
}

export default function NewTagDialog({
	open,
	onOpenChange,
	tag,
	onTagCreated,
	onTagUpdated,
}: NewTagDialogProps) {
	const isEdit = !!tag;
	const [name, setName] = useState("");
	const [isSubmitting, setIsSubmitting] = useState(false);
	const [error, setError] = useState<string | null>(null);

	useEffect(() => {
		if (open) {
			setName(tag?.name ?? "");
			setError(null);
			setIsSubmitting(false);
		}
	}, [open, tag]);

	const handleSubmit = async () => {
		const trimmed = name.trim();
		if (!trimmed) return;
		setError(null);
		setIsSubmitting(true);
		try {
			if (tag) {
				onTagUpdated?.(await agentsApi.renameTag(tag.id, trimmed));
			} else {
				onTagCreated?.(await agentsApi.createTag(trimmed));
			}
			onOpenChange(false);
		} catch (err: unknown) {
			setError(getApiErrorMessage(err, "An error occurred"));
		} finally {
			setIsSubmitting(false);
		}
	};

	return (
		<Modal
			open={open}
			onOpenChange={onOpenChange}
			title={isEdit ? "Edit tag" : "New tag"}
			description="Group agents under a section in the gallery."
			error={error}
			busy={isSubmitting}
			onSubmit={() => {
				void handleSubmit();
			}}
			actions={
				<>
					<ModalAction
						variant="cancel"
						onClick={() => {
							onOpenChange(false);
						}}
					>
						Cancel
					</ModalAction>
					<ModalAction variant="primary" type="submit" disabled={isSubmitting || !name.trim()}>
						{isSubmitting ? "Saving…" : isEdit ? "Save" : "Create tag"}
					</ModalAction>
				</>
			}
		>
			<ModalField label="Name" htmlFor="tag-name">
				<ModalInput
					id="tag-name"
					type="text"
					autoFocus
					placeholder="e.g. Productivity"
					value={name}
					onChange={(e) => {
						setName(e.target.value);
					}}
				/>
			</ModalField>
		</Modal>
	);
}
