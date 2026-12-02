import type { Metadata } from "next";
import { Figtree, IBM_Plex_Mono, Rubik } from "next/font/google";
import { ThemeProvider } from "next-themes";
import { Toaster } from "@/components/ui/sonner";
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
				className={`${figtree.variable} ${ibmPlexMono.variable} ${rubik.variable} antialiased h-full`}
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
				</ThemeProvider>
			</body>
		</html>
	);
}
