"use client";

import { cn } from "@/lib/utils";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
	animate,
	AnimatePresence,
	motion,
	useMotionTemplate,
	useMotionValue,
	useReducedMotion,
	useTransform,
} from "motion/react";
import { AgentAvatar } from "@/components/ui/agent-avatar";

/* The first-run onboarding's stage, paced like setting up a new device:
 * no panel, just the glass backdrop, a companion, and steps that are spoken
 * before they are shown — the headline is written out word by word, then the
 * rest of the step is revealed from top to bottom. */

/**
 * The page, with the companion that stays through every step: it watches
 * the pointer, and hops each time the step changes (its own hop: the head
 * leaves the ground, the shadow stays). Everything sits straight on the
 * backdrop, in one column.
 */
export function OnboardingShell({
	step,
	companion = true,
	children,
}: {
	/** The current step's key — a change makes the companion hop. */
	step: string | null;
	/** The avatar above the step. The close does without: its own avatars
	 * arrive instead. Its place is kept, so nothing jumps when it leaves. */
	companion?: boolean;
	children: ReactNode;
}) {
	return (
		<div className="app-backdrop fixed inset-0 flex justify-center px-6">
			<main className="flex h-full w-full max-w-[680px] flex-col pt-[clamp(20px,5vh,72px)] pb-3">
				<div
					aria-hidden={!companion}
					className={cn(
						"transition-opacity duration-500",
						companion ? "opacity-100" : "opacity-0",
					)}
				>
					<AgentAvatar color="#00B894" size={112} motion hopOn={step} />
				</div>
				{children}
			</main>
		</div>
	);
}

/** One step at a time: the old one fades out before the new one speaks. */
export function StepSwap({ step, children }: { step: string; children: ReactNode }) {
	return (
		<div className="relative min-h-0 flex-1">
			{/* No `initial={false}`: it would also switch off the first step's
			    own entrance — its headline would be there before being said. */}
			<AnimatePresence mode="wait">
				<motion.div
					key={step}
					initial={{ opacity: 0 }}
					animate={{ opacity: 1, transition: { duration: 0.35 } }}
					exit={{ opacity: 0, transition: { duration: 0.3, ease: "easeIn" } }}
					className="absolute inset-0 flex flex-col"
				>
					{children}
				</motion.div>
			</AnimatePresence>
		</div>
	);
}

/* ── Pace ────────────────────────────────────────────────────────────── */

/** A breath before the first word, the beat between two words, the longer
 * one after a comma or a full stop, and the pause before the step shows. */
const LEAD_IN = 0.45;
const WORD_BEAT = 0.11;
const PAUSE_BEAT = 0.55;
const WORD_FADE = 0.6;
const AFTER_SPEECH = 0.5;

/**
 * A headline said word by word: each word fades in once, where it stays,
 * with a pause after punctuation. Unpaced (a step seen before, or reduced
 * motion), it is simply there.
 */
