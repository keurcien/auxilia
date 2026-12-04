"use client";

import { useEffect, useState } from "react";
import { Modal, ModalAction, ModalField, ModalInput } from "@/components/ui/modal";
import { getApiErrorMessage } from "@/lib/api/errors";
import * as threadsApi from "@/lib/api/resources/threads";
import { useThreadsStore } from "@/stores/threads-store";
import { Thread } from "@/types/threads";

interface RenameThreadDialogProps {
	thread: Thread | null;
	onOpenChange: (open: boolean) => void;
}

export function RenameThreadDialog({
	thread,
	onOpenChange,
}: RenameThreadDialogProps) {
	const { renameThread } = useThreadsStore();
	const [title, setTitle] = useState("");
	const [isSubmitting, setIsSubmitting] = useState(false);
	const [error, setError] = useState<string | null>(null);

	useEffect(() => {
		setTitle(thread?.firstMessageContent ?? "");
		setError(null);
	}, [thread]);

	const handleSubmit = async () => {
		if (!thread) return;
		const trimmed = title.trim();
		if (!trimmed || trimmed === thread.firstMessageContent) {
			onOpenChange(false);
			return;
		}
		setIsSubmitting(true);
		try {
			await threadsApi.renameThread(thread.id, trimmed);
			renameThread(thread.id, trimmed);
			onOpenChange(false);
		} catch (error) {
			console.error("Error renaming thread: ", error);
			setError(getApiErrorMessage(error, "Could not rename the thread."));
		} finally {
			setIsSubmitting(false);
		}
	};

	return (
		<Modal
			open={thread !== null}
			onOpenChange={onOpenChange}
			title="Rename thread"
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
					<ModalAction variant="primary" type="submit" disabled={isSubmitting || !title.trim()}>
						{isSubmitting ? "Saving…" : "Save"}
					</ModalAction>
				</>
			}
		>
			<ModalField label="Title" htmlFor="thread-title">
				<ModalInput
					id="thread-title"
					type="text"
					autoFocus
					placeholder="Thread title"
					value={title}
					onChange={(e) => {
						setTitle(e.target.value);
					}}
				/>
			</ModalField>
		</Modal>
	);
}
