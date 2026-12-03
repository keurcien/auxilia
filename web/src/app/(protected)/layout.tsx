import { AppRail } from "@/components/layout/app-rail";
import { StoreInitializer } from "@/components/providers/store-initializer";
import { PageShell } from "@/components/layout/page-shell";

export default function ProtectedLayout({
	children,
}: {
	children: React.ReactNode;
}) {
	return (
		<div className="app-backdrop flex min-h-svh w-full">
			<StoreInitializer />
			<AppRail />
			<PageShell>{children}</PageShell>
		</div>
	);
}
