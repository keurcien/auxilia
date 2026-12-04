"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Pencil, Play, Trash2, TriangleAlert, X } from "lucide-react";
import { Trigger } from "@/types/triggers";
import {
	buildCronExpression,
	DEFAULT_SCHEDULE,
	formatRunAt,
	parseCronExpression,
	Schedule,
} from "@/lib/triggers/schedule";
import { getApiErrorMessage } from "@/lib/api/errors";
import { getDefaultModel } from "@/lib/utils/get-default-model";
import { cn } from "@/lib/utils";
import { useTriggersStore } from "@/stores/triggers-store";
import { useModelsStore } from "@/stores/models-store";
import { useAgentsStore } from "@/stores/agents-store";
import { useRunTrigger } from "@/hooks/use-run-trigger";
import {
	DOCUMENT_COLUMN,
	DocumentPage,
	RailAction,
	RailUnsaved,
} from "@/components/editor/document-page";
import { DocumentIdentity } from "@/components/editor/document-identity";
import { DocumentSection, SECTION_LIST } from "@/components/editor/document-section";
import { MarkdownField } from "@/components/editor/markdown-field";
import { SectionNav, type EditorSection } from "@/components/editor/section-nav";
import { AgentPicker } from "@/components/editor/agent-picker";
import { ModelPickerChip } from "@/components/editor/model-picker-chip";
import { Switch } from "@/components/ui/switch";
import ScheduleBuilder from "./schedule-builder";
import NextRunsCard from "./next-runs-card";
import RunHistoryCard from "./run-history-card";
import { describeTrigger, scheduleSentence } from "../lib/trigger-summary";
import { confirmDialog, confirmDiscard } from "@/components/ui/confirm-dialog";

interface TriggerFormState {
	name: string;
	instructions: string;
	agentId: string | null;
	modelId: string | null;
	schedule: Schedule;
	timezone: string;
}

function browserTimezone(): string {
	return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
}

function defaultForm(): TriggerFormState {
	return {
		name: "",
		instructions: "",
		agentId: null,
		modelId: null,
		schedule: DEFAULT_SCHEDULE,
		timezone: browserTimezone(),
	};
}

function fromTrigger(trigger: Trigger): TriggerFormState {
	return {
		name: trigger.name,
		instructions: trigger.instructions,
		agentId: trigger.agentId,
		modelId: trigger.modelId,
		schedule: parseCronExpression(trigger.cronExpression),
		timezone: trigger.timezone,
	};
}

function toPayload(form: TriggerFormState) {
	return {
		name: form.name.trim(),
		instructions: form.instructions.trim(),
		agentId: form.agentId,
		modelId: form.modelId,
		cronExpression: buildCronExpression(form.schedule),
		timezone: form.timezone,
	};
}

const BASE_SECTIONS: EditorSection[] = [
	{ id: "instructions", label: "Instructions" },
	{ id: "runs-with", label: "Runs with" },
	{ id: "schedule", label: "Schedule" },
];
const HISTORY_SECTION: EditorSection = { id: "history", label: "Run history" };

interface TriggerEditorProps {
	/** Undefined = create mode (`/triggers/new`). */
	trigger?: Trigger;
	/** Read mode — the instructions render as markdown, nothing is editable
	 * but the Active switch, which applies at once. */
	readOnly?: boolean;
	/** Provided in read mode — shows the Edit action. */
	onEdit?: () => void;
	onSaved: (trigger: Trigger) => void;
	/** Cancel: back to read mode (detail) or leave the page (create). */
	onCancel: () => void;
	/** Play the page's fade-in. Off when the editor remounts for a mode
	 * switch: the page is already on screen. */
	animateIn?: boolean;
}

/**
 * The trigger page, laid out like the agent and skill pages: one centred
 * column read top to bottom — what the trigger does (a plain-language
 * summary that follows the draft) and its name, then its instructions, the
 * agent and model it runs with, its schedule and, once it exists, its runs.
 */
