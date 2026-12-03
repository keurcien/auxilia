"use client";

import { useCallback, useState, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import type { FilterFacet, FilterOption } from "@/components/ui/filter-menu";

/** One filter kind of a list: the values it reads off an item, and how a
 * value reads in the menu. A facet keeps the items carrying any of its
 * selected values; facets narrow each other. */
export interface Facet<T> {
	/** Also the query param holding the selection. */
	key: string;
	label: string;
	values: (item: T) => string[];
	describe: (value: string) => { label: string; icon?: ReactNode };
	/** Values offered even when no item in scope carries them. */
	always?: string[];
	/** What the facet applies while nothing is picked (e.g. hide archived). */
	fallback?: string[];
	/** Menu order by value; values not listed follow alphabetically. */
	order?: string[];
	/** How a facet in use reads under the search; names joined by default. */
	renderActive?: (values: string[]) => ReactNode;
}

export interface ActiveFilter {
	id: string;
	label: string;
	value: ReactNode;
	title: string;
	remove: () => void;
}

/**
 * Faceted filtering for a workspace list (Agents, MCP servers). `scope` is
 * what the search allows; the facets narrow it further. Each facet's
 * selection is kept in the URL as comma-separated values, so a filtered list
 * can be shared as a link.
 */
export function useFacetedFilter<T>(facets: Facet<T>[], scope: T[]) {
	const searchParams = useSearchParams();
	const [selection, setSelection] = useState<Record<string, string[]>>(() =>
		Object.fromEntries(
			facets.map(({ key }) => {
				const raw = searchParams.get(key);
				return [key, raw ? raw.split(",") : []];
			}),
		),
	);

	const setFacet = useCallback((key: string, values: string[]) => {
		setSelection((prev) => ({ ...prev, [key]: values }));
		const url = new URL(window.location.href);
		if (values.length > 0) url.searchParams.set(key, values.join(","));
		else url.searchParams.delete(key);
		window.history.replaceState(null, "", url);
	}, []);

	const picked = (key: string) => selection[key] ?? [];
	/** The values a facet applies: what is picked, else its fallback. */
	const applied = (facet: Facet<T>) => {
		const values = picked(facet.key);
		return values.length > 0 ? values : (facet.fallback ?? []);
	};

	const passes = (item: T, except?: string) =>
		facets.every((facet) => {
			const values = applied(facet);
			if (facet.key === except || values.length === 0) return true;
			return facet.values(item).some((v) => values.includes(v));
		});

	const visible = scope.filter((item) => passes(item));
	const filtering = facets.some(({ key }) => picked(key).length > 0);
	const clear = () => {
		for (const { key } of facets) setFacet(key, []);
	};

	// Each menu lists the values found in scope, counted with the other menus
	// applied, so a count says what picking it would show.
	const optionsFor = (facet: Facet<T>): FilterOption[] => {
		const counts = new Map<string, number>();
		for (const item of scope) {
			for (const value of facet.values(item)) {
				if (!counts.has(value)) counts.set(value, 0);
			}
		}
		for (const value of [...(facet.always ?? []), ...picked(facet.key)]) {
			if (!counts.has(value)) counts.set(value, 0);
		}
		for (const item of scope) {
			if (!passes(item, facet.key)) continue;
			for (const value of new Set(facet.values(item))) {
				counts.set(value, (counts.get(value) ?? 0) + 1);
			}
		}
		const order = facet.order ?? [];
		const rank = (value: string) => {
			const i = order.indexOf(value);
			return i === -1 ? order.length : i;
		};
		return [...counts]
			.map(([value, count]) => ({ value, count, ...facet.describe(value) }))
			.sort(
				(a, b) =>
					rank(a.value) - rank(b.value) || a.label.localeCompare(b.label),
			);
	};

	const menu: FilterFacet[] = facets.map((facet) => ({
		key: facet.key,
		label: facet.label,
		options: optionsFor(facet),
		selected: picked(facet.key),
		onChange: (values) => {
			setFacet(facet.key, values);
		},
	}));

	// One entry per facet in use; `remove` clears that facet.
	const active: ActiveFilter[] = facets
		.filter(({ key }) => picked(key).length > 0)
		.map((facet) => {
			const values = picked(facet.key);
			const names = values.map((v) => facet.describe(v).label).join(", ");
			return {
				id: facet.key,
				label: facet.label,
				value: facet.renderActive?.(values) ?? names,
				title: names,
				remove: () => {
					setFacet(facet.key, []);
				},
			};
		});

	return { visible, menu, active, filtering, clear, applied };
}
