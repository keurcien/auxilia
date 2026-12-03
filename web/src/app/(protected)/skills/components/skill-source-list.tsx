"use client";

import { useMemo, useState } from "react";
import { GitBranch, Plus, RefreshCw, Search, Unplug } from "lucide-react";
import { ListEmptyState, ListToolbar } from "@/components/layout/list-toolbar";
import {
	ListCell,
	ListHeader,
	ListRow,
	ListRowActions,
	ListRowLead,
	ListRows,
	type ListColumn,
} from "@/components/layout/list-rows";
import ConfirmDialog from "@/components/ui/confirm-dialog";
import { DropdownMenu } from "@/components/ui/dropdown-menu";
import { getApiErrorMessage } from "@/lib/api/errors";
import { cn } from "@/lib/utils";
import { useSkillsStore } from "@/stores/skills-store";
import {
	shortRevision,
	type SkillIssue,
	type SkillSource,
	type SkillSourceReportEntry,
	type SkillSyncPlan,
	type SkillSyncStatus,
} from "@/types/skills";
import { relativeTime } from "../lib/relative-time";
import { SourceHostTile } from "./source-host-tile";
import { SourceStatusBadge } from "./source-status-badge";

const STATUS_COPY = new Map<
	SkillSyncStatus,
	{ label: string; className: string; note?: string }
>(Object.entries({
	new: {
		label: "New",
		className: "bg-success-bg text-success dark:bg-emerald-950 dark:text-emerald-300",
		note: "added to the library",
	},
	updated: {
		label: "Updated",
		className: "bg-warning-bg text-warning",
		note: "will update the library",
	},
	unchanged: { label: "Unchanged", className: "bg-neutral-bg text-subtle dark:bg-white/10 dark:text-panel-body" },
	gone: {
		label: "Gone",
		className: "bg-[#FBEFED] text-[#B04A3A] dark:bg-[#B04A3A]/15",
		note: "keeps working, pinned",
	},
	skipped: {
		label: "Skipped",
		className: "bg-neutral-bg text-subtle dark:bg-white/10 dark:text-panel-body",
		// Overridden by the entry's own issue, which is the actual reason —
		// an invalid SKILL.md and a name already taken in the library are not
		// the same problem and do not have the same fix.
		note: "not imported",
	},
}) as [SkillSyncStatus, { label: string; className: string; note?: string }][]);

/** Why a skill was skipped: the first blocking error, else the first issue. */
function skipReason(issues: SkillIssue[]): string | undefined {
	return (issues.find((i) => i.severity === "error") ?? issues[0])?.message;
}

/**
 * What the sync is about to do, as the confirmation body.
 *
 * The point of showing it is that the four outcomes are not equally
 * consequential: `new` and `updated` change what agents run from their next
 * turn, while a `gone` one keeps working, pinned.
 */
function SyncPlanSummary({ plan }: { plan: SkillSyncPlan }) {
	const order: SkillSyncStatus[] = ["new", "updated", "gone", "skipped", "unchanged"];
	const shown = [...plan.entries].sort(
		(a, b) => order.indexOf(a.status) - order.indexOf(b.status),
	);
	const changing = plan.entries.filter((e) => e.status !== "unchanged").length;
	return (
		<span className="block">
			<span className="block">
				{plan.currentRevision ? (
					<>
						<span className="font-mono text-[12.5px]">{shortRevision(plan.currentRevision)}</span> →{" "}
						<span className="text-sm font-semibold text-foreground">
							{shortRevision(plan.revision)}
						</span>
						. {changing === 0 ? "Nothing has changed." : `${changing} skill${changing === 1 ? "" : "s"} affected.`}
					</>
				) : (
					<>
						First sync, at{" "}
						<span className="text-sm font-semibold text-foreground">
							{shortRevision(plan.revision)}
						</span>
						.
					</>
				)}
			</span>
			{shown.length > 0 && (
				<span className="mt-3 block max-h-[280px] overflow-y-auto overflow-x-hidden rounded-[14px] border border-border [scrollbar-width:thin]">
					{shown.map((entry) => {
						const copy = STATUS_COPY.get(entry.status);
						if (!copy) return null;
						return (
							<span
								key={`${entry.status}-${entry.name}-${entry.path}`}
								className="flex items-center gap-2 border-b border-hairline px-3 py-1.5 last:border-b-0 dark:border-white/5"
							>
								<span className="min-w-0 shrink-0 max-w-[40%] truncate text-[13px] font-semibold text-foreground">
									{entry.name}
								</span>
								<span
									className="min-w-0 flex-1 truncate text-right text-[11px] text-meta dark:text-panel-dim"
									title={entry.issues.map((i) => `${i.code} ${i.message}`).join("\n")}
								>
									{
										// The issue is the line only when it is the reason the
										// skill is not imported. A warning on a skill that syncs
										// fine (`W001`, an instructions reference) is a sentence
										// long and says nothing about what this sync does; it
										// stays in the tooltip here and in the row's outcome after.
										// A skipped skill's list is skillkit's, warnings and errors
										// in file order, so the error is looked for first — the
										// name-taken skip is a lone warning and still shows.
										entry.status === "skipped"
											? (skipReason(entry.issues) ?? copy.note ?? "")
											: (copy.note ?? "")
									}
								</span>
								<span
									className={cn(
										"shrink-0 rounded-full px-1.5 py-px text-xs font-medium",
										copy.className,
									)}
								>
									{copy.label}
								</span>
							</span>
						);
					})}
				</span>
			)}
			<span className="mt-2.5 block text-[12px] leading-[1.5] text-meta dark:text-panel-dim">
				Agents pick up new and updated skills on their next run; a skill gone
				upstream keeps working at its pinned version.
			</span>
		</span>
	);
}

