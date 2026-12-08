"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import { Box, Pencil, Plus, RefreshCw, Trash2 } from "lucide-react";
import { ListEmptyState } from "@/components/layout/list-toolbar";
import {
	ListCell,
	ListHeader,
	ListRow,
	ListRowActions,
	ListRowLead,
	ListRows,
	type ListColumn,
} from "@/components/layout/list-rows";
import { DropdownMenu } from "@/components/ui/dropdown-menu";
import ResourceInUseDialog from "@/components/resource-in-use-dialog";
import {
	SANDBOX_PROVIDER_ICONS,
	SANDBOX_PROVIDER_LABELS,
} from "@/lib/sandbox-providers";
import * as sandboxesApi from "@/lib/api/resources/sandboxes";
import type { BoundAgent } from "@/types/agents";
import type { Sandbox } from "@/types/sandboxes";
import SandboxDialog from "./sandbox-dialog";
import { confirmDialog } from "@/components/ui/confirm-dialog";
import {
	RoundFigure,
	SettingsAction,
	SettingsIntro,
	SettingsStatus,
} from "@/components/layout/settings-ui";

// Sandbox, Provider, the row's menu.
const SANDBOX_GRID =
	"grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-6 md:grid-cols-[minmax(0,1fr)_136px_32px]";

const SANDBOX_COLUMNS: ListColumn[] = [
	{ label: "Sandbox" },
	{ label: "Provider", wide: true },
	{},
];

interface WorkspaceSandboxesProps {
	onForbidden: () => void;
	/** Reports the registry size so the settings rail can show a count. */
	onCountChange?: (count: number) => void;
}

const isForbidden = (error: unknown): boolean =>
	error instanceof Object && "status" in error && error.status === 403;

