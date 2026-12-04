"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { SECTION_LIST } from "@/components/editor/document-section";
import * as triggersApi from "@/lib/api/resources/triggers";
import { getApiErrorMessage } from "@/lib/api/errors";
import { formatRunAt } from "@/lib/triggers/schedule";

interface NextRunsCardProps {
	/** null = nothing to preview yet (incomplete schedule). */
	cronExpression: string | null;
	timezone: string;
	className?: string;
}

/**
 * Upcoming firings for a cron/timezone pair, computed by the backend
 * preview endpoint — the ground truth for whatever the builder produced.
 * A 400 here doubles as pre-save schedule validation.
 */
export default function NextRunsCard({
	cronExpression,
	timezone,
	className,
}: NextRunsCardProps) {
	const [runs, setRuns] = useState<string[]>([]);
	const [error, setError] = useState<string | null>(null);
	const requestSeqRef = useRef(0);

	useEffect(() => {
		const seq = ++requestSeqRef.current;
		const timer = setTimeout(
			() => {
				if (!cronExpression) {
					if (requestSeqRef.current === seq) {
						setRuns([]);
						setError(null);
					}
					return;
				}
				triggersApi
					.previewSchedule(cronExpression, timezone)
					.then((preview) => {
						if (requestSeqRef.current !== seq) return;
						setRuns(preview.nextRunAts);
						setError(null);
					})
					.catch((err: unknown) => {
						if (requestSeqRef.current !== seq) return;
						setRuns([]);
						setError(
							getApiErrorMessage(err, "This schedule can't be computed."),
						);
					});
			},
			cronExpression ? 400 : 0,
		);
		return () => {
			clearTimeout(timer);
		};
	}, [cronExpression, timezone]);

	return (
		<div
			className={cn(
				"flex flex-col",
				// Rows straight on the page, like the page's other lists.
				runs.length > 0 && !error && cronExpression && SECTION_LIST,
				className,
			)}
		>
			{!cronExpression && (
				<p className="text-[13px] text-muted-foreground">
					Pick a schedule to preview upcoming runs.
				</p>
			)}
			{cronExpression && error && (
				<p className="text-[13px] font-medium text-destructive">
					{error}
				</p>
			)}
			{cronExpression &&
				!error &&
				runs.map((iso, index) => (
					<div
						key={iso}
						className="flex items-center gap-3 py-3"
					>
						<span
							className={cn(
								"flex items-center justify-center size-[30px] shrink-0 rounded-full",
								index === 0
									? "bg-petrol-tint dark:bg-white/10"
									: "bg-hover dark:bg-white/5",
							)}
						>
							<span
								className={cn(
									"size-[7px] rounded-full",
									index === 0 ? "bg-petrol" : "bg-faint",
								)}
							/>
						</span>
						<span
							className={cn(
								"text-[14px]",
								index === 0
									? "font-semibold text-foreground"
									: "font-medium text-body dark:text-white/70",
							)}
						>
							{formatRunAt(iso, timezone)}
						</span>
					</div>
				))}
		</div>
	);
}
