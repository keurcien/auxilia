"use client";

import { ListRows } from "@/components/layout/list-rows";
import { modelKey, ModelRow } from "@/components/models/model-row";
import type { ManagedModel, ProviderKeyCheck } from "@/types/models";
import { OnboardingNote } from "./shell";

/** A provider's own note, under its line: only when its key could not be
 * checked — how to pick is said once, under the step's headline. */
export function providerDescription(
	label: string,
	check: ProviderKeyCheck | undefined,
): string | undefined {
	if (check?.status !== "unreachable") return undefined;
	return `Couldn't reach ${label} to check the API key; its models are listed anyway.`;
}

/** One provider's models — Workspace settings' own rows: switch on the ones
 * members may use, and star the one a new chat starts on (starring a model
 * that is off switches it on). A provider that refused its key shows no
 * models: they would fail at the first message. */
export function ModelsStep({
	label,
	models,
	check,
	selected,
	defaultKey,
	disabled,
	onToggle,
	onDefault,
}: {
	/** The provider's name; absent when no provider is configured at all. */
	label: string | null;
	models: ManagedModel[];
	check: ProviderKeyCheck | undefined;
	selected: ReadonlySet<string>;
	defaultKey: string | null;
	disabled: boolean;
	onToggle: (model: ManagedModel, on: boolean) => void;
	onDefault: (model: ManagedModel) => void;
}) {
	if (label === null) {
		return (
			<OnboardingNote title="No model provider is configured yet">
				Models come from the provider API keys in the backend environment
				(for example ANTHROPIC_API_KEY or OPENAI_API_KEY). Add one and
				restart the backend, then pick your models in Workspace settings.
			</OnboardingNote>
		);
	}
	if (check?.status === "invalid") {
		return (
			<OnboardingNote title={`${label} rejected the API key`}>
				Its models are left off. Fix the key in the backend environment and
				restart the backend, then switch them on in Workspace settings.
			</OnboardingNote>
		);
	}

	return (
		<ListRows>
			{models.map((model) => {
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
	);
}
