import { describeSchedule, type Schedule } from "@/lib/triggers/schedule";

/** The schedule as a sentence opener: "Every day at 9:00 AM". */
export function scheduleSentence(schedule: Schedule): string {
	return schedule.kind === "raw"
		? `On the schedule ${schedule.cronExpression}`
		: describeSchedule(schedule).replace(" · ", " at ");
}

/** Plain-language recap of a trigger — a deterministic template, no LLM. */
export function describeTrigger(schedule: Schedule, agentName: string | null): string {
	return `${scheduleSentence(schedule)}, ${
		agentName ?? "the agent"
	} starts a fresh thread and runs these instructions on its own.`;
}
