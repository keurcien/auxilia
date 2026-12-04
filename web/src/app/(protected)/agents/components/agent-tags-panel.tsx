"use client";

import { useEffect, useState } from "react";
import { Check, MoreVertical, Pencil, Plus, Trash2 } from "lucide-react";
import * as agentsApi from "@/lib/api/resources/agents";
import { getApiErrorMessage } from "@/lib/api/errors";
import { DropdownMenu } from "@/components/ui/dropdown-menu";
import { confirmDialog } from "@/components/ui/confirm-dialog";
import { ModalAction, ModalError, ModalList } from "@/components/ui/modal";
import { cn } from "@/lib/utils";
import { useAgentsStore } from "@/stores/agents-store";
import { useUserStore } from "@/stores/user-store";
import type { AgentTag } from "@/types/agents";
import NewTagDialog from "./new-tag-dialog";

interface AgentTagsPanelProps {
	/** The draft's tag; the page's Save writes it. */
	value: AgentTag | null;
	onChange: (tag: AgentTag | null) => void;
	/** Called after a tag row is clicked (not on rename/delete), to close. */
	onPicked?: () => void;
}

const byName = (a: AgentTag, b: AgentTag) => a.name.localeCompare(b.name);

/**
 * Pick which gallery section the agent appears under. The choice is part of
 * the edit draft (saved by the page's Save, dropped by Cancel); managing the
 * shared tag vocabulary is workspace-admin only and applies at once.
 */
export default function AgentTagsPanel({ value, onChange, onPicked }: AgentTagsPanelProps) {
	const applyTagUpdate = useAgentsStore((state) => state.applyTagUpdate);
	const applyTagRemoval = useAgentsStore((state) => state.applyTagRemoval);
	const user = useUserStore((state) => state.user);
	const isWorkspaceAdmin = user?.role === "admin";

	const [tags, setTags] = useState<AgentTag[]>([]);
	const [error, setError] = useState<string | null>(null);
	const [tagDialogOpen, setTagDialogOpen] = useState(false);
	const [editingTag, setEditingTag] = useState<AgentTag | null>(null);
	const selectedTagId = value?.id ?? null;

	useEffect(() => {
		agentsApi
			.listTags()
			.then((loaded) => {
				setTags(loaded);
			})
			.catch((err: unknown) => {
				setError(getApiErrorMessage(err, "Failed to load tags"));
			});
	}, []);

	const openCreateTag = () => {
		setEditingTag(null);
		setTagDialogOpen(true);
	};

	const openEditTag = (tag: AgentTag) => {
		setEditingTag(tag);
		setTagDialogOpen(true);
	};

	const handleTagCreated = (tag: AgentTag) => {
		setTags((prev) => [...prev, tag].sort(byName));
	};

	const handleTagUpdated = (updated: AgentTag) => {
		setTags((prev) =>
			prev.map((t) => (t.id === updated.id ? updated : t)).sort(byName),
		);
		// Renaming affects every agent carrying this tag, not just the open one.
		applyTagUpdate({ id: updated.id, name: updated.name });
		if (updated.id === selectedTagId) onChange(updated);
	};

	const handleDeleteTag = async (tag: AgentTag) => {
		setError(null);
		await confirmDialog({
			title: `Delete the "${tag.name}" tag?`,
			description: "Agents with this tag become untagged.",
			confirmLabel: "Delete tag",
			destructive: true,
			errorMessage: "Failed to delete the tag.",
			onConfirm: async () => {
				await agentsApi.deleteTag(tag.id);
				setTags((prev) => prev.filter((t) => t.id !== tag.id));
				// The backend FK is ON DELETE SET NULL — mirror it for every agent
				// that carried the tag, not just the open one.
				applyTagRemoval(tag.id);
				if (selectedTagId === tag.id) onChange(null);
			},
		});
	};

	return (
		<div className="flex flex-col gap-3">
			{error && <ModalError>{error}</ModalError>}

			{tags.length === 0 ? (
				<p className="py-2 text-[14px] text-muted-foreground">
					{isWorkspaceAdmin
						? "No tags yet. Create one to group agents."
						: "No tags yet. Ask a workspace admin to create some."}
				</p>
			) : (
				<ModalList>
					{tags.map((tag) => {
						const selected = selectedTagId === tag.id;
						return (
							<li key={tag.id} className="group flex items-center gap-3">
								<button
									type="button"
									aria-pressed={selected}
									onClick={() => {
										// Clicking the selected tag again clears it.
										onChange(selected ? null : tag);
										onPicked?.();
									}}
									className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 py-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-petrol/40"
								>
									<span
										className={cn(
											"flex-1 truncate text-[15px] font-semibold tracking-[-0.01em] transition-colors group-hover:text-petrol dark:group-hover:text-panel-terminal",
											selected ? "text-petrol dark:text-panel-terminal" : "text-foreground",
										)}
									>
										{tag.name}
									</span>
									{selected && (
										<Check className="size-4 shrink-0 text-petrol dark:text-panel-terminal" strokeWidth={2.5} />
									)}
								</button>
								{isWorkspaceAdmin && (
									<DropdownMenu
										trigger={
											<button
												aria-label={`Manage ${tag.name}`}
												className="flex size-7 cursor-pointer items-center justify-center rounded-full text-meta transition-all hover:bg-hover md:opacity-0 md:group-hover:opacity-100 md:focus-visible:opacity-100 data-[state=open]:opacity-100 dark:text-panel-dim dark:hover:bg-white/10"
											>
												<MoreVertical className="size-4" />
											</button>
										}
										items={[
											{
												label: "Rename",
												icon: <Pencil />,
												onClick: () => {
													openEditTag(tag);
												},
											},
											{
												label: "Delete",
												icon: <Trash2 />,
												destructive: true,
												onClick: () => {
													void handleDeleteTag(tag);
												},
											},
										]}
									/>
								)}
							</li>
						);
					})}
				</ModalList>
			)}

			{isWorkspaceAdmin && (
				<div>
					<ModalAction variant="primary" onClick={openCreateTag}>
						<Plus />
						New tag
					</ModalAction>
				</div>
			)}

			<NewTagDialog
				open={tagDialogOpen}
				onOpenChange={setTagDialogOpen}
				tag={editingTag}
				onTagCreated={handleTagCreated}
				onTagUpdated={handleTagUpdated}
			/>
		</div>
	);
}
