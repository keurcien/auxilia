import type { Metadata } from "next";
import { Figtree, Google_Sans_Flex, IBM_Plex_Mono, Rubik } from "next/font/google";
import { ThemeProvider } from "next-themes";
import { Toaster } from "@/components/ui/sonner";
import { DialogHost } from "@/components/ui/confirm-dialog";
import { AgentAvatarDefs } from "@/components/ui/agent-avatar";
import "./globals.css";

// Glass design fonts:
// - Figtree: everything people read — titles, UI text, chat, metadata
// - IBM Plex Mono: code only (code blocks, tool arguments, paths, keys)
// - Rubik: the "auxilia" wordmark only
const figtree = Figtree({
	variable: "--font-figtree",
	subsets: ["latin"],
});

const rubik = Rubik({
	variable: "--font-rubik",
	subsets: ["latin"],
	weight: ["700"],
});

const ibmPlexMono = IBM_Plex_Mono({
	variable: "--font-ibm-plex-mono",
	subsets: ["latin"],
	weight: ["400", "500", "600"],
});

// The conversation (messages, chain header), behind the `font-chat` token in
// globals.css. Not preloaded: it is only downloaded once a chat renders.
const googleSansFlex = Google_Sans_Flex({
	variable: "--font-google-sans-flex",
	subsets: ["latin"],
	weight: "variable",
	preload: false,
	// Next ships no size-adjust metrics for this font, so it cannot generate
	// the metric-matched fallback and warns on every compile. `font-chat`
	// already falls back to Figtree.
	adjustFontFallback: false,
});

export const metadata: Metadata = {
	title: "auxilia",
	description: "Platform for building AI-powered assistants",
};

export default function RootLayout({
	children,
}: Readonly<{
	children: React.ReactNode;
}>) {
	return (
		<html lang="en" className="h-full" suppressHydrationWarning>
			<body
				className={`${figtree.variable} ${ibmPlexMono.variable} ${rubik.variable} ${googleSansFlex.variable} antialiased h-full`}
			>
				<ThemeProvider
					attribute="class"
					defaultTheme="system"
					enableSystem
					disableTransitionOnChange
				>
					<AgentAvatarDefs />
					{children}
					<Toaster />
					<DialogHost />
				</ThemeProvider>
			</body>
		</html>
	);
}