function Spoken({
	text,
	paced,
	onDone,
}: {
	text: string;
	paced: boolean;
	onDone: () => void;
}) {
	const { words, total } = useMemo(() => {
		let at = LEAD_IN;
		const timed = text.split(" ").map((word) => {
			const delay = at;
			at += /[,.!?]$/.test(word) ? PAUSE_BEAT : WORD_BEAT;
			return { word, delay };
		});
		return { words: timed, total: at };
	}, [text]);

	useEffect(() => {
		if (!paced) return;
		const timer = window.setTimeout(onDone, (total + AFTER_SPEECH) * 1000);
		return () => {
			window.clearTimeout(timer);
		};
		// onDone is the step's own setter; the speech must not restart with it.
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [paced, total]);

	if (!paced) return <>{text}</>;
	return (
		<>
			<span className="sr-only">{text}</span>
			<span aria-hidden="true">
				{words.map(({ word, delay }, i) => (
					<motion.span
						key={i}
						initial={{ opacity: 0, filter: "blur(6px)" }}
						animate={{ opacity: 1, filter: "blur(0px)" }}
						transition={{ delay, duration: WORD_FADE, ease: "easeOut" }}
						className="inline-block whitespace-pre"
					>
						{word}
						{i < words.length - 1 ? " " : ""}
					</motion.span>
				))}
			</span>
		</>
	);
}

/** How long the edge takes to cross the step, and how soft it is (share of
 * the height over which a line goes from hidden to fully there). */
const SWEEP_SECONDS = 1.4;
const EDGE = 0.3;

/**
 * Reveals its content from the top line to the last: a soft edge travels
 * down at a steady pace and each line appears once. Nothing moves.
 */
function Sweep({ children }: { children: ReactNode }) {
	const progress = useMotionValue(0);
	// Solid above the edge, clear below it; the edge starts above the content
	// and ends under it, so the first and last lines get the same fade.
	const top = useTransform(progress, (p) => `${(p * (1 + EDGE) - EDGE) * 100}%`);
	const bottom = useTransform(progress, (p) => `${p * (1 + EDGE) * 100}%`);
	const mask = useMotionTemplate`linear-gradient(to bottom, #000 ${top}, transparent ${bottom})`;
	// Once shown, the mask goes: a settled step is plain content again.
	const [settled, setSettled] = useState(false);

	useEffect(() => {
		const controls = animate(progress, 1, {
			duration: SWEEP_SECONDS,
			ease: [0.3, 0.15, 0.35, 1],
			onComplete: () => {
				setSettled(true);
			},
		});
		return () => {
			controls.stop();
		};
	}, [progress]);

	return (
		<motion.div
			style={{
				maskImage: settled ? "none" : mask,
				WebkitMaskImage: settled ? "none" : mask,
			}}
			className="flex min-h-0 flex-1 flex-col"
		>
			{children}
		</motion.div>
	);
}

/** What a step shows under what was said: what it means, the choices
 * (scrolling, fading out at the foot instead of meeting a rule) and the
 * step's actions. */
function StepBody({
	description,
	position,
	error,
	actions,
	children,
}: {
	description?: ReactNode;
	/** "1 of 3" */
	position?: string;
	error?: string | null;
	actions?: ReactNode;
	children: ReactNode;
}) {
	return (
		<>
			{description && (
				<p className="pb-5 text-[17px] leading-[1.5] text-pretty text-muted-foreground">
					{description}
				</p>
			)}
			<div className="flex min-h-0 flex-1 flex-col overflow-y-auto pb-8 [mask-image:linear-gradient(to_bottom,#000_calc(100%-40px),transparent)] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
				{children}
			</div>
			{(actions || error) && (
				<footer className="flex flex-wrap items-center gap-x-6 gap-y-1 py-3">
					{error ? (
						<p role="alert" className="text-[13.5px] font-medium text-destructive">
							{error}
						</p>
					) : (
						<span className="text-[13.5px] tabular-nums text-muted-foreground">
							{position}
						</span>
					)}
					<span className="ml-auto flex items-center gap-6">{actions}</span>
				</footer>
			)}
		</>
	);
}

type StepBodyProps = Parameters<typeof StepBody>[0];

/**
 * A step: the headline is said first; then the rest is revealed under it.
 * `paced` is for the first time the step is met — coming back to it shows it
 * at once. A `staged` step only owns its headline and description: what goes
 * under them is a series of OnboardingStages, each with its own body and actions.
 */
export function OnboardingStep({
	title,
	paced,
	staged = false,
	children,
	...body
}: {
	title: string;
	paced: boolean;
	staged?: boolean;
} & StepBodyProps) {
	const reduced = Boolean(useReducedMotion());
	const speak = paced && !reduced;
	const [spoken, setSpoken] = useState(!speak);

	return (
		<>
			<header className="pt-7 pb-5">
				<h1 className="text-[36px] leading-[1.08] font-semibold tracking-[-0.035em] text-balance text-foreground sm:text-[48px]">
					<Spoken
						text={title}
						paced={speak}
						onDone={() => {
							setSpoken(true);
						}}
					/>
				</h1>
			</header>
			{spoken &&
				(staged ? (
					<div className="flex min-h-0 flex-1 flex-col">
						{body.description && (
							<motion.p
								initial={speak ? { opacity: 0, filter: "blur(4px)" } : false}
								animate={{ opacity: 1, filter: "blur(0px)" }}
								transition={{ duration: 0.6, ease: "easeOut" }}
								className="pb-6 text-[17px] leading-[1.5] text-pretty text-muted-foreground"
							>
								{body.description}
							</motion.p>
						)}
						{children}
					</div>
				) : speak ? (
					<Sweep>
						<StepBody {...body}>{children}</StepBody>
					</Sweep>
				) : (
					<div className="flex min-h-0 flex-1 flex-col">
						<StepBody {...body}>{children}</StepBody>
					</div>
				))}
		</>
	);
}

/**
 * One stage of a staged step (a provider of the models step), under the
 * step's headline, which stays: a line is said, a `prelude` may play (it
 * calls `done` when the stage may show), then the stage's body is revealed.
 * Put the stages in a StepSwap, keyed, so one leaves before the next speaks.
 */
export function OnboardingStage({
	line,
	paced,
	prelude,
	children,
	...body
}: {
	line: string;
	paced: boolean;
	prelude?: (done: () => void) => ReactNode;
} & StepBodyProps) {
	const reduced = Boolean(useReducedMotion());
	const speak = paced && !reduced;
	const [said, setSaid] = useState(!speak);
	const [preluded, setPreluded] = useState(!speak || !prelude);

	return (
		<>
			<p className="pb-4 text-[24px] leading-[1.25] font-medium tracking-[-0.02em] text-foreground">
				<Spoken
					text={line}
					paced={speak}
					onDone={() => {
						setSaid(true);
					}}
				/>
			</p>
			<AnimatePresence mode="wait" initial={false}>
				{said && !preluded && prelude && (
					<motion.div
						key="prelude"
						initial={{ opacity: 0 }}
						animate={{ opacity: 1, transition: { duration: 0.3 } }}
						exit={{ opacity: 0, transition: { duration: 0.35, ease: "easeIn" } }}
						className="flex min-h-0 flex-1 flex-col"
					>
						{prelude(() => {
							setPreluded(true);
						})}
					</motion.div>
				)}
				{said &&
					preluded &&
					(speak ? (
						<Sweep key="body">
							<StepBody {...body}>{children}</StepBody>
						</Sweep>
					) : (
						<div key="body" className="flex min-h-0 flex-1 flex-col">
							<StepBody {...body}>{children}</StepBody>
						</div>
					))}
			</AnimatePresence>
		</>
	);
}

/** A step's body when there is nothing to choose from: one calm paragraph. */
export function OnboardingNote({ title, children }: { title: string; children: ReactNode }) {
	return (
		<div className="py-6">
			<p className="text-[15px] font-semibold text-foreground">{title}</p>
			<p className="mt-1.5 max-w-[480px] text-[14px] leading-6 text-pretty text-muted-foreground">
				{children}
			</p>
		</div>
	);
}
