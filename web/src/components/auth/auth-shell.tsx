import { version } from "../../../package.json";
import { AvatarTroupe } from "./avatar-troupe";

/**
 * The page people meet before they are signed in (/auth, /setup, /invite):
 * the glass backdrop, one large line on the left with the avatar troupe under
 * it, and the sign-in options in a frosted card on the right. On a narrow
 * screen the line and the avatars come first, the card under them.
 */
export function AuthShell({
	title,
	description,
	footer,
	children,
}: {
	title: React.ReactNode;
	description?: React.ReactNode;
	/** One quiet line under the card. */
	footer?: React.ReactNode;
	children: React.ReactNode;
}) {
	return (
		<div className="app-backdrop fixed inset-0 overflow-x-hidden overflow-y-auto">
			<div className="flex min-h-full flex-col">
				<main className="mx-auto grid w-full max-w-[1240px] flex-1 items-center gap-x-10 gap-y-2 px-5 pt-12 pb-8 lg:grid-cols-[minmax(0,6fr)_minmax(0,5fr)] lg:px-10">
					<section className="flex flex-col items-center">
						<h1 className="max-w-[620px] text-center text-[42px] leading-[1.04] font-semibold tracking-[-0.035em] text-balance text-foreground sm:text-[60px]">
							{title}
						</h1>
						{description && (
							<p className="mt-4 max-w-[460px] text-center text-[17px] leading-[1.5] text-balance text-muted-foreground">
								{description}
							</p>
						)}
						{/* The avatars' ground. The scene's air reaches far above
						    it, so the fall starts off screen. */}
						<div className="relative h-[200px] w-full max-w-[480px] lg:h-[250px]">
							<AvatarTroupe className="absolute inset-x-0 bottom-0 h-[100vh]" />
						</div>
					</section>

					<section className="flex flex-col items-center">
						<div className="glass-panel flex w-full max-w-[400px] flex-col gap-5 rounded-[24px] px-7 pt-8 pb-6">
							{children}
						</div>
						{footer && (
							<p className="mt-6 text-center text-[13.5px] text-muted-foreground">{footer}</p>
						)}
					</section>
				</main>

				<footer className="flex items-center justify-center gap-2 pb-6 text-[12.5px] text-muted-foreground">
					<span>Open source</span>
					<span aria-hidden="true">·</span>
					<span>Self-hosted</span>
					<span aria-hidden="true">·</span>
					<span className="tabular-nums">v{version}</span>
				</footer>
			</div>
		</div>
	);
}
