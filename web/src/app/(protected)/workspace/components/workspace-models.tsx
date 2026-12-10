"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { RefreshCw, Sparkles } from "lucide-react";
import { groupByProvider, modelKey, ModelRow } from "@/components/models/model-row";
import { ListEmptyState } from "@/components/layout/list-toolbar";
import { ListRows } from "@/components/layout/list-rows";
import * as modelsApi from "@/lib/api/resources/models";
import { isApiError } from "@/lib/api/errors";
import { providerLabel } from "@/lib/model-providers";
import { useModelsStore } from "@/stores/models-store";
import type { ManagedModel, WhitelistSyncResult } from "@/types/models";
import {
	SettingsAction,
	SettingsGroupHeading,
	SettingsIntro,
	SettingsStatus,
} from "@/components/layout/settings-ui";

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

	// Rows by provider, preserving whitelist order.
	const providerGroups = useMemo(() => groupByProvider(models), [models]);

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
					icon={<Sparkles className="size-[22px] text-[#4CA882]" />}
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
					icon={<Sparkles className="size-[22px] text-[#4CA882]" />}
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
						const key = modelKey(model);
						return (
							<li key={key}>
								<ModelRow
									model={model}
									isEnabled={model.isEnabled}
									isDefault={model.isDefault}
									// Only an enabled, supported model can be the default;
									// default changes are serialized (they rewrite every
									// row's flag), so all stars lock while one is in flight.
									starDisabled={
										pendingKeys.has(key) ||
										isSyncing ||
										isDefaultUpdating ||
										!model.isEnabled ||
										model.deprecated
									}
									starUnsets
									// Deprecated rows can only be turned off; a sync in
									// flight would overwrite concurrent toggles, so rows
									// lock while it runs.
									switchDisabled={
										pendingKeys.has(key) ||
										isSyncing ||
										(model.deprecated && !model.isEnabled)
									}
									onStar={() => {
										void handleSetDefault(model);
									}}
									onToggle={(checked) => {
										void handleToggle(model, checked);
									}}
								/>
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
