"use client";

import {
	createContext,
	useContext,
	useEffect,
	useMemo,
	useState,
	type ReactNode,
} from "react";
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

/* The first-run onboarding's stage, paced like setting up a new device: one
 * frosted panel on the glass backdrop, a companion, and steps that are
 * spoken before they are shown — the companion comes to the middle of the
 * panel and the headline is written out under it word by word; then both
 * rise to the top and the rest of the step is revealed from top to bottom. */

/** Lets the step on stage say whether its headline is still being spoken
 * (companion and headline in the middle) or has been (both at the top). */
const SpeakingContext = createContext<(speaking: boolean) => void>(() => {});

/** How long the companion and the headline take to travel between the middle
 * and the top, and how far down "the middle" is: the share of the free height
 * left above them (the step takes 1 below). */
const RISE_SECONDS = 0.9;
const MIDDLE = 0.72;
const GLIDE = [0.32, 0.72, 0, 1] as const;

/**
 * The panel, with the companion that stays through every step: it watches
 * the pointer, hops each time the step changes (its own hop: the head leaves
 * the ground, the shadow stays), and stands in the middle of the panel while
 * a headline is spoken.
 */
export function OnboardingShell({
	step,
	children,
}: {
	/** The current step's key — a change makes the companion hop. */
	step: string | null;
	children: ReactNode;
}) {
	const reduced = Boolean(useReducedMotion());
	// Starts in the middle: the first headline is spoken there too.
	const [speaking, setSpeaking] = useState(!reduced);

	return (
		<div className="app-backdrop fixed inset-0 flex justify-center px-4 py-6 sm:py-10">
			<main className="glass-panel flex h-full w-full max-w-[720px] flex-col overflow-hidden rounded-[24px]">
				{/* The air above the companion: all of it while it speaks, none after. */}
				<motion.div
					aria-hidden="true"
					initial={false}
					animate={{ flexGrow: speaking && !reduced ? MIDDLE : 0 }}
					transition={{ duration: RISE_SECONDS, ease: GLIDE }}
					className="min-h-0 basis-0"
				/>
				<div className="px-7 pt-8 sm:px-10">
					<AgentAvatar color="#00B894" size={64} motion hopOn={step} />
				</div>
				<SpeakingContext value={setSpeaking}>{children}</SpeakingContext>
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

/** A breath before the first word (the companion is on its way down), the beat between two words, the longer
 * one after a comma or a full stop, and the pause before the step shows. */
const LEAD_IN = 0.8;
const WORD_BEAT = 0.11;
const PAUSE_BEAT = 0.55;
const WORD_FADE = 0.6;
const AFTER_SPEECH = 0.7;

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
 * down at a steady pace and each line appears once. Nothing moves. `delay`
 * holds it back while the headline is still on its way up.
 */
function Sweep({ delay, children }: { delay: number; children: ReactNode }) {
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
			delay,
			duration: SWEEP_SECONDS,
			ease: [0.3, 0.15, 0.35, 1],
			onComplete: () => {
				setSettled(true);
			},
		});
		return () => {
			controls.stop();
		};
	}, [progress, delay]);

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

/**
 * A step: the headline is said first, in the middle of the panel; then it
 * rises and what it means, the choices (scrolling) and the step's actions
 * are revealed under it. `paced` is for
 * the first time the step is met — coming back to it shows it at once.
 */
export function OnboardingStep({
	title,
	description,
	position,
	error,
	actions,
	paced,
	children,
}: {
	title: string;
	description?: ReactNode;
	/** "1 of 3" */
	position?: string;
	error?: string | null;
	actions?: ReactNode;
	paced: boolean;
	children: ReactNode;
}) {
	const reduced = Boolean(useReducedMotion());
	const speak = paced && !reduced;
	const [spoken, setSpoken] = useState(!speak);
	// While it is spoken, the headline stands in the middle with the companion.
	const setSpeaking = useContext(SpeakingContext);
	useEffect(() => {
		setSpeaking(!spoken);
	}, [spoken, setSpeaking]);

	const rest = (
		<>
			{description && (
				<p className="max-w-[540px] px-7 pb-6 text-[15px] leading-6 text-pretty text-muted-foreground sm:px-10">
					{description}
				</p>
			)}
			<div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-7 pb-6 [scrollbar-width:none] sm:px-10 [&::-webkit-scrollbar]:hidden">
				{children}
			</div>
			{(actions || error) && (
				<footer className="flex flex-wrap items-center gap-x-6 gap-y-1 border-t border-hover px-7 py-4 sm:px-10 dark:border-white/5">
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

	return (
		<>
			<header className="px-7 pt-5 pb-4 sm:px-10">
				<h1 className="max-w-[600px] text-[30px] leading-[1.15] font-semibold tracking-[-0.03em] text-balance text-foreground">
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
				(speak ? (
					<Sweep delay={RISE_SECONDS * 0.7}>{rest}</Sweep>
				) : (
					<div className="flex min-h-0 flex-1 flex-col">{rest}</div>
				))}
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