/**
 * What the last sync did, under the status badge — the counterpart to the
 * plan the Sync button shows beforehand.
 *
 * A sync is the one thing here that changes the library while nobody is
 * looking at the dialog that described it, so the row has to be able to
 * answer "what happened?" afterwards. A quiet `unchanged` is left out of the
 * count — it is the majority of a steady-state sync and "14 unchanged" buries
 * the line that matters — but one carrying a warning is not quiet, and is
 * counted and listed. The title names every entry by skill *and* path.
 */
function LastSyncOutcome({ report }: { report: SkillSourceReportEntry[] }) {
	const counted: SkillSyncStatus[] = ["new", "updated", "gone", "skipped"];
	const parts = counted
		.map((status) => ({ status, n: report.filter((e) => e.status === status).length }))
		.filter((part) => part.n > 0);
	// An `unchanged` skill can still carry a warning — a validation issue that
	// does not stop the import. Those are the entries a steady-state sync is
	// made of, so dropping them silently is how a warning goes unseen forever.
	const noted = report.filter((e) => e.status !== "unchanged" || e.issues.length > 0);
	if (parts.length === 0 && noted.length === 0) return null;
	const tone = noted.some(
		(e) => e.status === "skipped" || e.status === "gone" || e.issues.length > 0,
	)
		? "text-warning"
		: "text-meta dark:text-panel-dim";
	const warnings = noted.filter((e) => e.status === "unchanged").length;
	const summary = [
		...parts.map((p) => `${p.n} ${STATUS_COPY.get(p.status)?.label.toLowerCase()}`),
		...(warnings > 0 ? [`${warnings} warned`] : []),
	].join(" · ");
	return (
		<span
			className={cn("truncate font-mono text-[10px]", tone)}
			// The path, not just the name: two skills in one repository can
			// share a name (that is the `W003` skip), and the name alone cannot
			// say which folder to go and fix.
			title={noted
				.map((e) =>
					[
						`${e.name} (${e.path}): ${e.status}`,
						...e.issues.map((i) => `  ${i.code} ${i.message}`),
					].join("\n"),
				)
				.join("\n")}
		>
			{summary}
		</span>
	);
}

/**
 * Row-scoped Sync button. Reads the repository, shows what the sync would
 * do, and only writes once that is confirmed — the read happens either way,
 * so there is no reason to write before showing it.
 */
function SyncButton({ source, onError }: { source: SkillSource; onError: (m: string | null) => void }) {
	const planSync = useSkillsStore((state) => state.planSync);
	const syncSource = useSkillsStore((state) => state.syncSource);
	const [busy, setBusy] = useState(false);
	const [plan, setPlan] = useState<SkillSyncPlan | null>(null);

	const open = () => {
		setBusy(true);
		onError(null);
		planSync(source.id)
			.then(setPlan)
			.catch((err: unknown) => {
				onError(getApiErrorMessage(err, "Could not read the repository."));
			})
			.finally(() => {
				setBusy(false);
			});
	};

	return (
		<>
			{plan && (
				<ConfirmDialog
					open
					onOpenChange={(next) => {
						if (!next) setPlan(null);
					}}
					title="Sync this repository?"
					description={<SyncPlanSummary plan={plan} />}
					confirmLabel="Sync"
					onConfirm={async () => {
						try {
							await syncSource(source.id);
						} catch (err) {
							onError(getApiErrorMessage(err, "Sync failed."));
						}
					}}
				/>
			)}
			<button
				type="button"
				disabled={busy}
				title="Read the repository again and see what would change"
				onClick={open}
				className="flex h-8 cursor-pointer items-center gap-1 rounded-full px-2 text-[13px] font-medium text-muted-foreground transition-colors hover:bg-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-petrol/40 disabled:cursor-default dark:hover:bg-white/5"
			>
				<RefreshCw className={busy ? "size-3.5 animate-spin" : "size-3.5"} />
				{busy ? "Reading…" : "Sync"}
			</button>
		</>
	);
}

const GRID =
	"grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-6 md:grid-cols-[minmax(0,1fr)_128px_128px_48px_80px_112px]";

const COLUMNS: ListColumn[] = [
	{ label: "Repository" },
	{ label: "Ref", wide: true },
	{ label: "Status", wide: true },
	{ label: "Skills", wide: true },
	{ label: "Last sync", wide: true },
	{},
];

interface SkillSourceListProps {
	sources: SkillSource[];
	isLoading: boolean;
	canManage: boolean;
	search: string;
	onSearchChange: (value: string) => void;
	onClearSearch: () => void;
	onConnect: () => void;
	onError: (message: string | null) => void;
}

