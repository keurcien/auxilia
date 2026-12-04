"use client";

import { MessageDialog } from "@/components/ui/confirm-dialog";

interface ForbiddenErrorDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	title: string;
	message: string;
}

export default function ForbiddenErrorDialog({
	open,
	onOpenChange,
	title,
	message,
}: ForbiddenErrorDialogProps) {
	return (
		<MessageDialog
			open={open}
			onOpenChange={onOpenChange}
			title={title}
			description={message}
			closeLabel="Close"
		/>
	);
}
