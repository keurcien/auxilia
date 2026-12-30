"use client";

import { useState } from "react";
import { toast } from "sonner";
import { getApiErrorMessage } from "@/lib/api/errors";
import * as mcpServersApi from "@/lib/api/resources/mcp-servers";

const TEXT_ACTION =
	"cursor-pointer text-[13px] text-subtle transition-colors hover:text-foreground disabled:cursor-default disabled:opacity-50 dark:text-panel-dim";

/** The redirect URI to register at the provider when creating an OAuth client
 * by hand. It differs per sign-in service, so the backend has to look the
 * server up — on request, not on every keystroke of the address. */
export function RedirectUriRow({ url }: { url: string }) {
	// Keyed by the address it was looked up for, so editing the address drops it.
	const [found, setFound] = useState<{ url: string; redirectUri: string } | null>(null);
	const [loading, setLoading] = useState(false);
	const [error, setError] = useState<string | undefined>();

	const serverUrl = url.trim();
	const redirectUri = found?.url === serverUrl ? found.redirectUri : null;

	const lookUp = async () => {
		setLoading(true);
		setError(undefined);
		try {
			const value = await mcpServersApi.getMcpOAuthRedirectUri(serverUrl);
			setFound({ url: serverUrl, redirectUri: value });
		} catch (err: unknown) {
			setError(getApiErrorMessage(err, "Could not look up the redirect URI."));
		} finally {
			setLoading(false);
		}
	};

	const copy = async () => {
		if (!redirectUri) return;
		// navigator.clipboard is absent on insecure origins (self-hosted over
		// http), and writeText rejects when the browser denies the permission.
		const clipboard = navigator.clipboard as Clipboard | undefined;
		try {
			if (!clipboard) throw new Error("Clipboard unavailable");
			await clipboard.writeText(redirectUri);
			toast.success("Redirect URI copied");
		} catch {
			toast.error("Could not copy the redirect URI. Select it to copy it by hand.");
		}
	};

	return (
		<div className="flex flex-col gap-[7px]">
			<span className="text-[13px] font-semibold text-foreground">Redirect URI</span>
			{redirectUri ? (
				<span className="flex min-w-0 items-baseline gap-3">
					<span className="min-w-0 break-all font-mono text-[13px] text-foreground">
						{redirectUri}
					</span>
					<button
						type="button"
						onClick={() => {
							void copy();
						}}
						className={TEXT_ACTION}
					>
						Copy
					</button>
				</span>
			) : (
				<span className="flex items-baseline gap-3">
					<button
						type="button"
						disabled={!serverUrl || loading}
						onClick={() => {
							void lookUp();
						}}
						className={TEXT_ACTION}
					>
						{loading ? "Looking up…" : "Show"}
					</button>
					<span className="text-[12.5px] text-meta dark:text-panel-dim">
						Register it with the provider when you create the client yourself.
					</span>
				</span>
			)}
			{error && <span className="text-[12.5px] text-destructive">{error}</span>}
		</div>
	);
}
