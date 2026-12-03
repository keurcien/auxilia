import { MCPAuthType } from "@/types/mcp-servers";
import { cn } from "@/lib/utils";

// Exhaustive switch (not a keyed lookup) so static analysis can verify the
// access — the union type guarantees every case is covered.
function badgeFor(authType: MCPAuthType): { label: string; className: string } {
	switch (authType) {
		case "oauth2":
			return {
				label: "OAuth 2.0",
				className:
					"bg-[#E7F0FA] text-[#2E6FA8] dark:bg-sky-950 dark:text-sky-300",
			};
		case "api_key":
			return {
				label: "API key",
				className:
					"bg-neutral-bg text-subtle dark:bg-white/10 dark:text-panel-body",
			};
		case "none":
			return {
				label: "Public",
				className:
					"bg-neutral-bg text-subtle dark:bg-white/10 dark:text-panel-body",
			};
	}
}

/** How an auth type reads in plain text (list rows, filter menus). */
export function authTypeLabel(authType: MCPAuthType): string {
	return badgeFor(authType).label;
}

/** Auth chip: OAuth 2.0 (blue) · API key / Public (neutral). */
export function AuthTypeBadge({
	authType,
	className,
}: {
	authType: MCPAuthType;
	className?: string;
}) {
	const badge = badgeFor(authType);
	return (
		<span
			className={cn(
				"inline-flex shrink-0 items-center rounded-full px-2 py-[3px] text-xs font-medium",
				badge.className,
				className,
			)}
		>
			{badge.label}
		</span>
	);
}
