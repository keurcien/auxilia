import { Search } from "lucide-react";

interface SearchBarProps {
	placeholder?: string;
	value: string;
	onChange: (value: string) => void;
	className?: string;
	hint?: string;
}

/** Glass search pill: frosted white on the panel, hint chip on the track. */
export function SearchBar({
	placeholder = "Search...",
	value,
	onChange,
	className = "",
	hint,
}: SearchBarProps) {
	return (
		<label
			className={`flex h-11 items-center gap-2 rounded-full border border-(--glass-border) bg-glass-field pl-4 pr-2 text-muted-foreground transition-shadow focus-within:ring-[3px] focus-within:ring-ring/25 ${className}`}
		>
			<Search className="size-[15px] shrink-0" />
			<input
				type="text"
				aria-label={placeholder}
				placeholder={placeholder}
				value={value}
				onChange={(e) => {
					onChange(e.target.value);
				}}
				className="h-10 min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground"
			/>
			{hint && (
				<kbd className="pointer-events-none shrink-0 rounded-full bg-track px-2 py-[3px] tabular-nums text-xs text-muted-foreground">
					{hint}
				</kbd>
			)}
		</label>
	);
}
