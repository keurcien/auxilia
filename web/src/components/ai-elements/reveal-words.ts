import type { Element, ElementContent, Root } from "hast";
import { defaultRehypePlugins } from "streamdown";

/** Elements whose text is left alone: code renders through its own
 *  highlighter, and math/svg are not prose. */
const SKIP = new Set(["pre", "code", "svg", "math"]);

const PARTS = /(\s+)/;

const wrap = (value: string): ElementContent[] =>
	value
		.split(PARTS)
		.filter((part) => part !== "")
		.map((part) =>
			/^\s+$/.test(part)
				? { type: "text", value: part }
				: {
						type: "element",
						tagName: "span",
						properties: { className: ["reveal-word"] },
						children: [{ type: "text", value: part }],
					},
		);

const walk = (node: Root | Element) => {
	node.children = node.children.flatMap((child): ElementContent[] => {
		if (child.type === "text") return wrap(child.value);
		if (child.type === "element" && !SKIP.has(child.tagName)) walk(child);
		return child.type === "doctype" ? [] : [child];
	});
};

/**
 * Wrap every word of prose in `<span class="reveal-word">`, which fades in
 * once, when the span is first inserted (globals.css). The class never
 * changes, so a re-render that reuses the span leaves its fade alone — unlike
 * Streamdown's `animated`, which re-renders already-queued words with no
 * duration and pops them in whenever new text arrives.
 */
export function rehypeRevealWords() {
	return (tree: Root) => {
		walk(tree);
	};
}

/** Streamdown's defaults (raw HTML, sanitize, harden), then the word wrap —
 *  last, so the sanitizer never sees it. Module-level: Streamdown re-renders
 *  when the array's identity changes. */
export const REVEAL_REHYPE_PLUGINS = [
	...Object.values(defaultRehypePlugins),
	rehypeRevealWords,
];
