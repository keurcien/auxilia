"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Cpu, RefreshCw, Star } from "lucide-react";
import { ModelSelectorLogo } from "@/components/ai-elements/model-selector";
import { ListEmptyState } from "@/components/layout/list-toolbar";
import {
	ListRow,
	ListRowActions,
	ListRowLead,
	ListRows,
} from "@/components/layout/list-rows";
import { Switch } from "@/components/ui/switch";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import * as modelsApi from "@/lib/api/resources/models";
import { isApiError } from "@/lib/api/errors";
import { useModelsStore } from "@/stores/models-store";
import type { ManagedModel, WhitelistSyncResult } from "@/types/models";
import {
	RoundFigure,
	SettingsAction,
	SettingsGroupHeading,
	SettingsIntro,
	SettingsStatus,
} from "@/components/layout/settings-ui";

const PROVIDER_LABELS = new Map<string, string>([
	["openai", "OpenAI"],
	["anthropic", "Anthropic"],
	["google", "Google"],
	["deepseek", "DeepSeek"],
	["xiaomi", "Xiaomi"],
	["openrouter", "OpenRouter"],
	["meta", "Meta"],
]);

function providerLabel(provider: string): string {
	return PROVIDER_LABELS.get(provider) ?? provider;
}

function apiErrorDetail(error: unknown): string | null {
	return isApiError(error) ? error.detail : null;
}

function syncSummary(result: WhitelistSyncResult): string {
	const changes = [
		result.added.length > 0 && `${result.added.length} added`,
		result.removed.length > 0 && `${result.removed.length} removed`,
	]
		.filter(Boolean)
		.join(", ");
	return `Catalog synced — ${changes || "no changes"} (${result.modelCount} models).`;
}

// The model, then the star and the switch.
const MODEL_GRID = "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-6";

/** What the model can do, in words under its id. */
function capabilities(model: ManagedModel): string {
	return [
		model.modelId,
		model.multimodal && "Multimodal",
		model.supportsStructuredOutput && "Structured output",
	]
		.filter(Boolean)
		.join(" · ");
}

interface WorkspaceModelsProps {
	onForbidden: () => void;
	/** Reports the catalog size so the settings rail can show a count. */
	onCountChange?: (count: number) => void;
}

