"use client";

import { useEffect, useMemo, useState } from "react";
import { ChevronDown, TriangleAlert } from "lucide-react";
import { cn } from "@/lib/utils";
import { Model } from "@/types/models";
import { useModelsStore } from "@/stores/models-store";
import { ModelSelectorLogo } from "@/components/ai-elements/model-selector";
import { ModalList, ModalRow, ModalSectionLabel, SearchModal } from "@/components/ui/modal";

interface ModelPickerChipProps {
	value: string | null;
	onChange: (modelId: string) => void;
	/** Read-only chip: no dialog. */
	disabled?: boolean;
	/** Label for a `value` that is not in the available models list (e.g. the
	 * whitelist display name of an admin-disabled model). Falls back to the
	 * raw `value`. */
	unavailableLabel?: string | null;
	/** Authoritative unavailability (e.g. the server-computed
	 * `model_available` flag). When provided it overrides the catalog-derived
	 * inference, which is only a fallback (wrong while the catalog is loading
	 * and unknowable if its fetch failed). */
	unavailable?: boolean;
}

/** Small pill showing the selected model; opens the model catalog dialog. */
export function ModelPickerChip({
	value,
	onChange,
	disabled,
	unavailableLabel,
	unavailable,
}: ModelPickerChipProps) {
	const models = useModelsStore((state) => state.models);
	const isCatalogLoaded = useModelsStore((state) => state.isInitialized);
	const fetchModels = useModelsStore((state) => state.fetchModels);
	const [open, setOpen] = useState(false);
	const [search, setSearch] = useState("");

	useEffect(() => {
		fetchModels().catch(() => {
			// surfaced by the store; the chip just shows the placeholder
		});
	}, [fetchModels]);

	const selected = models.find((model) => model.id === value);
	// Explicit server flag wins; otherwise infer from catalog membership, but
	// only once the catalog actually loaded (no false warning during load).
	const showAsUnavailable =
		value != null && (unavailable ?? (isCatalogLoaded && !selected));

	const groupedModels = useMemo(() => {
		const q = search.trim().toLowerCase();
		const filtered = q
			? models.filter(
					(m) =>
						m.name.toLowerCase().includes(q) ||
						m.chef.toLowerCase().includes(q),
				)
			: models;
		return filtered.reduce(
			(acc, model) => {
				acc[model.chef] = acc[model.chef] || [];
				acc[model.chef].push(model);
				return acc;
			},
			{} as Record<string, Model[]>,
		);
	}, [models, search]);

	const hasResults = Object.keys(groupedModels).length > 0;

	const handleOpenChange = (nextOpen: boolean) => {
		setOpen(nextOpen);
		if (!nextOpen) setSearch("");
	};

	const chip = (
		<div
			className={cn(
				"inline-flex items-center gap-2 h-9 rounded-full px-3 bg-hover dark:bg-white/5 text-[13px] font-medium text-foreground transition-colors",
				!disabled &&
					"cursor-pointer hover:bg-petrol-tint dark:hover:bg-white/10",
			)}
		>
			{selected && !showAsUnavailable ? (
				<>
					<ModelSelectorLogo provider={selected.chefSlug} className="size-3" />
					<span className="truncate">{selected.name}</span>
				</>
			) : showAsUnavailable ? (
				// Bound to a model that is no longer offered (removed from the
				// catalog or disabled by an admin). Keep the binding visible —
				// a blank "Select model" would read as "not set".
				<span className="inline-flex items-center gap-1.5 text-warning dark:text-amber-400">
					<TriangleAlert className="size-3 shrink-0" />
					<span className="truncate">{unavailableLabel ?? value}</span>
					<span className="font-normal">· unavailable</span>
				</span>
			) : value ? (
				<span className="truncate">{unavailableLabel ?? value}</span>
			) : (
				<span className="text-meta dark:text-white/40">Select model</span>
			)}
			{!disabled && (
				<ChevronDown className="size-[15px] shrink-0 text-faint" />
			)}
		</div>
	);

	if (disabled) {
		return chip;
	}

	return (
		<>
			<button
				type="button"
				onClick={() => {
					setOpen(true);
				}}
			>
				{chip}
			</button>
			<SearchModal
				open={open}
				onOpenChange={handleOpenChange}
				title="Select a model"
				description="Choose the model running the instructions."
				searchPlaceholder="Search models"
				search={search}
				onSearchChange={setSearch}
				isEmpty={!hasResults}
				empty="No model by that name."
				grouped
			>
				{Object.entries(groupedModels).map(([chefName, chefModels]) => (
					<section key={chefName}>
						<ModalSectionLabel>{chefName}</ModalSectionLabel>
						<ModalList>
							{chefModels.map((model) => (
								<ModalRow
									key={model.id}
									figure={<ModelSelectorLogo provider={model.chefSlug} className="size-4" />}
									title={model.name}
									selected={value === model.id}
									onClick={() => {
										onChange(model.id);
										handleOpenChange(false);
									}}
									className="py-2.5"
								/>
							))}
						</ModalList>
					</section>
				))}
			</SearchModal>
		</>
	);
}
