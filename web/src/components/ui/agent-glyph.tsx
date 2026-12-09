/** The agent icon (public/avatar.svg), inline so it takes currentColor. */
export function AgentGlyph({ className }: { className?: string }) {
	return (
		<svg
			xmlns="http://www.w3.org/2000/svg"
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth={2}
			strokeLinecap="round"
			strokeLinejoin="round"
			aria-hidden="true"
			className={className}
		>
			<rect x="4" y="6" width="16" height="12" rx="3" />
			<path d="M9 11v2" />
			<path d="M15 11v2" />
		</svg>
	);
}
