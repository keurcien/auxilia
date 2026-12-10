import { modelKey } from "@/components/models/model-row";
import type { ManagedModel } from "@/types/models";

export interface ModelPlan {
	enable: ManagedModel[];
	/** The model to flag as the workspace default, when that is a change. */
	setDefault: ManagedModel | null;
	disable: ManagedModel[];
}

/**
 * The writes that take the workspace from what the backend holds (`models`)
 * to what the admin picked. Apply in this order — enable, default, disable:
 * a model must be enabled before it can be the default, and the backend
 * refuses to disable the last available model, so removals come last.
 */
export function planModelChanges(
	models: ManagedModel[],
	selected: ReadonlySet<string>,
	defaultKey: string | null,
): ModelPlan {
	const target =
		defaultKey !== null && selected.has(defaultKey)
			? (models.find((m) => modelKey(m) === defaultKey) ?? null)
			: null;
	return {
		enable: models.filter((m) => !m.isEnabled && selected.has(modelKey(m))),
		setDefault: target && !target.isDefault ? target : null,
		disable: models.filter((m) => m.isEnabled && !selected.has(modelKey(m))),
	};
}

/**
 * The default after a row is switched on or off: the first model picked takes
 * it, and when the default itself is switched off it passes to the first
 * model still picked (in catalog order), so a selection always has one.
 */
export function nextDefaultKey(
	models: ManagedModel[],
	selected: ReadonlySet<string>,
	defaultKey: string | null,
): string | null {
	if (defaultKey !== null && selected.has(defaultKey)) return defaultKey;
	const first = models.find((m) => selected.has(modelKey(m)));
	return first ? modelKey(first) : null;
}
