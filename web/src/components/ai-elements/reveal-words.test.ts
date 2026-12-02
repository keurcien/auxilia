import type { Root } from "hast";
import { describe, expect, it } from "vitest";
import { rehypeRevealWords } from "./reveal-words";

const p = (...children: Root["children"]): Root => ({
	type: "root",
	children: [{ type: "element", tagName: "p", properties: {}, children: children as never }],
});

describe("rehypeRevealWords", () => {
	it("wraps each word of prose, keeps whitespace and code as text", () => {
		const tree = p(
			{ type: "text", value: "Hello  big " },
			{
				type: "element",
				tagName: "code",
				properties: {},
				children: [{ type: "text", value: "x = 1" }],
			},
		);
		rehypeRevealWords()(tree);
		const [para] = tree.children as { children: unknown[] }[];
		expect(para.children).toEqual([
			{
				type: "element",
				tagName: "span",
				properties: { className: ["reveal-word"] },
				children: [{ type: "text", value: "Hello" }],
			},
			{ type: "text", value: "  " },
			{
				type: "element",
				tagName: "span",
				properties: { className: ["reveal-word"] },
				children: [{ type: "text", value: "big" }],
			},
			{ type: "text", value: " " },
			{
				type: "element",
				tagName: "code",
				properties: {},
				children: [{ type: "text", value: "x = 1" }],
			},
		]);
	});
});
