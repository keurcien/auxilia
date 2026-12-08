import { redirect } from "next/navigation";

/** /workspace opens its first section, MCP servers. */
export default function WorkspaceSettingsIndex() {
	redirect("/mcp-servers");
}
