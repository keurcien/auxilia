"use client";

import { createPortal } from "react-dom";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
	AlarmClock,
	MoreHorizontal,
	ScrollText,
	Server,
	Settings,
	Users,
	type LucideIcon,
} from "lucide-react";

import {
	menuItemActiveClass,
	menuItemClass,
	menuItemToneClass,
	menuIconClass,
	menuSurfaceClass,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { RAIL_MENU_LEFT } from "./rail-geometry";
import { useHoverMenu } from "./use-hover-menu";

export const MORE_ITEMS: { title: string; href: string; icon: LucideIcon }[] = [
	{ title: "Triggers", href: "/triggers", icon: AlarmClock },
	{ title: "MCP servers", href: "/mcp-servers", icon: Server },
	{ title: "Skills", href: "/skills", icon: ScrollText },
	{ title: "Users", href: "/users", icon: Users },
	{ title: "Settings", href: "/settings", icon: Settings },
];

/**
 * The rail's More button and its menu (Triggers, MCP servers, Skills, Users,
 * Settings), shown on hover; see useHoverMenu.
 */
export function MoreMenu({
	buttonClassName,
}: {
	buttonClassName: (open: boolean, onRoute: boolean) => string;
}) {
	const pathname = usePathname();
	const { open, mounted, buttonProps, menuProps } = useHoverMenu("more");
	const onSection = MORE_ITEMS.some((item) => pathname.startsWith(item.href));

	return (
		<>
			<button
				{...buttonProps}
				aria-label="More"
				className={buttonClassName(open, onSection)}
			>
				<MoreHorizontal className="size-5" strokeWidth={2.4} />
			</button>
			{mounted &&
				createPortal(
					<div
						{...menuProps}
						aria-label="More"
						className={cn(
							menuSurfaceClass,
							"fixed z-50 w-[200px]",
							RAIL_MENU_LEFT,
							"transition-[opacity,transform] duration-150 ease-out",
							open
								? "translate-x-0 opacity-100"
								: "pointer-events-none -translate-x-1 opacity-0",
						)}
					>
						{MORE_ITEMS.map((item) => {
							const active = pathname.startsWith(item.href);
							return (
								<Link
									key={item.href}
									href={item.href}
									role="menuitem"
									aria-current={active ? "page" : undefined}
									className={cn(
										menuItemClass,
										menuItemToneClass,
										active && menuItemActiveClass,
									)}
								>
									<span className={menuIconClass}>
										<item.icon />
									</span>
									{item.title}
								</Link>
							);
						})}
					</div>,
					document.body,
				)}
		</>
	);
}
