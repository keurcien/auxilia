"use client";

import { useEffect, useMemo } from "react";
import { useRouter } from "next/navigation";
import { AlarmClock, Pause, Pencil, Play, Plus, Search, Trash2 } from "lucide-react";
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
import { AgentAvatar } from "@/components/ui/agent-avatar";
import { DropdownMenu } from "@/components/ui/dropdown-menu";
import { useRunTrigger } from "@/hooks/use-run-trigger";
import { getApiErrorMessage } from "@/lib/api/errors";
import {
	describeSchedule,
	formatRunAt,
	parseCronExpression,
} from "@/lib/triggers/schedule";
import { useAgentsStore } from "@/stores/agents-store";
import { useTriggersStore } from "@/stores/triggers-store";
import type { Agent } from "@/types/agents";
import type { Trigger } from "@/types/triggers";
import { confirmDialog, messageDialog } from "@/components/ui/confirm-dialog";

const GRID =
	"grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-6 md:grid-cols-[minmax(0,1fr)_128px_168px_148px_32px]";

const COLUMNS: ListColumn[] = [
	{ label: "Trigger" },
	{ label: "Agent", wide: true },
	{ label: "Schedule", wide: true },
	{ label: "Next run", wide: true },
	{},
];

/** When a run is due, short enough for its column: "Today · 09:00",
 * "Tomorrow · 09:00", else "Mon 7 Dec · 09:00". */
function shortRunAt(iso: string, timezone: string): string {
	const full = formatRunAt(iso, timezone);
	if (full.startsWith("Today") || full.startsWith("Tomorrow")) return full;
	const parts = new Intl.DateTimeFormat("en-GB", {
		timeZone: timezone,
		weekday: "short",
		day: "numeric",
		month: "short",
		hour: "2-digit",
		minute: "2-digit",
	}).formatToParts(new Date(iso));
	const part = (type: Intl.DateTimeFormatPartTypes) =>
		parts.find((p) => p.type === type)?.value ?? "";
	return `${part("weekday")} ${part("day")} ${part("month")} · ${part("hour")}:${part("minute")}`;
}

interface TriggerListProps {
	search: string;
	onSearchChange: (value: string) => void;
	onClearSearch: () => void;
	onCreate: () => void;
}

