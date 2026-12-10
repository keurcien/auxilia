import { describe, expect, it } from "vitest";
import type { ManagedModel } from "@/types/models";
import { modelKey } from "@/components/models/model-row";
import { nextDefaultKey, planModelChanges } from "./model-plan";

function model(modelId: string, overrides: Partial<ManagedModel> = {}): ManagedModel {
	return {
		provider: "anthropic",
		modelId,
		displayName: modelId,
		chef: "Anthropic",
		chefSlug: "anthropic",
		multimodal: false,
		supportsStructuredOutput: false,
		isEnabled: false,
		isDefault: false,
		deprecated: false,
		...overrides,
	};
}

const ids = (models: ManagedModel[]) => models.map((m) => m.modelId);

describe("planModelChanges", () => {
	it("enables the picked models and flags the default on a fresh workspace", () => {
		const models = [model("a"), model("b"), model("c")];
		const plan = planModelChanges(
			models,
			new Set(["anthropic/a", "anthropic/c"]),
			"anthropic/c",
		);
		expect(ids(plan.enable)).toEqual(["a", "c"]);
		expect(plan.setDefault?.modelId).toBe("c");
		expect(plan.disable).toEqual([]);
	});

	it("writes nothing when the selection already matches the workspace", () => {
		const models = [model("a", { isEnabled: true, isDefault: true }), model("b")];
		const plan = planModelChanges(models, new Set(["anthropic/a"]), "anthropic/a");
		expect(plan).toEqual({ enable: [], setDefault: null, disable: [] });
	});

	it("disables what was unpicked and moves the default", () => {
		const models = [
			model("a", { isEnabled: true, isDefault: true }),
			model("b", { isEnabled: true }),
		];
		const plan = planModelChanges(models, new Set(["anthropic/b"]), "anthropic/b");
		expect(plan.enable).toEqual([]);
		expect(plan.setDefault?.modelId).toBe("b");
		expect(ids(plan.disable)).toEqual(["a"]);
	});

	it("ignores a default that is not part of the selection", () => {
		const models = [model("a"), model("b")];
		const plan = planModelChanges(models, new Set(["anthropic/a"]), "anthropic/b");
		expect(plan.setDefault).toBeNull();
	});
});

describe("nextDefaultKey", () => {
	const models = [model("a"), model("b"), model("c")];

	it("gives the default to the first model picked", () => {
		expect(nextDefaultKey(models, new Set(["anthropic/b"]), null)).toBe("anthropic/b");
	});

	it("keeps a default that is still picked", () => {
		expect(
			nextDefaultKey(models, new Set(["anthropic/a", "anthropic/c"]), "anthropic/c"),
		).toBe("anthropic/c");
	});

	it("passes the default on, in catalog order, when its model is unpicked", () => {
		expect(
			nextDefaultKey(models, new Set(["anthropic/c", "anthropic/b"]), "anthropic/a"),
		).toBe("anthropic/b");
	});

	it("has no default when nothing is picked", () => {
		expect(nextDefaultKey(models, new Set(), "anthropic/a")).toBeNull();
	});

	it("keys a model on provider and id", () => {
		expect(modelKey(model("x", { provider: "openai" }))).toBe("openai/x");
	});
});