export default function WorkspaceModels({
	onForbidden,
	onCountChange,
}: WorkspaceModelsProps) {
	const refreshModels = useModelsStore((state) => state.refreshModels);
	const [models, setModels] = useState<ManagedModel[]>([]);
	const [isLoading, setIsLoading] = useState(true);
	const [loadFailed, setLoadFailed] = useState(false);
	const [isSyncing, setIsSyncing] = useState(false);
	// Keys with a PUT in flight — a Set so overlapping toggles on different
	// rows don't re-enable each other's switch mid-request.
	const [pendingKeys, setPendingKeys] = useState<ReadonlySet<string>>(
		new Set(),
	);
	// Default changes rewrite every row's flag, so they are serialized: all
	// stars lock while one request is in flight.
	const [isDefaultUpdating, setIsDefaultUpdating] = useState(false);
	const [status, setStatus] = useState<{
		kind: "info" | "error";
		text: string;
	} | null>(null);

	// Latest-callback ref: keeps loadManaged's identity stable (its consumer
	// is a mount effect) without freezing the first render's onForbidden.
	const onForbiddenRef = useRef(onForbidden);
	useEffect(() => {
		onForbiddenRef.current = onForbidden;
	}, [onForbidden]);

	const onCountChangeRef = useRef(onCountChange);
	useEffect(() => {
		onCountChangeRef.current = onCountChange;
	}, [onCountChange]);

	const loadManaged = useCallback(async () => {
		setIsLoading(true);
		setLoadFailed(false);
		try {
			const managed = await modelsApi.listManagedModels();
			setModels(managed);
			// Only a successful fetch reports a count — an empty array from a
			// failed/pending load would show a misleading "Models 0" in the rail.
			onCountChangeRef.current?.(managed.length);
		} catch (error: unknown) {
			if (isApiError(error) && error.status === 403) {
				onForbiddenRef.current();
			} else {
				console.error("Error fetching workspace models:", error);
				// Distinct from an empty catalog — "no providers configured"
				// would send the admin chasing the wrong problem.
				setLoadFailed(true);
			}
		} finally {
			setIsLoading(false);
		}
	}, []);

	useEffect(() => {
		void loadManaged();
	}, [loadManaged]);

	// Group rows by provider, preserving whitelist order.
	const providerGroups = useMemo(() => {
		const groups = new Map<string, ManagedModel[]>();
		for (const model of models) {
			const existing = groups.get(model.provider);
			if (existing) existing.push(model);
			else groups.set(model.provider, [model]);
		}
		return [...groups.entries()];
	}, [models]);

	const handleToggle = async (model: ManagedModel, isEnabled: boolean) => {
		const key = `${model.provider}/${model.modelId}`;
		setPendingKeys((prev) => new Set(prev).add(key));
		setStatus(null);
		// Optimistic flip; reverted on failure. Disabling the default also
		// clears its flag (the backend auto-unsets — back to automatic).
		setModels((prev) =>
			prev.map((m) =>
				m.provider === model.provider && m.modelId === model.modelId
					? { ...m, isEnabled, isDefault: isEnabled ? m.isDefault : false }
					: m,
			),
		);
		try {
			await modelsApi.setModelEnabled(model.provider, model.modelId, isEnabled);
			// Every open model picker reflects the change without a reload.
			await refreshModels().catch(() => {});
		} catch (error: unknown) {
			setModels((prev) =>
				prev.map((m) =>
					m.provider === model.provider && m.modelId === model.modelId
						? { ...m, isEnabled: !isEnabled, isDefault: model.isDefault }
						: m,
				),
			);
			if (isApiError(error) && error.status === 403) {
				onForbidden();
			} else {
				setStatus({
					kind: "error",
					text:
						apiErrorDetail(error) ??
						`Could not update ${model.displayName}. Please retry.`,
				});
			}
		} finally {
			setPendingKeys((prev) => {
				const next = new Set(prev);
				next.delete(key);
				return next;
			});
		}
	};

	const handleSetDefault = async (model: ManagedModel) => {
		const key = `${model.provider}/${model.modelId}`;
		// Clicking the current default's star unsets it (back to automatic).
		const makeDefault = !model.isDefault;
		setIsDefaultUpdating(true);
		setPendingKeys((prev) => new Set(prev).add(key));
		setStatus(null);
		// Optimistic: exactly one default at a time — flag the target, clear
		// the rest.
		setModels((prev) =>
			prev.map((m) => ({
				...m,
				isDefault:
					makeDefault &&
					m.provider === model.provider &&
					m.modelId === model.modelId,
			})),
		);
		try {
			if (makeDefault) {
				await modelsApi.setDefaultModel(model.provider, model.modelId);
			} else {
				await modelsApi.clearDefaultModel();
			}
			// Every open model picker preselects the new default without a reload.
			await refreshModels().catch(() => {});
		} catch (error: unknown) {
			// Refetch instead of reverting from a snapshot: the persisted state
			// is the only reliable source after a failure.
			await loadManaged();
			if (isApiError(error) && error.status === 403) {
				onForbidden();
			} else {
				setStatus({
					kind: "error",
					text:
						apiErrorDetail(error) ??
						`Could not update the default model. Please retry.`,
				});
			}
		} finally {
			setIsDefaultUpdating(false);
			setPendingKeys((prev) => {
				const next = new Set(prev);
				next.delete(key);
				return next;
			});
		}
	};

	const handleSync = async () => {
		setIsSyncing(true);
		setStatus(null);
		let summary: string;
		try {
			summary = syncSummary(await modelsApi.syncWhitelist());
		} catch (error: unknown) {
			if (isApiError(error) && error.status === 403) {
				onForbidden();
			} else {
				setStatus({
					kind: "error",
					text: apiErrorDetail(error) ?? "Catalog sync failed. Please retry.",
				});
			}
			setIsSyncing(false);
			return;
		}
		// The sync itself succeeded — a refetch hiccup must not report it as
		// failed (the backend has already applied the new catalog).
		try {
			const managed = await modelsApi.listManagedModels();
			setModels(managed);
			onCountChangeRef.current?.(managed.length);
			setStatus({ kind: "info", text: summary });
		} catch {
			setStatus({
				kind: "info",
				text: `${summary} The list below could not be refreshed — reload the page.`,
			});
		} finally {
			setIsSyncing(false);
		}
		await refreshModels().catch(() => {});
	};

	const body = () => {
		if (isLoading) return null;
		if (loadFailed) {
			return (
				<ListEmptyState
					icon={<Cpu className="size-[22px] text-[#4CA882]" />}
					title="Could not load the models"
					subtitle="The workspace models didn't load. Try again in a moment."
					action={{
						label: "Retry",
						icon: <RefreshCw className="size-[15px] text-[#4CA882]" />,
						onClick: () => {
							void loadManaged();
						},
					}}
				/>
			);
		}
		if (providerGroups.length === 0) {
			return (
				<ListEmptyState
					icon={<Cpu className="size-[22px] text-[#4CA882]" />}
					title="No providers configured"
					subtitle="Set provider API keys in the backend environment to offer models."
				/>
			);
		}
		return providerGroups.map(([provider, providerModels], i) => (
			<div key={provider}>
				<SettingsGroupHeading
					first={i === 0}
					title={providerLabel(provider)}
					count={`${providerModels.filter((m) => m.isEnabled).length} of ${providerModels.length} enabled`}
				/>
				<ListRows>
					{providerModels.map((model) => {
						const key = `${model.provider}/${model.modelId}`;
						return (
							<li key={key}>
								<ListRow grid={MODEL_GRID} label={model.displayName}>
									<ListRowLead
										muted={!model.isEnabled}
										figure={
											<RoundFigure muted={!model.isEnabled}>
												<ModelSelectorLogo
													provider={model.chefSlug}
													className="size-[18px]"
												/>
											</RoundFigure>
										}
										title={model.displayName}
										meta={
											model.deprecated ? (
												<span className="text-destructive">No longer supported</span>
											) : model.isDefault ? (
												<span className="font-medium text-petrol dark:text-panel-terminal">
													Default
												</span>
											) : undefined
										}
										subtitle={capabilities(model)}
									/>
									<ListRowActions>
										<Tooltip>
											<TooltipTrigger asChild>
												<button
													type="button"
													aria-label={
														model.isDefault
															? `Unset ${model.displayName} as the workspace default`
															: `Set ${model.displayName} as the workspace default`
													}
													// Only an enabled, supported model can be the default;
													// default changes are serialized (they rewrite every
													// row's flag), so all stars lock while one is in flight.
													disabled={
														pendingKeys.has(key) ||
														isSyncing ||
														isDefaultUpdating ||
														!model.isEnabled ||
														model.deprecated
													}
													onClick={() => {
														void handleSetDefault(model);
													}}
													className="flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-petrol/40 disabled:cursor-default disabled:opacity-40 disabled:hover:bg-transparent dark:hover:bg-white/5"
												>
													<Star
														className={
															model.isDefault
																? "size-4 fill-current text-petrol dark:text-panel-terminal"
																: "size-4"
														}
													/>
												</button>
											</TooltipTrigger>
											<TooltipContent side="top" sideOffset={6}>
												{model.isDefault
													? "Unset as default (back to automatic)"
													: "Set as workspace default"}
											</TooltipContent>
										</Tooltip>
										<Switch
											checked={model.isEnabled}
											aria-label={`Enable ${model.displayName} (${model.modelId})`}
											// Deprecated rows can only be turned off; a sync in
											// flight would overwrite concurrent toggles, so rows
											// lock while it runs.
											disabled={
												pendingKeys.has(key) ||
												isSyncing ||
												(model.deprecated && !model.isEnabled)
											}
											onCheckedChange={(checked) => {
												void handleToggle(model, checked);
											}}
											className="ml-2 cursor-pointer data-[state=checked]:bg-petrol"
										/>
									</ListRowActions>
								</ListRow>
							</li>
						);
					})}
				</ListRows>
			</div>
		));
	};

	return (
		<div>
			<SettingsIntro
				action={
					<SettingsAction
						disabled={isSyncing}
						onClick={() => {
							void handleSync();
						}}
					>
						<RefreshCw className={isSyncing ? "animate-spin" : undefined} />
						{isSyncing ? "Syncing…" : "Sync catalog"}
					</SettingsAction>
				}
			>
				Choose which models members can use in chats and triggers; new catalog
				models start off. Star one to make it the workspace default: it is
				preselected in pickers and used by Slack.
			</SettingsIntro>
			<SettingsStatus status={status} />
			{body()}
		</div>
	);
}
