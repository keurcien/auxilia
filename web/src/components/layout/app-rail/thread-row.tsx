"use client";

import Image from "next/image";
import Link from "next/link";
import { AlarmClock, AlertCircle, Loader2 } from "lucide-react";

import { cn } from "@/lib/utils";
import { formatRunAt } from "@/lib/triggers/schedule";
import { AgentAvatar } from "@/components/ui/agent-avatar";
import type { Thread } from "@/types/threads";

/** Compact relative time: now, 5m, 2h, 3d, 4w. */
export function shortTimeAgo(dateStr: string): string {
	const seconds = Math.floor((Date.now() - new Date(dateStr).getTime()) / 1000);
	if (seconds < 60) return "now";
	const minutes = Math.floor(seconds / 60);
	if (minutes < 60) return `${minutes}m`;
	const hours = Math.floor(minutes / 60);
	if (hours < 24) return `${hours}h`;
	const days = Math.floor(hours / 24);
	if (days < 7) return `${days}d`;
	return `${Math.floor(days / 7)}w`;
}

/**
 * A thread's title, its agent (several agents can share one avatar, so the
 * name is what tells them apart) and its hover subtitle (agent, or firing time).
 */
export function threadLabels(thread: Thread): {
	title: string;
	agent: string | null;
	subtitle: string | null;
} {
	// Trigger threads are titled by the trigger name (stored as
	// first_message_content); the firing time moves to the subtitle.
	const firedAt =
		thread.source === "trigger"
			? formatRunAt(thread.createdAt, Intl.DateTimeFormat().resolvedOptions().timeZone)
			: null;
	const agent = thread.agentArchived ? "Archived agent" : thread.agentName;
	return {
		title: thread.firstMessageContent ?? firedAt ?? "Untitled conversation",
		agent,
		subtitle: thread.agentArchived ? agent : (firedAt ?? agent),
	};
}

export function threadHref(thread: Thread): string {
	return `/agents/${thread.agentId}/chat/${thread.id}`;
}

interface ThreadRowProps {
	thread: Thread;
	/** Right-hand label: a relative time, a weekday or a date. */
	when: string;
	active?: boolean;
	running?: boolean;
	onNavigate?: () => void;
	className?: string;
	/**
	 * Where the agent name goes: under the title (narrow lists), beside the
	 * time, or nowhere (a list that is all one agent's).
	 */
	agentPlacement?: "below" | "inline" | "none";
	/**
	 * Prefetch the thread's route. Off by default (a long list would fire a
	 * request per row); a short list turns it on so opening a thread commits
	 * in one go and its view transition can run.
	 */
	prefetch?: boolean;
}

/** One thread as a link row: avatar, title, status, time. */
export function ThreadRow({
	thread,
	when,
	active = false,
	running = false,
	onNavigate,
	className,
	agentPlacement = "below",
	prefetch = false,
}: ThreadRowProps) {
	const { title, agent, subtitle } = threadLabels(thread);
	const failed = thread.lastRunStatus === "error" || thread.lastRunStatus === "timeout";
	// Running, failed and Slack marks, beside the time.
	const status = (
		<>
			{running ? (
				<Loader2 aria-label="Running" className="size-3 animate-spin text-subtle" />
			) : (
				failed && (
					<AlertCircle aria-label="Last run failed" className="size-3 text-destructive">
						<title>Last run failed</title>
					</AlertCircle>
				)
			)}
			{thread.source === "slack" && (
				<Image
					src="https://pub-7a6e8912b3c448b8a8bfa47a0363f7bc.r2.dev/assets/icons/slack.png"
					alt="Slack"
					height={12}
					width={12}
					className="size-3"
					title="Thread initiated in Slack"
				/>
			)}
		</>
	);
	return (
		<Link
			href={threadHref(thread)}
			prefetch={prefetch}
			title={subtitle ?? undefined}
			onClick={onNavigate}
			aria-current={active ? "page" : undefined}
			className={cn(
				"flex min-w-0 items-center gap-2.5 rounded-xl px-2.5 py-2 text-[14px] text-subtle transition-colors hover:bg-hover dark:hover:bg-white/5",
				active && "bg-raised text-foreground shadow-thumb dark:bg-white/10",
				className,
			)}
		>
			<span className="flex w-7 shrink-0 items-center justify-center">
				{thread.source === "trigger" ? (
					<span
						title="Started by a trigger"
						className="flex size-7 items-center justify-center rounded-full bg-track"
					>
						<AlarmClock className="size-3.5 text-subtle" />
					</span>
				) : (
					<AgentAvatar color={thread.agentColor} emoji={thread.agentEmoji} size="xs" />
				)}
			</span>
			{agentPlacement === "below" ? (
				<span className="flex min-w-0 flex-1 flex-col text-left">
					<span className={cn("truncate leading-5", active && "font-medium")}>{title}</span>
					{agent && <span className="truncate text-[12.5px] leading-4 text-meta">{agent}</span>}
				</span>
			) : (
				<span className={cn("min-w-0 flex-1 truncate text-left", active && "font-medium")}>
					{title}
				</span>
			)}
			{agentPlacement === "below" ? (
				// Time on the title's line, status icons on the agent's.
				<span className="flex shrink-0 flex-col items-end self-start">
					<span className="tabular-nums text-[12px] leading-5 text-meta">{when}</span>
					<span className="flex h-4 items-center gap-1.5">
						{status}
					</span>
				</span>
			) : (
				<span className="flex shrink-0 items-center gap-1.5">
					{agentPlacement === "inline" && agent && (
						<span className="max-w-48 truncate text-[13px] text-meta">{agent} ·</span>
					)}
					{status}
					<span className="tabular-nums text-[12px] text-meta">
						{when}
					</span>
				</span>
			)}
		</Link>
	);
}
