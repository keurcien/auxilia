"use client";

import type { ReactNode } from "react";
import { Plus } from "lucide-react";
import { ModalRow, SearchModal } from "@/components/ui/modal";

/* The agent page's "Add …" dialogs (skill, subagent, people, tool) are the
 * shared SearchModal; a row adds on click and ends with a Plus. */

export { SearchModal as AddDialog };

/** One candidate: figure, name, a line under it; the whole row adds it. */
export function AddDialogRow({
	figure,
	title,
	meta,
	subtitle,
	note,
	onAdd,
	disabledReason,
}: {
	figure: ReactNode;
	title: string;
	/** Quiet words after the name, e.g. a requirement chip. */
	meta?: ReactNode;
	subtitle?: ReactNode;
	/** A warning line under the subtitle. */
	note?: ReactNode;
	onAdd: () => void;
	/** Set when it can't be added: shown instead of the subtitle, row greyed. */
	disabledReason?: string;
}) {
	const disabled = Boolean(disabledReason);
	return (
		<ModalRow
			figure={figure}
			title={title}
			meta={meta}
			subtitle={disabledReason ?? subtitle}
			note={disabled ? undefined : note}
			disabled={disabled}
			onClick={onAdd}
			aria-label={`Add ${title}`}
			trailing={disabled ? undefined : <Plus aria-hidden="true" />}
		/>
	);
}