/**
 * The repositories the workspace syncs skills from, in the workspace lists'
 * language: host + `owner/repo` + URL, the ref, the last sync's outcome, how
 * many skills it contributes, when it last ran. Sync and Disconnect are
 * admin-only.
 */
export default function SkillSourceList({
	sources,
	isLoading,
	canManage,
	search,
	onSearchChange,
	onClearSearch,
	onConnect,
	onError,
}: SkillSourceListProps) {
	const deleteSource = useSkillsStore((state) => state.deleteSource);
	const [toDisconnect, setToDisconnect] = useState<SkillSource | null>(null);

	const visible = useMemo(() => {
		const term = search.trim().toLowerCase();
		if (!term) return sources;
		return sources.filter(
			(source) =>
				source.name.toLowerCase().includes(term) ||
				source.url.toLowerCase().includes(term),
		);
	}, [sources, search]);

	if (isLoading) return null;

	const workspaceEmpty = sources.length === 0;

	const body = () => {
		if (workspaceEmpty) {
			return (
				<ListEmptyState
					icon={<GitBranch className="size-[22px] text-[#4CA882]" />}
					title="Connect your first repository"
					subtitle={
						canManage
							? "Keep the company's skills in one git repository, reviewed and versioned there. Every skills/<name>/SKILL.md in it joins the library."
							: "A workspace admin can connect one: its skills then join the library."
					}
					action={
						canManage
							? {
									label: "Connect a repository",
									icon: <Plus className="size-[15px] text-[#4CA882]" />,
									onClick: onConnect,
								}
							: undefined
					}
				/>
			);
		}

		if (search && visible.length === 0) {
			return (
				<ListEmptyState
					icon={<Search className="size-[22px] text-[#4CA882]" />}
					title="No repositories found"
					subtitle="Try adjusting your search to find what you're looking for."
					action={{
						label: "Clear search",
						icon: <Search className="size-[15px] text-[#4CA882]" />,
						onClick: onClearSearch,
					}}
				/>
			);
		}

		return (
			<ListRows>
				{visible.map((source) => (
					<li key={source.id}>
						<ListRow grid={GRID} label={source.name}>
							<ListRowLead
								figure={<SourceHostTile url={source.url} kind={source.kind} size={38} />}
								title={source.name}
								subtitle={`${source.url.replace(/^https:\/\//, "")}${
									source.subpath ? ` · ${source.subpath}/` : ""
								}`}
							/>

							{/* What it tracks, and where it is pinned */}
							<ListCell className="font-mono text-[12px]">
								{source.ref}
								{source.lastRevision ? ` @ ${shortRevision(source.lastRevision)}` : null}
							</ListCell>

							{/* How the last sync went */}
							<span className="hidden min-w-0 flex-col items-start gap-1 md:flex">
								<SourceStatusBadge status={source.lastStatus} title={source.lastError} />
								<LastSyncOutcome report={source.lastReport} />
							</span>

							<ListCell className="tabular-nums">{source.skillCount}</ListCell>

							<ListCell className="tabular-nums">
								{source.lastSyncedAt ? relativeTime(source.lastSyncedAt) : "—"}
							</ListCell>

							{canManage ? (
								<ListRowActions>
									<SyncButton source={source} onError={onError} />
									<DropdownMenu
										items={[
											{
												label: "Disconnect",
												icon: <Unplug />,
												destructive: true,
												onClick: () => {
													setToDisconnect(source);
												},
											},
										]}
									/>
								</ListRowActions>
							) : (
								<span />
							)}
						</ListRow>
					</li>
				))}
			</ListRows>
		);
	};

	return (
		<div className="w-full">
			<ConfirmDialog
				open={toDisconnect !== null}
				onOpenChange={(open) => {
					if (!open) setToDisconnect(null);
				}}
				title="Disconnect this repository?"
				description={
					<>
						<span className="text-sm font-semibold text-foreground">{toDisconnect?.name}</span> stops
						syncing. Its {toDisconnect?.skillCount ?? 0} skill{toDisconnect?.skillCount === 1 ? "" : "s"} stay in the
						library — files and scripts included, still running, frozen at the commit they are pinned to. Their
						content is edited nowhere until you connect <span className="font-semibold">this same URL</span> again,
						which re-pins the very same skills, keeping the agents that use them. Their names stay taken meanwhile,
						so another repository cannot quietly take one over.
					</>
				}
				confirmLabel="Disconnect"
				destructive
				onConfirm={async () => {
					if (toDisconnect) await deleteSource(toDisconnect.id);
				}}
				errorMessage="Could not disconnect the repository. Please try again."
			/>
			<ListToolbar
				placeholder="Search repositories"
				search={search}
				onSearchChange={onSearchChange}
				summary={`${visible.length} of ${sources.length} repositories`}
			/>
			{!workspaceEmpty && (
				// Indented past the host tile (38) and its gap (14), over the names.
				<ListHeader grid={GRID} columns={COLUMNS} indent={52} />
			)}
			{body()}
		</div>
	);
}
