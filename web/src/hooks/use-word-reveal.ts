import { useEffect, useRef, useState } from "react";

/** Reveal pace when caught up with the stream, in words per second. */
const BASE_WPS = 24;
/** Extra pace per word of lag, per second: the reveal closes a gap smoothly
 *  (time constant 1 / CATCH_UP s) instead of jumping to the stream. */
const CATCH_UP = 2.5;

// How many answers are still being revealed, and who is waiting for none.
let activeReveals = 0;
let waiters: (() => void)[] = [];

const flushWaiters = () => {
	if (activeReveals > 0) return;
	const ready = waiters;
	waiters = [];
	for (const run of ready) run();
};

/**
 * Run `callback` as soon as every answer on the page has shown its last
 * word (it then fades in alongside) — e.g. a completion sound that should
 * land when the text does, not when the stream ends. Runs on the next tick
 * when nothing is revealing.
 */
export function afterRevealsSettle(callback: () => void): void {
	waiters.push(callback);
	if (activeReveals === 0) setTimeout(flushWaiters, 0);
}

/** Stream quiet for this long: what was held back (a trailing word, an
 *  unstable markdown line) is shown. Longer than the gap between chunks of
 *  one word, shorter than a model pausing to write a tool call. */
const SETTLE_MS = 150;

const WORD = /\S+/g;

const wordEnds = (text: string): number[] =>
	Array.from(text.matchAll(WORD), (m) => m.index + m[0].length);

/** A line that, so far, is only block syntax: it may still turn into a list
 *  item, heading, quote, fence or setext underline, so it renders as raw
 *  characters now and is redrawn as structure later. */
const MARKER_ONLY = /^\s*(?:[-*+_=]+|\d+[.)]?|#{1,6}|>|[`~]{1,3})\s*$/;
const TABLE_ROW = /^\s*\|/;
const TABLE_SEPARATOR = /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/;

/**
 * The part of a still-streaming markdown answer that will not be redrawn as
 * something else once more text arrives. Markdown decides some blocks only
 * after the fact — a `|` header row is a paragraph until its `|---|`
 * separator lands, a lone `-` is a dash until text follows it — and showing
 * them early makes the answer appear to delete text and retype it. Held
 * back: a trailing line that is only block syntax so far, an incomplete
 * table row, and table lines still waiting for their separator.
 */
export function stableMarkdownPrefix(text: string): string {
	const lines = text.split("\n");
	const current = lines.pop() ?? "";
	const holdCurrent = TABLE_ROW.test(current) || MARKER_ONLY.test(current);
	let keep = holdCurrent ? text.length - current.length : text.length;

	if (current === "" || holdCurrent) {
		let start = lines.length;
		while (start > 0 && TABLE_ROW.test(lines[start - 1])) start--;
		const block = lines.slice(start);
		const separated = block.length >= 2 && TABLE_SEPARATOR.test(block[1]);
		if (block.length > 0 && !separated) {
			keep = lines.slice(0, start).reduce((n, line) => n + line.length + 1, 0);
		}
	}
	return text.slice(0, keep);
}

/**
 * Release streamed text one word at a time, at a steady pace that speeds up
 * smoothly while it is behind — so the words reach the page evenly, never in
 * the bursts the stream delivers them in. Paired with a per-word fade
 * (`rehypeRevealWords`), the answer surfaces instead of jumping in.
 *
 * Text already complete on mount (history, a reload) is returned as is: the
 * decision is taken once, on mount. While streaming, a trailing word is held
 * back until whitespace follows it, so a half-received word never shows, and
 * each step shows only its `stableMarkdownPrefix` — until the stream goes
 * quiet for `SETTLE_MS` (the model finished its sentence and is, say,
 * writing a tool call), when everything received so far is shown.
 */
export function useWordReveal(text: string, streaming: boolean): string {
	const [paced] = useState(streaming);
	const [shown, setShown] = useState("");
	const latest = useRef({ text, streaming });
	const changedAt = useRef(0);
	const count = useRef(0);
	const budget = useRef(0);
	const raf = useRef<number | null>(null);

	useEffect(() => {
		if (text !== latest.current.text) changedAt.current = performance.now();
		latest.current = { text, streaming };
		if (!paced || raf.current !== null) return;

		let last = performance.now();
		const tick = (now: number) => {
			const { text: target, streaming: live } = latest.current;
			const ends = wordEnds(target);
			const settled = !live || now - changedAt.current >= SETTLE_MS;
			const complete =
				settled || /\s$/.test(target) ? ends.length : Math.max(0, ends.length - 1);
			const lag = complete - count.current;

			if (lag <= 0) {
				if (settled) {
					// Nothing new for now: show all of it, held-back parts included.
					setShown(target);
					raf.current = null; // the next text change restarts the loop
					return;
				}
				// Something is held back: keep watching until the stream settles.
				last = now;
				raf.current = requestAnimationFrame(tick);
				return;
			}

			budget.current += ((now - last) / 1000) * (BASE_WPS + lag * CATCH_UP);
			last = now;
			const step = Math.min(lag, Math.floor(budget.current));
			if (step > 0) {
				budget.current -= step;
				count.current += step;
				// Words are cut at whitespace, which can split markdown (a bare
				// `-`, half a table): show only what will not be redrawn.
				setShown(stableMarkdownPrefix(target.slice(0, ends[count.current - 1])));
			}
			raf.current = requestAnimationFrame(tick);
		};
		raf.current = requestAnimationFrame(tick);
	}, [text, streaming, paced]);

	// Count this answer as revealing while text is still coming or still
	// catching up; the last one to finish releases `afterRevealsSettle`.
	const revealing = paced && (streaming || shown !== text);
	useEffect(() => {
		if (!revealing) return;
		activeReveals += 1;
		return () => {
			activeReveals -= 1;
			flushWaiters();
		};
	}, [revealing]);

	useEffect(
		() => () => {
			if (raf.current !== null) cancelAnimationFrame(raf.current);
			// Reset, or a remount (React strict mode runs effects twice) would
			// see a "running" loop that no longer exists and never start one.
			raf.current = null;
		},
		[],
	);

	return paced ? shown : text;
}
