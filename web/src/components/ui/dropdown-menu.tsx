"use client";

import * as React from "react";
import * as DropdownMenuPrimitive from "@radix-ui/react-dropdown-menu";
import { Check, EllipsisVertical } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * The app's one menu look. DropdownMenu uses these, and so do the rail's
 * hover menus (More, Agents), which are not Radix menus.
 */
export const menuSurfaceClass =
	"rounded-[18px] border border-(--glass-border) bg-canvas p-1.5 shadow-[0_1px_2px_rgba(14,15,43,0.08),0_24px_48px_-20px_rgba(20,70,64,0.32)] dark:bg-card";
export const menuItemClass =
	"flex cursor-pointer select-none items-center gap-2.5 rounded-xl px-3 py-2 text-[13.5px] font-medium outline-none transition-colors";
/** Hover/focus for a plain item; Radix items use `focus:`, links `hover:` + `focus-visible:`. */
export const menuItemToneClass =
	"text-ink focus:bg-hover hover:bg-hover focus-visible:bg-hover dark:text-panel-button dark:focus:bg-white/5 dark:hover:bg-white/5 dark:focus-visible:bg-white/5";
export const menuItemActiveClass = "bg-petrol-tint dark:bg-white/10";
export const menuIconClass = "shrink-0 text-label [&_svg]:size-[15px]";
export const menuSeparatorClass = "mx-1 my-1 h-px bg-hairline dark:bg-white/10";

type DropdownItem =
	| { label: React.ReactNode; header: true; separator?: false }
	| {
			label: React.ReactNode;
			header?: false;
			icon?: React.ReactNode;
			destructive?: boolean;
			separator?: false;
			onClick?: () => void;
			active?: boolean;
	  }
	| { separator: true };

interface DropdownMenuProps {
	items: DropdownItem[];
	trigger?: React.ReactNode;
	align?: "start" | "end";
	side?: "bottom" | "right" | "left" | "top";
	sideOffset?: number;
	/** Shifts the menu along its aligned edge (Radix `alignOffset`). */
	alignOffset?: number;
	/** A small menu sized to its words, for a row's few actions. */
	compact?: boolean;
	className?: string;
}

export function DropdownMenu({
	items,
	trigger,
	align = "end",
	side = "bottom",
	sideOffset = 6,
	alignOffset,
	compact = false,
	className,
}: DropdownMenuProps) {
	return (
		<DropdownMenuPrimitive.Root>
			<DropdownMenuPrimitive.Trigger asChild>
				{trigger || (
					<button
						aria-label="More actions"
						className="flex size-8 cursor-pointer items-center justify-center rounded-full text-meta transition-colors hover:bg-hover hover:text-ink data-[state=open]:bg-hover data-[state=open]:text-ink dark:hover:bg-white/10 dark:hover:text-panel-button dark:data-[state=open]:bg-white/10 dark:data-[state=open]:text-panel-button"
					>
						<EllipsisVertical className="size-[15px]" />
					</button>
				)}
			</DropdownMenuPrimitive.Trigger>

			<DropdownMenuPrimitive.Portal>
				<DropdownMenuPrimitive.Content
					side={side}
					align={align}
					sideOffset={sideOffset}
					alignOffset={alignOffset}
					className={cn(
						"z-50",
						menuSurfaceClass,
						compact ? "min-w-0 rounded-[14px] p-1" : "min-w-[200px]",
						"data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:slide-in-from-top-1",
						"data-[state=closed]:animate-out data-[state=closed]:fade-out-0",
						className,
					)}
				>
					{items.map((item, i) => {
						if (item.separator) {
							return (
								<DropdownMenuPrimitive.Separator
									key={i}
									className={menuSeparatorClass}
								/>
							);
						}

						if (item.header) {
							return (
								<DropdownMenuPrimitive.Label key={i} className="px-3 py-2 text-[13.5px] text-ink dark:text-panel-button">
									{item.label}
								</DropdownMenuPrimitive.Label>
							);
						}

						return (
							<DropdownMenuPrimitive.Item
								key={i}
								onSelect={item.onClick}
								className={cn(
									menuItemClass,
									compact && "gap-2 rounded-[10px] px-2.5 py-1.5 text-[13px]",
									item.destructive
										? "text-[#B04A3A] focus:bg-[#FBEFED] dark:focus:bg-[#B04A3A]/10"
										: menuItemToneClass,
									item.active && !item.destructive && menuItemActiveClass,
								)}
							>
								{item.icon && (
									<span
										className={cn(
											menuIconClass,
											item.destructive && "text-[#B04A3A]",
										)}
									>
										{item.icon}
									</span>
								)}
								<span>{item.label}</span>
								{item.active && (
									<Check
										className="ml-auto size-3.5 shrink-0 text-petrol dark:text-panel-terminal"
										strokeWidth={3}
									/>
								)}
							</DropdownMenuPrimitive.Item>
						);
					})}
				</DropdownMenuPrimitive.Content>
			</DropdownMenuPrimitive.Portal>
		</DropdownMenuPrimitive.Root>
	);
}
