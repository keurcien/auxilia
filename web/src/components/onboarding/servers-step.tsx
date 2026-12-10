"use client";

import { Check } from "lucide-react";
import {
	ListRow,
	ListRowActions,
	ListRowLead,
	ListRows,
} from "@/components/layout/list-rows";
import { SettingsGroupHeading } from "@/components/layout/settings-ui";
import { Switch } from "@/components/ui/switch";
import type { OfficialMCPServer } from "@/types/mcp-servers";
import { ServerIconTile } from "@/app/(protected)/mcp-servers/components/server-icon-tile";
import { OnboardingNote } from "./shell";

const GRID = "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-6";

/** The official catalog, in two groups: servers that can be added as they
 * are, and those that first need a credential only the admin has — listed so
 * they are known, added later from MCP servers. */
export function ServersStep({
	ready,
	needsCredentials,
	selected,
	disabled,
	onToggle,
}: {
	ready: OfficialMCPServer[];
	needsCredentials: OfficialMCPServer[];
	/** Catalog urls — an entry has no id. */
	selected: ReadonlySet<string>;
	disabled: boolean;
	onToggle: (server: OfficialMCPServer, on: boolean) => void;
}) {
	if (ready.length === 0 && needsCredentials.length === 0) {
		return (
			<OnboardingNote title="The catalog is unavailable">
				The official catalog can&apos;t be reached right now. You can add
				servers at any time from MCP servers, in the workspace settings.
			</OnboardingNote>
		);
	}

	return (
		<>
			{ready.length > 0 && (
				<ListRows>
					{ready.map((server) => (
						<li key={server.url}>
							<ListRow grid={GRID} label={server.name}>
								<ListRowLead
									figure={
										<ServerIconTile iconUrl={server.iconUrl} name="" size={38} />
									}
									title={server.name}
									subtitle={server.description}
								/>
								<ListRowActions>
									{server.isInstalled ? (
										<span className="flex items-center gap-1 text-[13px] font-medium text-muted-foreground">
											<Check className="size-3.5" />
											Added
										</span>
									) : (
										<Switch
											checked={selected.has(server.url)}
											disabled={disabled}
											aria-label={`Add ${server.name}`}
											onCheckedChange={(checked) => {
												onToggle(server, checked);
											}}
										/>
									)}
								</ListRowActions>
							</ListRow>
						</li>
					))}
				</ListRows>
			)}
			{needsCredentials.length > 0 && (
				<>
					<SettingsGroupHeading
						first={ready.length === 0}
						title="Need your own credentials"
					/>
					<p className="-mt-1 mb-4 max-w-[520px] text-[14px] leading-6 text-pretty text-muted-foreground">
						These ask for an API key or an OAuth client you create with the
						provider. Add them later from MCP servers.
					</p>
					<ListRows>
						{needsCredentials.map((server) => (
							<li key={server.url}>
								<ListRow grid={GRID} label={server.name}>
									<ListRowLead
										muted={!server.isInstalled}
										figure={
											<ServerIconTile
												iconUrl={server.iconUrl}
												name=""
												size={38}
												className={server.isInstalled ? undefined : "opacity-60"}
											/>
										}
										title={server.name}
										subtitle={server.description}
									/>
									<ListRowActions>
										{server.isInstalled && (
											<span className="flex items-center gap-1 text-[13px] font-medium text-muted-foreground">
												<Check className="size-3.5" />
												Added
											</span>
										)}
									</ListRowActions>
								</ListRow>
							</li>
						))}
					</ListRows>
				</>
			)}
		</>
	);
}
