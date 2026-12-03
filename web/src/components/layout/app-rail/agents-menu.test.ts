import { describe, expect, it } from "vitest";

import type { Agent } from "@/types/agents";
import type { Thread } from "@/types/threads";
import { recentAgents } from "./agents-menu";

const agent = (id: string, permission: Agent["currentUserPermission"] = "owner") =>
	({ id, name: id, currentUserPermission: permission }) as Agent;
const thread = (agentId: string) => ({ id: `t-${agentId}`, agentId }) as Thread;

describe("recentAgents", () => {
	it("orders agents by their newest thread, each once", () => {
		const agents = [agent("a"), agent("b"), agent("c")];
		const threads = [thread("c"), thread("a"), thread("c"), thread("b")];
		expect(recentAgents(agents, threads).map((a) => a.id)).toEqual(["c", "a", "b"]);
	});

	it("fills up with the other agents, in workspace order", () => {
		const agents = [agent("a"), agent("b"), agent("c"), agent("d")];
		expect(recentAgents(agents, [thread("c")], 3).map((a) => a.id)).toEqual(["c", "a", "b"]);
	});

	it("leaves out agents the user can't use and threads of unknown agents", () => {
		const agents = [agent("a", null), agent("b")];
		const threads = [thread("a"), thread("gone"), thread("b")];
		expect(recentAgents(agents, threads).map((a) => a.id)).toEqual(["b"]);
	});

	it("stops at the limit", () => {
		const agents = ["a", "b", "c", "d", "e", "f"].map((id) => agent(id));
		expect(recentAgents(agents, [])).toHaveLength(5);
	});
});