export default function WorkspaceSandboxes({
	onForbidden,
	onCountChange,
}: WorkspaceSandboxesProps) {
	const [sandboxes, setSandboxes] = useState<Sandbox[]>([]);
	const [isLoading, setIsLoading] = useState(true);
	const [loadFailed, setLoadFailed] = useState(false);
	const [status, setStatus] = useState<{
		kind: "info" | "error";
		text: string;
	} | null>(null);
	const [dialogOpen, setDialogOpen] = useState(false);
	const [editing, setEditing] = useState<Sandbox | null>(null);
	const [deleteTarget, setDeleteTarget] = useState<{
		sandbox: Sandbox;
		agents: BoundAgent[];
	} | null>(null);
	const [pendingIds, setPendingIds] = useState<ReadonlySet<string>>(new Set());

	const onForbiddenRef = useRef(onForbidden);
	onForbiddenRef.current = onForbidden;
	const onCountChangeRef = useRef(onCountChange);
	onCountChangeRef.current = onCountChange;

	const [hasLoaded, setHasLoaded] = useState(false);

	const loadSandboxes = useCallback(async () => {
		setIsLoading(true);
		setLoadFailed(false);
		try {
			setSandboxes(await sandboxesApi.listSandboxes());
			setHasLoaded(true);
		} catch (error: unknown) {
			if (isForbidden(error)) {
				onForbiddenRef.current();
			}
			setLoadFailed(true);
		} finally {
			setIsLoading(false);
		}
	}, []);

	useEffect(() => {
		void loadSandboxes();
	}, [loadSandboxes]);

	// Report the rail count after commit — never from inside a state updater,
	// which React may re-invoke — and only once real data has loaded.
	useEffect(() => {
		if (hasLoaded) onCountChangeRef.current?.(sandboxes.length);
	}, [hasLoaded, sandboxes]);

	const setPending = (id: string, pending: boolean) => {
		setPendingIds((prev) => {
			const next = new Set(prev);
			if (pending) {
				next.add(id);
			} else {
				next.delete(id);
			}
			return next;
		});
	};

	const handleDelete = async (sandbox: Sandbox) => {
		setPending(sandbox.id, true);
		try {
			// A sandbox still enabled on agents can't be removed silently —
			// the dialog lists them and asks for an explicit detach + delete.
			const agents = await sandboxesApi.listSandboxAgents(sandbox.id);
			if (agents.length > 0) {
				setDeleteTarget({ sandbox, agents });
				return;
			}
			await confirmDialog({
				title: `Delete ${sandbox.name}?`,
				description: "No agent uses it. Its settings and secret are removed.",
				confirmLabel: "Delete sandbox",
				destructive: true,
				errorMessage: "Could not delete the sandbox.",
				onConfirm: async () => {
					try {
						await sandboxesApi.deleteSandbox(sandbox.id);
					} catch (error: unknown) {
						if (isForbidden(error)) {
							onForbiddenRef.current();
							return;
						}
						throw error;
					}
					setSandboxes((prev) => prev.filter((s) => s.id !== sandbox.id));
				},
			});
		} catch (error: unknown) {
			if (isForbidden(error)) {
				onForbiddenRef.current();
			} else {
				setStatus({ kind: "error", text: "Could not delete the sandbox." });
			}
		} finally {
			setPending(sandbox.id, false);
		}
	};

	const handleDetachAndDelete = async () => {
		if (!deleteTarget) return;
		const { sandbox } = deleteTarget;
		try {
			await sandboxesApi.deleteSandbox(sandbox.id, { detachAgents: true });
		} catch (error: unknown) {
			if (isForbidden(error)) {
				onForbiddenRef.current();
				return;
			}
			throw error; // the dialog shows its own banner
		}
		setSandboxes((prev) => prev.filter((s) => s.id !== sandbox.id));
	};

	const handleSaved = (saved: Sandbox) => {
		setStatus(null);
		setSandboxes((prev) =>
			prev.some((s) => s.id === saved.id)
				? prev.map((s) => (s.id === saved.id ? saved : s))
				: [...prev, saved],
		);
	};

	const openCreate = () => {
		setEditing(null);
		setDialogOpen(true);
	};

	const openEdit = (sandbox: Sandbox) => {
		setEditing(sandbox);
		setDialogOpen(true);
	};

	const body = () => {
		if (isLoading && !hasLoaded) return null;
		if (loadFailed) {
			return (
				<ListEmptyState
					icon={<Box className="size-[22px] text-[#4CA882]" />}
					title="Could not load the sandboxes"
					subtitle="The sandbox registry didn't load. Try again in a moment."
					action={{
						label: "Retry",
						icon: <RefreshCw className="size-[15px] text-[#4CA882]" />,
						onClick: () => {
							void loadSandboxes();
						},
					}}
				/>
			);
		}
		if (sandboxes.length === 0) {
			return (
				<ListEmptyState
					icon={<Box className="size-[22px] text-[#4CA882]" />}
					title="No sandboxes yet"
					subtitle="Add one to give agents code execution."
					action={{
						label: "Add sandbox",
						icon: <Plus className="size-[15px] text-[#4CA882]" />,
						onClick: openCreate,
					}}
				/>
			);
		}
		return (
			<>
				{/* Indented past the figure (40) and its gap (14), over the names. */}
				<ListHeader grid={SANDBOX_GRID} columns={SANDBOX_COLUMNS} indent={54} />
				<ListRows>
					{sandboxes.map((sandbox) => (
						<li key={sandbox.id}>
							<ListRow
								grid={SANDBOX_GRID}
								label={`Edit ${sandbox.name}`}
								onOpen={() => {
									openEdit(sandbox);
								}}
							>
								<ListRowLead
									figure={
										<RoundFigure>
											<Image
												unoptimized
												width={18}
												height={18}
												src={SANDBOX_PROVIDER_ICONS[sandbox.provider]}
												alt=""
												className="rounded-[3px] object-contain"
											/>
										</RoundFigure>
									}
									title={sandbox.name}
									subtitle={sandbox.url}
								/>
								<ListCell>{SANDBOX_PROVIDER_LABELS[sandbox.provider]}</ListCell>
								<ListRowActions>
									<DropdownMenu
										items={[
											{
												label: "Edit",
												icon: <Pencil />,
												onClick: () => {
													openEdit(sandbox);
												},
											},
											{ separator: true as const },
											{
												label: pendingIds.has(sandbox.id)
													? "Deleting…"
													: "Delete sandbox",
												icon: <Trash2 />,
												destructive: true,
												onClick: () => {
													if (!pendingIds.has(sandbox.id)) {
														void handleDelete(sandbox);
													}
												},
											},
										]}
									/>
								</ListRowActions>
							</ListRow>
						</li>
					))}
				</ListRows>
			</>
		);
	};

	return (
		<>
			<SandboxDialog
				open={dialogOpen}
				onOpenChange={setDialogOpen}
				sandbox={editing}
				onSaved={handleSaved}
			/>
			<ResourceInUseDialog
				open={deleteTarget !== null}
				onOpenChange={(open) => {
					if (!open) setDeleteTarget(null);
				}}
				resourceLabel="Sandbox"
				resourceName={deleteTarget?.sandbox.name ?? null}
				agents={deleteTarget?.agents ?? []}
				consequence="they lose code execution"
				onConfirm={handleDetachAndDelete}
			/>

			<SettingsIntro
				action={
					sandboxes.length > 0 ? (
						<SettingsAction onClick={openCreate}>
							<Plus />
							Add sandbox
						</SettingsAction>
					) : undefined
				}
			>
				Execution backends where agents run code. Register OpenSandbox VMs,
				Cloud Run gateways or Daytona workspaces, then attach one to an agent.
			</SettingsIntro>
			<SettingsStatus status={status} />
			{body()}
		</>
	);
}