export default function TriggerList({
	search,
	onSearchChange,
	onClearSearch,
	onCreate,
}: TriggerListProps) {
	const triggers = useTriggersStore((state) => state.triggers);
	const isInitialized = useTriggersStore((state) => state.isInitialized);
	const fetchTriggers = useTriggersStore((state) => state.fetchTriggers);
	const deleteTrigger = useTriggersStore((state) => state.deleteTrigger);
	const agents = useAgentsStore((state) => state.agents);
	const fetchAgents = useAgentsStore((state) => state.fetchAgents);

	useEffect(() => {
		fetchTriggers().catch(() => {});
		fetchAgents().catch(() => {});
	}, [fetchTriggers, fetchAgents]);

	const agentOf = useMemo(() => {
		const byId = new Map(agents.map((agent) => [agent.id, agent]));
		return (trigger: Trigger) => byId.get(trigger.agentId);
	}, [agents]);

	const query = search.trim().toLowerCase();
	const visible = query
		? triggers.filter(
				(trigger) =>
					trigger.name.toLowerCase().includes(query) ||
					trigger.instructions.toLowerCase().includes(query) ||
					(agentOf(trigger)?.name.toLowerCase().includes(query) ?? false),
			)
		: triggers;

	const handleDelete = (id: string) => {
		const trigger = triggers.find((t) => t.id === id);
		void confirmDialog({
			title: trigger ? `Delete ${trigger.name}?` : "Delete this trigger?",
			description: "Its scheduled runs stop. Threads it already created stay.",
			confirmLabel: "Delete trigger",
			destructive: true,
			errorMessage: "Failed to delete the trigger. Please try again.",
			onConfirm: () => deleteTrigger(id),
		});
	};

	if (!isInitialized) return null;

	const workspaceEmpty = triggers.length === 0;

	const body = () => {
		if (workspaceEmpty) {
			return (
				<ListEmptyState
					icon={<AlarmClock className="size-[22px] text-[#4CA882]" />}
					title="Schedule your first trigger"
					subtitle="Have an agent run on its own, on the schedule you choose, no open session needed."
					action={{
						label: "New trigger",
						icon: <Plus className="size-[15px] text-[#4CA882]" />,
						onClick: onCreate,
					}}
				/>
			);
		}

		if (search && visible.length === 0) {
			return (
				<ListEmptyState
					icon={<Search className="size-[22px] text-[#4CA882]" />}
					title="No triggers found"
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
				{visible.map((trigger) => (
					<li key={trigger.id}>
						<TriggerRow
							trigger={trigger}
							agent={agentOf(trigger)}
							onDelete={() => {
								handleDelete(trigger.id);
							}}
						/>
					</li>
				))}
			</ListRows>
		);
	};

	return (
		<div className="w-full">
			<ListToolbar
				placeholder="Search triggers"
				search={search}
				onSearchChange={onSearchChange}
				summary={`${visible.length} of ${triggers.length} triggers`}
			/>
			{!workspaceEmpty && (
				// Indented past the avatar (40) and its gap (14), over the names.
				<ListHeader grid={GRID} columns={COLUMNS} indent={54} />
			)}
			{body()}
		</div>
	);
}

/** One trigger: the agent it runs as its figure, the name and what it asks;
 * then the agent, how often, when next; then the row menu. The whole row
 * opens the trigger. */
function TriggerRow({
	trigger,
	agent,
	onDelete,
}: {
	trigger: Trigger;
	agent: Agent | undefined;
	onDelete: () => void;
}) {
	const router = useRouter();
	const updateTrigger = useTriggersStore((state) => state.updateTrigger);
	const runTrigger = useRunTrigger();

	const frequency = describeSchedule(parseCronExpression(trigger.cronExpression));

	const handleRunNow = () => {
		runTrigger(trigger).catch((error: unknown) => {
			console.error("Error running trigger:", error);
			void messageDialog({
				title: "Couldn't run the trigger",
				description: getApiErrorMessage(error, "Failed to run the trigger. Please try again."),
			});
		});
	};

	const handleToggleActive = () => {
		updateTrigger(trigger.id, { isActive: !trigger.isActive }).catch(
			(error: unknown) => {
				console.error("Error updating trigger:", error);
				void messageDialog({
					title: trigger.isActive ? "Couldn't pause the trigger" : "Couldn't resume the trigger",
					description: getApiErrorMessage(error, "Failed to update the trigger. Please try again."),
				});
			},
		);
	};

	return (
		<ListRow grid={GRID} label={trigger.name} href={`/triggers/${trigger.id}`}>
			<ListRowLead
				figure={<AgentAvatar color={agent?.color} emoji={agent?.emoji} size={40} />}
				title={trigger.name}
				meta={
					!trigger.isActive ? (
						"Paused"
					) : trigger.modelAvailable ? undefined : (
						<span
							className="text-warning dark:text-amber-400"
							title={`The model used by this trigger (${trigger.modelDisplayName ?? trigger.modelId}) is no longer available — scheduled runs are being skipped.`}
						>
							Model unavailable
						</span>
					)
				}
				subtitle={trigger.instructions}
				muted={!trigger.isActive}
			/>

			{/* Who runs it */}
			<ListCell>{agent?.name ?? "Unknown agent"}</ListCell>

			{/* How often */}
			<ListCell title={`${frequency} (${trigger.timezone})`}>{frequency}</ListCell>

			{/* When next — nothing while it's paused */}
			{trigger.isActive && trigger.nextRunAt ? (
				<ListCell
					className="tabular-nums"
					title={`${formatRunAt(trigger.nextRunAt, trigger.timezone)} (${trigger.timezone})`}
				>
					{shortRunAt(trigger.nextRunAt, trigger.timezone)}
				</ListCell>
			) : (
				<ListCell>—</ListCell>
			)}

			<ListRowActions>
				<DropdownMenu
					items={[
						{ label: "Run now", icon: <Play />, onClick: handleRunNow },
						{
							label: trigger.isActive ? "Pause" : "Resume",
							icon: trigger.isActive ? <Pause /> : <Play />,
							onClick: handleToggleActive,
						},
						{
							label: "Edit",
							icon: <Pencil />,
							onClick: () => {
								router.push(`/triggers/${trigger.id}`);
							},
						},
						{ separator: true as const },
						{
							label: "Delete trigger",
							icon: <Trash2 />,
							destructive: true,
							onClick: onDelete,
						},
					]}
				/>
			</ListRowActions>
		</ListRow>
	);
}
