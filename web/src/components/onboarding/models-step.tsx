"use client";

import { useMemo } from "react";
import { ListRows } from "@/components/layout/list-rows";
import { SettingsGroupHeading } from "@/components/layout/settings-ui";
import { groupByProvider, modelKey, ModelRow } from "@/components/models/model-row";
import { providerLabel } from "@/lib/model-providers";
import type { ManagedModel } from "@/types/models";
import { OnboardingNote } from "./shell";

/** The catalog's models, by provider — Workspace settings' own rows: switch
 * on the ones members may use, and star the one a new chat starts on.
 * Starring a model that is off switches it on. */
export function ModelsStep({
	models,
	selected,
	defaultKey,
	disabled,
	onToggle,
	onDefault,
}: {
	models: ManagedModel[];
	selected: ReadonlySet<string>;
	defaultKey: string | null;
	disabled: boolean;
	onToggle: (model: ManagedModel, on: boolean) => void;
	onDefault: (model: ManagedModel) => void;
}) {
	const groups = useMemo(() => groupByProvider(models), [models]);

	if (groups.length === 0) {
		return (
			<OnboardingNote title="No model provider is configured yet">
				Models come from the provider API keys in the backend environment
				(for example ANTHROPIC_API_KEY or OPENAI_API_KEY). Add one and
				restart the backend, then pick your models in Workspace settings.
			</OnboardingNote>
		);
	}

	return groups.map(([provider, providerModels], i) => (
		<div key={provider}>
			<SettingsGroupHeading first={i === 0} title={providerLabel(provider)} />
			<ListRows>
				{providerModels.map((model) => {
					const key = modelKey(model);
					const isOn = selected.has(key);
					return (
						<li key={key}>
							<ModelRow
								model={model}
								isEnabled={isOn}
								isDefault={isOn && key === defaultKey}
								starDisabled={disabled}
								switchDisabled={disabled}
								onStar={() => {
									onDefault(model);
								}}
								onToggle={(on) => {
									onToggle(model, on);
								}}
							/>
						</li>
					);
				})}
			</ListRows>
		</div>
	));
}
