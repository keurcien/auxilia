"use client";

import { useEffect, useState } from "react";
import { motion } from "motion/react";
import { Check, TriangleAlert } from "lucide-react";
import { ModelSelectorLogo } from "@/components/ai-elements/model-selector";
import { RoundFigure } from "@/components/layout/settings-ui";
import { Shimmer } from "@/components/ai-elements/shimmer";
import type { ProviderKeyCheck } from "@/types/models";

/* Pace, in ms: how long a check is shown at least (a fast answer still
 * reads as a check), and how long its result rests before the models show. */
const MIN_CHECK = 1300;
const RESULT_REST = 1100;

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function plural(count: number): string {
	return `${count} model${count === 1 ? "" : "s"} available`;
}

/** What a check's answer means, in one line. */
function outcome(label: string, modelCount: number, check: ProviderKeyCheck) {
	switch (check.status) {
		case "valid":
			return { ok: true, text: `API key valid · ${plural(modelCount)}` };
		case "unchecked":
			// Credentials exist but can't be probed: say so, claim nothing more.
			return { ok: null, text: `Key found, not checked · ${plural(modelCount)}` };
		case "invalid":
			return { ok: false, text: "The API key was rejected" };
		case "unreachable":
			return { ok: false, text: `Couldn't reach ${label} to check the key` };
		case "unconfigured":
			return { ok: null, text: "No API key set" };
	}
}

/**
 * A provider step's opening: its API key is checked for real (the request,
 * `check`, is already in flight) while a line says so, the answer is shown,
 * and then `onDone` lets the provider's models appear.
 */
export function ProviderCheck({
	provider,
	label,
	modelCount,
	check,
	onDone,
}: {
	provider: string;
	label: string;
	modelCount: number;
	check: Promise<ProviderKeyCheck>;
	onDone: () => void;
}) {
	const [answer, setAnswer] = useState<ProviderKeyCheck | null>(null);

	useEffect(() => {
		let cancelled = false;
		void (async () => {
			const [result] = await Promise.all([check, wait(MIN_CHECK)]);
			if (cancelled) return;
			setAnswer(result);
			await wait(RESULT_REST);
			if (!cancelled) onDone();
		})();
		return () => {
			cancelled = true;
		};
		// Runs once: the check is fixed for the step.
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, []);

	const result = answer ? outcome(label, modelCount, answer) : null;
	return (
		<div className="flex items-center gap-4" aria-live="polite">
			<RoundFigure>
				<ModelSelectorLogo provider={provider} className="size-[18px]" />
			</RoundFigure>
			<span className="flex min-h-7 items-center text-[17px] text-muted-foreground">
				{result ? (
					<motion.span
						initial={{ opacity: 0, filter: "blur(4px)" }}
						animate={{ opacity: 1, filter: "blur(0px)" }}
						transition={{ duration: 0.4, ease: "easeOut" }}
						className={
							result.ok === false
								? "flex items-center gap-2 text-destructive"
								: "flex items-center gap-2 text-foreground"
						}
					>
						{result.ok === true && (
							<Check className="size-4 text-petrol dark:text-panel-terminal" />
						)}
						{result.ok === false && <TriangleAlert className="size-4" />}
						{result.text}
					</motion.span>
				) : (
					<Shimmer duration={1.6}>
						{`Checking the ${label} API key and available models…`}
					</Shimmer>
				)}
			</span>
		</div>
	);
}
