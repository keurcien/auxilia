"use client";

import { Star } from "lucide-react";
import { ModelSelectorLogo } from "@/components/ai-elements/model-selector";
import { ListRow, ListRowActions, ListRowLead } from "@/components/layout/list-rows";
import { RoundFigure } from "@/components/layout/settings-ui";
import { Switch } from "@/components/ui/switch";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { ManagedModel } from "@/types/models";

/* A workspace model as a row, wherever an admin manages them (Workspace
 * settings, the first-run onboarding): who it is, then the star that makes
 * it the workspace default and the switch that offers it to members. The
 * caller owns the state — `isEnabled` / `isDefault` may be an unsaved
 * selection, not what the backend holds. */

// The model, then the star and the switch.
const MODEL_GRID = "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-6";

/** A model's identity: the pair the backend keys on. */
export function modelKey(model: Pick<ManagedModel, "provider" | "modelId">): string {
	return `${model.provider}/${model.modelId}`;
}

/** Models by serving provider, keeping the catalog's order. */
export function groupByProvider(models: ManagedModel[]): [string, ManagedModel[]][] {
	const groups = new Map<string, ManagedModel[]>();
	for (const model of models) {
		const existing = groups.get(model.provider);
		if (existing) existing.push(model);
		else groups.set(model.provider, [model]);
	}
	return [...groups.entries()];
}

/** What the model can do, in words after its id. */
function capabilities(model: ManagedModel): string {
	return [
		model.modelId,
		model.multimodal && "Multimodal",
		model.supportsStructuredOutput && "Structured output",
	]
		.filter(Boolean)
		.join(" · ");
}

export function ModelRow({
	model,
	isEnabled,
	isDefault,
	starDisabled = false,
	starUnsets = false,
	switchDisabled = false,
	onStar,
	onToggle,
}: {
	model: ManagedModel;
	isEnabled: boolean;
	isDefault: boolean;
	starDisabled?: boolean;
	/** Whether the default's own star unsets it (back to automatic) — where a
	 * workspace may go without a default. Otherwise it just shows the state. */
	starUnsets?: boolean;
	switchDisabled?: boolean;
	onStar: () => void;
	onToggle: (isEnabled: boolean) => void;
}) {
	return (
		<ListRow grid={MODEL_GRID} label={model.displayName}>
			<ListRowLead
				muted={!isEnabled}
				figure={
					<RoundFigure muted={!isEnabled}>
						<ModelSelectorLogo provider={model.chefSlug} className="size-[18px]" />
					</RoundFigure>
				}
				title={model.displayName}
				meta={
					model.deprecated ? (
						<span className="text-destructive">No longer supported</span>
					) : isDefault ? (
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
								!isDefault
									? `Set ${model.displayName} as the workspace default`
									: starUnsets
										? `Unset ${model.displayName} as the workspace default`
										: `${model.displayName} is the workspace default`
							}
							aria-pressed={isDefault}
							disabled={starDisabled}
							onClick={onStar}
							className="flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-petrol/40 disabled:cursor-default disabled:opacity-40 disabled:hover:bg-transparent dark:hover:bg-white/5"
						>
							<Star
								className={
									isDefault
										? "size-4 fill-current text-petrol dark:text-panel-terminal"
										: "size-4"
								}
							/>
						</button>
					</TooltipTrigger>
					<TooltipContent side="top" sideOffset={6}>
						{!isDefault
							? "Set as workspace default"
							: starUnsets
								? "Unset as default (back to automatic)"
								: "Workspace default"}
					</TooltipContent>
				</Tooltip>
				<Switch
					checked={isEnabled}
					aria-label={`Enable ${model.displayName} (${model.modelId})`}
					disabled={switchDisabled}
					onCheckedChange={onToggle}
					className="ml-2"
				/>
			</ListRowActions>
		</ListRow>
	);
}
