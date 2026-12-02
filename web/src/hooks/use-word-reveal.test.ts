import { act, renderHook } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	afterRevealsSettle,
	stableMarkdownPrefix,
	useWordReveal,
} from "./use-word-reveal";

describe("useWordReveal", () => {
	beforeEach(() => {
		vi.useFakeTimers({
			toFake: ["requestAnimationFrame", "cancelAnimationFrame", "performance"],
		});
	});
	afterEach(() => {
		vi.useRealTimers();
	});

	const ms = (n: number) => {
		act(() => {
			vi.advanceTimersByTime(n);
		});
	};

	it("returns complete text as is", () => {
		const { result } = renderHook(() => useWordReveal("Already written.", false));
		expect(result.current).toBe("Already written.");
	});

	it("releases a burst word by word, never mid-word — under StrictMode", () => {
		const { result, rerender } = renderHook(
			({ text, streaming }: { text: string; streaming: boolean }) =>
				useWordReveal(text, streaming),
			{ initialProps: { text: "", streaming: true }, wrapper: StrictMode },
		);
		const burst = "one two three four five six seven eight nine ten elev";
		rerender({ text: burst, streaming: true });

		ms(100);
		const early = result.current;
		expect(early.length).toBeGreaterThan(0);
		expect(early.split(" ").length).toBeLessThan(10);
		expect(burst.startsWith(early)).toBe(true);
		expect(burst.split(" ")).toContain(early.split(" ").at(-1));

		// The trailing word is held back while the stream is still busy…
		expect(early).not.toContain("elev");
		ms(5000);
		// …and shown once it has gone quiet.
		expect(result.current).toBe(burst);

		rerender({ text: `${burst}en.`, streaming: false });
		ms(1000);
		expect(result.current).toBe(`${burst}en.`);
	});
});

describe("stableMarkdownPrefix", () => {
	it("holds a line that is only a list marker so far", () => {
		expect(stableMarkdownPrefix("Light, ~1.6 kg\n-")).toBe("Light, ~1.6 kg\n");
		expect(stableMarkdownPrefix("Light, ~1.6 kg\n- Vec")).toBe("Light, ~1.6 kg\n- Vec");
		expect(stableMarkdownPrefix("Intro\n12")).toBe("Intro\n");
	});

	it("holds table lines until the separator row arrives", () => {
		const header = "Compare:\n\n| Model | Weight |\n";
		expect(stableMarkdownPrefix(header)).toBe("Compare:\n\n");
		expect(stableMarkdownPrefix(`${header}| --- | -`)).toBe("Compare:\n\n");
		expect(stableMarkdownPrefix(`${header}| --- | --- |\n`)).toBe(
			`${header}| --- | --- |\n`,
		);
	});

	it("releases table rows only once complete", () => {
		const table = "| A | B |\n| - | - |\n";
		expect(stableMarkdownPrefix(`${table}| Aurora | 1.`)).toBe(table);
		expect(stableMarkdownPrefix(`${table}| Aurora | 1.6 |\nDone`)).toBe(
			`${table}| Aurora | 1.6 |\nDone`,
		);
	});

	it("leaves plain prose alone", () => {
		expect(stableMarkdownPrefix("There were **1,284 orders** last")).toBe(
			"There were **1,284 orders** last",
		);
	});
});

describe("useWordReveal — markdown it splits", () => {
	beforeEach(() => {
		vi.useFakeTimers({
			toFake: ["requestAnimationFrame", "cancelAnimationFrame", "performance"],
		});
	});
	afterEach(() => {
		vi.useRealTimers();
	});

	it("never shows a bare list marker or an unseparated table header", () => {
		const text =
			"Key points:\n- Aeris is light\n- Borealis is fast\n\n| Model | Weight |\n| --- | --- |\n| Aeris | 1 kg |\nEnd ";
		const { result, rerender } = renderHook(
			({ t }: { t: string }) => useWordReveal(t, true),
			{ initialProps: { t: "" } },
		);
		rerender({ t: text });
		const seen = new Set<string>();
		for (let i = 0; i < 400; i++) {
			act(() => {
				vi.advanceTimersByTime(16);
			});
			seen.add(result.current);
		}
		for (const shown of seen) {
			expect(shown).not.toMatch(/\n-\s*$/);
			if (shown.includes("| Model")) expect(shown).toContain("| --- |");
		}
	});
});

describe("useWordReveal — stream goes quiet", () => {
	beforeEach(() => {
		vi.useFakeTimers({
			toFake: ["requestAnimationFrame", "cancelAnimationFrame", "performance"],
		});
	});
	afterEach(() => {
		vi.useRealTimers();
	});

	it("shows the held trailing word once nothing new arrives", () => {
		const { result, rerender } = renderHook(
			({ t }: { t: string }) => useWordReveal(t, true),
			{ initialProps: { t: "" } },
		);
		rerender({ t: "I'll look up the leave policy in Notion for you" });
		act(() => {
			vi.advanceTimersByTime(100);
		});
		act(() => {
			vi.advanceTimersByTime(2000); // the model is writing a tool call
		});
		expect(result.current).toBe("I'll look up the leave policy in Notion for you");
	});

	it("still holds a word cut between two quick chunks", () => {
		const { result, rerender } = renderHook(
			({ t }: { t: string }) => useWordReveal(t, true),
			{ initialProps: { t: "" } },
		);
		rerender({ t: "Looking it up for yo" });
		act(() => {
			vi.advanceTimersByTime(80);
		});
		expect(result.current).not.toMatch(/yo$/);
		rerender({ t: "Looking it up for you now" });
		act(() => {
			vi.advanceTimersByTime(2000);
		});
		expect(result.current).toBe("Looking it up for you now");
	});
});

describe("afterRevealsSettle", () => {
	beforeEach(() => {
		vi.useFakeTimers({
			toFake: [
				"requestAnimationFrame",
				"cancelAnimationFrame",
				"performance",
				"setTimeout",
				"clearTimeout",
			],
		});
	});
	afterEach(() => {
		vi.useRealTimers();
	});

	it("waits for the last word to be shown, not for the stream end", () => {
		const text = "one two three four five six seven eight nine ten eleven twelve.";
		const { result, rerender } = renderHook(
			({ t, live }: { t: string; live: boolean }) => useWordReveal(t, live),
			{ initialProps: { t: "", live: true } },
		);
		rerender({ t: text, live: true });
		act(() => {
			vi.advanceTimersByTime(50);
		});
		// The run ends while the reveal is still behind.
		rerender({ t: text, live: false });
		const chime = vi.fn();
		afterRevealsSettle(chime);
		act(() => {
			vi.advanceTimersByTime(100);
		});
		expect(chime).not.toHaveBeenCalled();
		// Frame-sized steps: React runs effects (the "done revealing" signal)
		// when each act() ends, not in the middle of one long timer jump.
		let frames = 0;
		while (result.current !== text && frames < 400) {
			expect(chime).not.toHaveBeenCalled();
			act(() => {
				vi.advanceTimersByTime(16);
			});
			frames++;
		}
		// The frame that shows the last word rings it.
		expect(chime).toHaveBeenCalledTimes(1);
	});

	it("still fires when nothing is revealing", () => {
		const chime = vi.fn();
		afterRevealsSettle(chime);
		vi.advanceTimersByTime(0);
		expect(chime).toHaveBeenCalledTimes(1);
	});
});