export default function TriggerEditor({
	trigger,
	readOnly = false,
	onEdit,
	onSaved,
	onCancel,
	animateIn = true,
}: TriggerEditorProps) {
	const router = useRouter();
	const createTrigger = useTriggersStore((state) => state.createTrigger);
	const updateTrigger = useTriggersStore((state) => state.updateTrigger);
	const deleteTrigger = useTriggersStore((state) => state.deleteTrigger);
	const runTrigger = useRunTrigger();
	const models = useModelsStore((state) => state.models);

	const initialForm = useMemo(
		() => (trigger ? fromTrigger(trigger) : defaultForm()),
		[trigger],
	);
	const [form, setForm] = useState<TriggerFormState>(initialForm);
	const [isSaving, setIsSaving] = useState(false);
	const [isRunning, setIsRunning] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const agentName = useAgentsStore(
		(state) => state.agents.find((a) => a.id === form.agentId)?.name ?? null,
	);

	const scrollRef = useRef<HTMLDivElement>(null);
	// Watched by the page's rail: it takes the name once the title scrolls away.
	const titleRef = useRef<HTMLElement | null>(null);
	const sections = useMemo(
		() => (trigger ? [...BASE_SECTIONS, HISTORY_SECTION] : BASE_SECTIONS),
		[trigger],
	);

	const setField = <K extends keyof TriggerFormState>(
		key: K,
		value: TriggerFormState[K],
	) => {
		setForm((prev) => ({ ...prev, [key]: value }));
	};

	// Create mode: preselect the default model once the catalog loads.
	useEffect(() => {
		if (trigger || form.modelId !== null || models.length === 0) return;
		const defaultModel = getDefaultModel(models);
		if (defaultModel) {
			setField("modelId", defaultModel);
		}
	}, [trigger, form.modelId, models]);

	const cronExpression = buildCronExpression(form.schedule);
	const isDirty =
		!readOnly &&
		JSON.stringify(toPayload(form)) !== JSON.stringify(toPayload(initialForm));
	const canSave = Boolean(
		form.name.trim() &&
			form.instructions.trim() &&
			form.agentId &&
			form.modelId &&
			cronExpression,
	);

	// Warn before leaving the page with unsaved changes.
	useEffect(() => {
		if (!isDirty) return;
		const warn = (event: BeforeUnloadEvent) => {
			event.preventDefault();
		};
		window.addEventListener("beforeunload", warn);
		return () => {
			window.removeEventListener("beforeunload", warn);
		};
	}, [isDirty]);

	const handleSave = async () => {
		if (!canSave || !form.agentId || !form.modelId || !cronExpression) return;
		setIsSaving(true);
		setError(null);
		const payload = {
			name: form.name.trim(),
			instructions: form.instructions.trim(),
			agentId: form.agentId,
			modelId: form.modelId,
			cronExpression,
			timezone: form.timezone,
		};
		try {
			const saved = trigger
				? await updateTrigger(trigger.id, payload)
				: await createTrigger({ ...payload, isActive: true });
			onSaved(saved);
		} catch (err) {
			setError(getApiErrorMessage(err, "Failed to save the trigger."));
		} finally {
			setIsSaving(false);
		}
	};

	const handleCancel = async () => {
		if (isDirty && !(await confirmDiscard())) return;
		onCancel();
	};

	const handleToggleActive = (isActive: boolean) => {
		if (!trigger) return;
		setError(null);
		updateTrigger(trigger.id, { isActive }).catch((err: unknown) => {
			setError(getApiErrorMessage(err, "Failed to update the trigger."));
		});
	};

	const handleRunNow = async () => {
		if (!trigger) return;
		setIsRunning(true);
		setError(null);
		try {
			// No navigation — the run shows up in the rail with a loading dot.
			await runTrigger(trigger);
		} catch (err) {
			setError(getApiErrorMessage(err, "Failed to run the trigger."));
		} finally {
			setIsRunning(false);
		}
	};

	const handleDelete = async () => {
		if (!trigger) return;
		setError(null);
		const deleted = await confirmDialog({
			title: `Delete ${trigger.name}?`,
			description: "Its scheduled runs stop. Threads it already created stay.",
			confirmLabel: "Delete trigger",
			destructive: true,
			errorMessage: "Failed to delete the trigger.",
			onConfirm: () => deleteTrigger(trigger.id),
		});
		if (deleted) router.push("/triggers");
	};

	// The saved model is off the whitelist: scheduled runs are being skipped.
	// Said until the draft picks another one.
	const modelUnavailable =
		trigger && !trigger.modelAvailable && form.modelId === trigger.modelId;

	return (
		<DocumentPage
			scrollRef={scrollRef}
			titleRef={titleRef}
			animateIn={animateIn}
			parent={{ label: "triggers", href: "/triggers" }}
			identity={<span>{form.name || "Untitled trigger"}</span>}
			actions={
				<>
					{/* Reading: Delete, Edit, Run now. Editing: Cancel and Save where
					    Edit was, and nothing else — the rest returns once you finish. */}
					{readOnly && trigger && (
						<RailAction
							onClick={() => {
								void handleDelete();
							}}
						>
							<Trash2 className="size-[14px]" />
							Delete
						</RailAction>
					)}
					{readOnly && onEdit && (
						<RailAction onClick={onEdit}>
							<Pencil className="size-[14px]" />
							Edit
						</RailAction>
					)}
					{readOnly && trigger && (
						<RailAction
							primary
							disabled={isRunning}
							title="Runs the saved trigger once, now"
							onClick={() => {
								void handleRunNow();
							}}
						>
							<Play className="size-[13px]" fill="currentColor" />
							{isRunning ? "Starting…" : "Run now"}
						</RailAction>
					)}
					{!readOnly && isDirty && trigger && <RailUnsaved />}
					{!readOnly && (
						<RailAction
							disabled={isSaving}
							onClick={() => {
								void handleCancel();
							}}
						>
							<X className="size-[14px]" />
							Cancel
						</RailAction>
					)}
					{!readOnly && (
						<RailAction
							primary
							disabled={isSaving || !canSave || Boolean(trigger && !isDirty)}
							onClick={() => {
								void handleSave();
							}}
						>
							<Check className="size-[14px]" />
							{isSaving ? "Saving…" : trigger ? "Save" : "Create trigger"}
						</RailAction>
					)}
				</>
			}
		>
			<div className={DOCUMENT_COLUMN}>
				<DocumentIdentity
					name={form.name}
					// What the trigger does, in a sentence: it follows the draft.
					description={describeTrigger(form.schedule, agentName)}
					titleRef={titleRef}
					fallbackName="Untitled trigger"
					onNameChange={
						readOnly
							? undefined
							: (name) => {
									setField("name", name);
								}
					}
					nameLabel="Trigger name"
					namePlaceholder="Trigger name"
					nameInputProps={{ maxLength: 255 }}
				>
					{readOnly && trigger && (
						// Applies at once, outside the draft: pausing is not an edit.
						<div className="flex flex-wrap items-center gap-2.5">
							<Switch
								checked={trigger.isActive}
								onCheckedChange={handleToggleActive}
								aria-label={trigger.isActive ? "Pause the trigger" : "Resume the trigger"}
								className="cursor-pointer data-[state=checked]:bg-success"
							/>
							<span
								className={cn(
									"text-[13px] font-semibold",
									trigger.isActive
										? "text-success dark:text-emerald-400"
										: "text-muted-foreground",
								)}
							>
								{trigger.isActive ? "Active" : "Paused"}
							</span>
							<span aria-hidden="true" className="size-[3px] rounded-full bg-faint dark:bg-white/20" />
							<span className="tabular-nums text-[13px] text-muted-foreground">
								{trigger.isActive
									? trigger.nextRunAt
										? `Next run ${formatRunAt(trigger.nextRunAt, trigger.timezone)}`
										: "Next run pending"
									: "No scheduled runs"}
							</span>
						</div>
					)}
				</DocumentIdentity>
			</div>

			<div className={cn(DOCUMENT_COLUMN, "relative flex shrink-0 flex-col gap-10")}>
				<div className="absolute inset-y-0 right-full mr-12 hidden w-32 @6xl:block">
					<SectionNav sections={sections} scrollRef={scrollRef} />
				</div>

				{(error || modelUnavailable) && (
					<div className="flex flex-col gap-2.5">
						{modelUnavailable && (
							<div className="flex items-start gap-2.5 rounded-[14px] bg-warning-bg px-3.5 py-2.5 text-[13px] leading-[1.5] text-warning dark:bg-amber-950/30 dark:text-amber-400">
								<TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
								<span>
									The model this trigger uses (
									{trigger.modelDisplayName ?? trigger.modelId}) is no longer
									available in this workspace, so scheduled runs are being skipped.
									Choose another model, or ask a workspace admin to re-enable it.
								</span>
							</div>
						)}
						{error && (
							<div className="rounded-[14px] bg-destructive/10 px-3.5 py-2.5 text-[13px] text-destructive">
								{error}
							</div>
						)}
					</div>
				)}

				<DocumentSection as="main" id="instructions" title="Instructions">
					<MarkdownField
						value={form.instructions}
						onChange={
							readOnly
								? undefined
								: (instructions) => {
										setField("instructions", instructions);
									}
						}
						startOpen={!trigger}
						ariaLabel="Instructions"
						placeholder="The message sent to the agent on every run…"
						emptyText="No instructions yet."
					/>
				</DocumentSection>

				<DocumentSection id="runs-with" title="Runs with">
					<div className={SECTION_LIST}>
						<div className="flex min-h-[52px] items-center gap-4 py-2">
							<span className="w-16 shrink-0 text-[13px] text-muted-foreground">Agent</span>
							<AgentPicker
								value={form.agentId}
								disabled={readOnly}
								onChange={(agentId) => {
									setField("agentId", agentId);
								}}
							/>
						</div>
						<div className="flex min-h-[52px] items-center gap-4 py-2">
							<span className="w-16 shrink-0 text-[13px] text-muted-foreground">Model</span>
							<ModelPickerChip
								value={form.modelId}
								disabled={readOnly}
								onChange={(modelId) => {
									setField("modelId", modelId);
								}}
								unavailable={
									trigger && form.modelId === trigger.modelId
										? !trigger.modelAvailable
										: undefined
								}
								unavailableLabel={
									trigger && form.modelId === trigger.modelId
										? trigger.modelDisplayName
										: undefined
								}
							/>
						</div>
					</div>
				</DocumentSection>

				<DocumentSection
					id="schedule"
					title="Schedule"
					aside={
						<span className="truncate tabular-nums text-[12px] text-muted-foreground">
							{form.timezone}
						</span>
					}
				>
					{readOnly ? (
						<p className="text-[15px] leading-[1.65] text-foreground">
							{scheduleSentence(form.schedule)}
						</p>
					) : (
						<ScheduleBuilder
							value={form.schedule}
							onChange={(schedule) => {
								setField("schedule", schedule);
							}}
							timezone={form.timezone}
						/>
					)}
					{/* Paused, it has no upcoming runs: the status line says so. */}
					{(!readOnly || trigger?.isActive) && (
						<div className="mt-3 flex flex-col gap-1.5">
							<span className="text-[12.5px] font-medium text-muted-foreground">
								Next runs
							</span>
							<NextRunsCard cronExpression={cronExpression} timezone={form.timezone} />
						</div>
					)}
				</DocumentSection>

				{trigger && (
					<DocumentSection
						id="history"
						title="Run history"
						aside={<span className="text-[12px] text-muted-foreground">Last 30 days</span>}
					>
						<RunHistoryCard triggerId={trigger.id} timezone={trigger.timezone} />
					</DocumentSection>
				)}
			</div>
		</DocumentPage>
	);
}
