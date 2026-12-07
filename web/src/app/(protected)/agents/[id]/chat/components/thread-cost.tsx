import type { ThreadCost } from "@/lib/api/resources/thread-costs";

/** Pill amount: two decimals, `< 0.01$` (thin space) under a cent. */
export function formatPillCost(amount: string): string {
	const value = Number(amount);
	return value > 0 && value < 0.01 ? "<\u20090.01$" : `${value.toFixed(2)}$`;
}

/** Hover amount: the exact value (up to 10 decimals; the API may send `0E-7`). */
export function formatExactCost(amount: string): string {
	return `${Number(amount).toLocaleString("en-US", { maximumFractionDigits: 10 })}$`;
}

/** The thread's cost so far, then tokens and cost per kind. */
export function CostBreakdown({ cost }: { cost: ThreadCost }) {
	const rows = [
		["Input", cost.usageDetails.input, cost.costDetails.input],
		["Cached input", cost.usageDetails.inputCacheRead, cost.costDetails.inputCacheRead],
		["Cache write", cost.usageDetails.inputCacheCreation, cost.costDetails.inputCacheCreation],
		["Output", cost.usageDetails.output, cost.costDetails.output],
	] as const;
	return (
		<div className="text-[12px]">
			<p className="mb-2 flex items-baseline justify-between gap-4 text-[13px]">
				<span className="font-semibold text-foreground">This conversation</span>
				<span className="tabular-nums font-semibold">{formatPillCost(cost.knownCost)}</span>
			</p>
			<table className="w-full tabular-nums">
				<thead>
					<tr className="text-meta">
						<th className="pb-1 text-left font-medium" />
						<th className="pb-1 text-right font-medium">Tokens</th>
						<th className="pb-1 pl-4 text-right font-medium">Cost</th>
					</tr>
				</thead>
				<tbody>
					{rows.map(([label, tokens, amount]) => (
						<tr key={label}>
							<td className="py-0.5 text-subtle">{label}</td>
							<td className="py-0.5 text-right">{tokens.toLocaleString("en-US")}</td>
							<td className="py-0.5 pl-4 text-right tabular-nums">{formatExactCost(amount)}</td>
						</tr>
					))}
					<tr className="border-t border-border font-semibold">
						<td className="pt-1.5">Total</td>
						<td className="pt-1.5 text-right">
							{cost.usageDetails.total.toLocaleString("en-US")}
						</td>
						<td className="pt-1.5 pl-4 text-right tabular-nums">
							{formatExactCost(cost.costDetails.total)}
						</td>
					</tr>
				</tbody>
			</table>
		</div>
	);
}
