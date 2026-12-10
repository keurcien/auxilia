"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { cn } from "@/lib/utils";
import { agentTint } from "@/lib/colors";

type AvatarSize = "2xs" | "xs" | "sm" | "md" | "lg" | "xl" | "hero";

/** Avatar width in px; the figure is drawn on a 160×176 canvas and scaled. */
const SIZE_PX: Record<AvatarSize, number> = {
	"2xs": 24,
	xs: 28,
	sm: 36,
	md: 44,
	lg: 56,
	xl: 64,
	hero: 136,
};

type Shape = "soft" | "boxy" | "round";

interface AvatarLook {
	shape: Shape;
	/** Animation phase offsets (seconds), so neighbours don't move in sync. */
	delays: [number, number, number];
}

/** FNV-1a — a stable hash so the same agent always gets the same face. */
function hash(seed: string): number {
	let h = 0x811c9dc5;
	for (let i = 0; i < seed.length; i++) {
		h ^= seed.charCodeAt(i);
		h = Math.imul(h, 0x01000193);
	}
	return h >>> 0;
}

/**
 * Every agent gets the soft head for now; the seed (emoji + colour) only
 * offsets the 2D fallback's animation phases. The other shapes stay defined
 * so a per-agent pick can come back here.
 */
function lookFor(seed: string): AvatarLook {
	const h = hash(seed);
	return {
		shape: "soft",
		delays: [(h % 700) / 100, ((h >>> 9) % 650) / 100, ((h >>> 18) % 460) / 100],
	};
}

/** Shades of the tint, as `hsla()` strings offset in saturation/lightness
 * (ported from design/auxilia-avatars/avatar.js). */
function shader(tint: string) {
	const n = parseInt(tint.slice(1), 16);
	const r = ((n >> 16) & 255) / 255;
	const g = ((n >> 8) & 255) / 255;
	const b = (n & 255) / 255;
	const max = Math.max(r, g, b);
	const min = Math.min(r, g, b);
	const l = (max + min) / 2;
	const d = max - min;
	let hue = 0;
	let s = 0;
	if (d > 0) {
		s = d / (1 - Math.abs(2 * l - 1));
		if (max === r) hue = ((g - b) / d) % 6;
		else if (max === g) hue = (b - r) / d + 2;
		else hue = (r - g) / d + 4;
		hue *= 60;
		if (hue < 0) hue += 360;
	}
	const H = Math.round(hue);
	const S = Math.round(s * 100);
	const L = Math.round(l * 100);
	return (ds: number, dl: number, a: number) => {
		const s2 = Math.max(0, Math.min(100, S + ds));
		const l2 = Math.max(0, Math.min(100, L + dl));
		return `hsla(${H},${s2}%,${l2}%,${a})`;
	};
}

const LAYER: CSSProperties = {
	position: "absolute",
	left: 0,
	top: 0,
	width: 160,
	height: 176,
};
const SVG_LAYER: CSSProperties = { ...LAYER, display: "block", overflow: "visible" };

/**
 * Gradients and filters shared by every avatar on the page. Rendered once in
 * the root layout — each avatar references them by id instead of carrying
 * its own copy.
 */
export function AgentAvatarDefs() {
	return (
		<svg
			aria-hidden="true"
			width="0"
			height="0"
			style={{ position: "absolute", pointerEvents: "none" }}
		>
			<defs>
				<radialGradient id="av-eye" cx="0.38" cy="0.3" r="0.8">
					<stop offset="0" stopColor="#4B5B68" />
					<stop offset="0.55" stopColor="#1F2A33" />
					<stop offset="1" stopColor="#0C1217" />
				</radialGradient>
			</defs>
		</svg>
	);
}

/** Head box and gloss per shape, on the 160×176 canvas. */
const HEAD: Record<
	Shape,
	{
		left: number;
		width: number;
		top: number;
		height: number;
		radius: number | string;
		gloss: { left: number; top: number; width: number };
	}
> = {
	soft: {
		left: 16,
		width: 128,
		top: 62,
		height: 102,
		radius: "42% / 46%",
		gloss: { left: 20, top: 10, width: 48 },
	},
	boxy: {
		left: 17,
		width: 126,
		top: 63,
		height: 100,
		radius: 30,
		gloss: { left: 14, top: 9, width: 50 },
	},
	round: {
		left: 22,
		width: 116,
		top: 54,
		height: 110,
		radius: "50%",
		gloss: { left: 24, top: 13, width: 44 },
	},
};

/** Eyes are tall superellipses rather than plain ellipses. */
const EYE_LEFT =
	"M62.70 113.00 L62.66 115.40 L62.53 116.98 L62.31 118.29 L62.02 119.41 L61.64 120.35 L61.17 121.12 L60.62 121.72 L59.97 122.15 L59.19 122.41 L58.00 122.50 L56.81 122.41 L56.03 122.15 L55.38 121.72 L54.83 121.12 L54.36 120.35 L53.98 119.41 L53.69 118.29 L53.47 116.98 L53.34 115.40 L53.30 113.00 L53.34 110.60 L53.47 109.02 L53.69 107.71 L53.98 106.59 L54.36 105.65 L54.83 104.88 L55.38 104.28 L56.03 103.85 L56.81 103.59 L58.00 103.50 L59.19 103.59 L59.97 103.85 L60.62 104.28 L61.17 104.88 L61.64 105.65 L62.02 106.59 L62.31 107.71 L62.53 109.02 L62.66 110.60 Z";
const EYE_RIGHT =
	"M106.70 113.00 L106.66 115.40 L106.53 116.98 L106.31 118.29 L106.02 119.41 L105.64 120.35 L105.17 121.12 L104.62 121.72 L103.97 122.15 L103.19 122.41 L102.00 122.50 L100.81 122.41 L100.03 122.15 L99.38 121.72 L98.83 121.12 L98.36 120.35 L97.98 119.41 L97.69 118.29 L97.47 116.98 L97.34 115.40 L97.30 113.00 L97.34 110.60 L97.47 109.02 L97.69 107.71 L97.98 106.59 L98.36 105.65 L98.83 104.88 L99.38 104.28 L100.03 103.85 L100.81 103.59 L102.00 103.50 L103.19 103.59 L103.97 103.85 L104.62 104.28 L105.17 104.88 L105.64 105.65 L106.02 106.59 L106.31 107.71 L106.53 109.02 L106.66 110.60 Z";

interface AgentAvatarProps {
	color?: string | null;
	emoji?: string | null;
	/** A named step, or an explicit width in px. Height is 1.1× the width. */
	size?: AvatarSize | number;
	/** Idle sway, glance and blink. Reserve for one avatar per view (the chat
	 * header, the agent page hero) — lists stay still. */
	motion?: boolean;
	/** With `motion`, hop when the pointer enters (or focus reaches) the link
	 * or button around the avatar. */
	hop?: boolean;
	/** With `motion`, hop each time this value changes (a step, a count). */
	hopOn?: unknown;
	className?: string;
}

/**
 * Flat SVG avatar (design/auxilia-avatars). Shown only where WebGL is
 * unavailable, so an agent keeps the same face either way.
 */
function AgentAvatar2D({
	color,
	emoji,
	size = "md",
	motion = false,
	className,
}: AgentAvatarProps) {
	const width = typeof size === "number" ? size : SIZE_PX[size];
	const height = Math.round(width * 1.1);
	const tint = agentTint(color);
	const hsl = shader(tint);
	const look = lookFor(`${emoji ?? ""}|${color ?? ""}`);
	const head = HEAD[look.shape];
	const [d0, d1, d2] = look.delays;
	/** A layer that slides across the head as it turns; `depth` is how far in
	 * front of the head's centre it sits, so nearer layers travel further. */
	const turn = (depth: number): CSSProperties =>
		({
			...SVG_LAYER,
			"--av-depth": depth,
			animation: anim("av-turn", 7, "ease-in-out", d0),
		}) as CSSProperties;
	const anim = (name: string, duration: number, ease: string, delay: number) =>
		motion
			? `${name} ${duration}s ${ease} -${delay.toFixed(2)}s infinite`
			: undefined;

	return (
		<div
			aria-hidden="true"
			className={cn("relative shrink-0", className)}
			style={{ width, height }}
		>
			<div
				style={{
					...LAYER,
					transformOrigin: "0 0",
					transform: `scale(${width / 160})`,
				}}
			>
				{/* Ground shadow */}
				<div
					className="av-anim"
					style={{
						position: "absolute",
						left: 18,
						top: 148,
						width: 124,
						height: 26,
						borderRadius: "50%",
						background: `radial-gradient(closest-side, ${hsl(-60, -42, 0.3)}, ${hsl(-60, -42, 0.1)} 55%, ${hsl(-60, -42, 0)})`,
						animation: anim("av-shadow", 7, "ease-in-out", d0),
					}}
				/>
				<div
					className="av-anim"
					style={{
						...LAYER,
						transformOrigin: "50% 92%",
						animation: anim("av-sway", 7, "ease-in-out", d0),
					}}
				>
					<div
						className="av-anim"
						style={{
							...LAYER,
							transformOrigin: "50% 92%",
							animation: anim("av-breathe", 3.4, "ease-in-out", d1),
						}}
					>
						{/* Body */}
						<div
							style={{
								position: "absolute",
								left: head.left,
								top: head.top,
								width: head.width,
								height: head.height,
								borderRadius: head.radius,
								overflow: "hidden",
								background: `radial-gradient(95% 80% at 26% 14%, ${hsl(0, 16, 0.95)} 0%, ${hsl(0, 9, 0.5)} 38%, ${hsl(0, 9, 0)} 68%), radial-gradient(70% 45% at 55% 108%, ${hsl(-10, 5, 0.4)} 0%, ${hsl(-10, 5, 0)} 100%), linear-gradient(168deg, ${tint} 30%, ${hsl(-30, -13, 1)} 118%)`,
								boxShadow: `inset 0 -14px 18px -8px ${hsl(-42, -24, 0.5)}, inset -12px 0 16px -10px ${hsl(-42, -22, 0.34)}, inset 0 2.5px 3px rgba(255,255,255,0.75), inset 3px 0 4px -1px rgba(255,255,255,0.45), 0 8px 10px -6px ${hsl(-55, -38, 0.3)}, 0 16px 18px -14px ${hsl(-55, -36, 0.2)}`,
							}}
						>
							<div
								style={{
									position: "absolute",
									left: head.gloss.left,
									top: head.gloss.top,
									width: head.gloss.width,
									height: 24,
									borderRadius: "50%",
									transform: "rotate(-16deg)",
									background:
										"radial-gradient(closest-side, rgba(255,255,255,0.9), rgba(255,255,255,0.35) 55%, rgba(255,255,255,0))",
								}}
							/>
						</div>

						{/* Face */}
						<svg viewBox="0 0 160 176" className="av-anim" style={turn(9)}>
							<g
								className="av-anim"
								style={{ animation: anim("av-look", 7, "ease-in-out", d0) }}
							>
								<g
									className="av-anim"
									style={{
										transformBox: "fill-box",
										transformOrigin: "50% 50%",
										animation: anim("av-blink", 4.6, "linear", d2),
									}}
								>
									<path d={EYE_LEFT} fill="url(#av-eye)" />
									<path d={EYE_RIGHT} fill="url(#av-eye)" />
									<circle cx="59.2" cy="108" r="1.8" fill="#FFFFFF" fillOpacity="0.9" />
									<circle cx="103.2" cy="108" r="1.8" fill="#FFFFFF" fillOpacity="0.9" />
								</g>
							</g>
						</svg>

					</div>
				</div>
			</div>
		</div>
	);
}

/** Size the still picture is rendered at: 2× past the screen's pixels so the
 * silhouette and the eye glints stay crisp after the browser scales it down. */
function stillSize(width: number): [number, number] {
	const dpr = Math.min(window.devicePixelRatio || 1, 3);
	const w = Math.min(1024, Math.round(width * dpr * 2));
	return [w, Math.round(w * 1.1)];
}

/**
 * Still pictures already rendered, readable synchronously: a remounted
 * avatar (an agent switch remounts the whole page) shows its picture in its
 * first frame instead of blinking blank and fading back in.
 */
const readyStills = new Map<string, string>();
const stillKey = (look: { tint: string; shape: Shape }, width: number) =>
	`${look.tint}|${look.shape}|${width}`;

/**
 * Agent avatar, in 3D (three.js): a glossy tinted soft-box head with two
 * eyes. The tint comes from the agent's colour, see `lookFor`.
 *
 * Still avatars are pictures rendered once by a shared offscreen renderer
 * and cached, so a long list costs one WebGL context. `motion` mounts a live
 * scene that follows the pointer — keep it to one or two per view. Without
 * WebGL the flat SVG avatar is shown instead.
 */
export function AgentAvatar(props: AgentAvatarProps) {
	const { color, emoji, size = "md", motion = false, hop = false, hopOn, className } = props;
	const width = typeof size === "number" ? size : SIZE_PX[size];
	const height = Math.round(width * 1.1);
	const tint = agentTint(color);
	const { shape } = lookFor(`${emoji ?? ""}|${color ?? ""}`);
	const look = useMemo(() => ({ tint, shape }), [tint, shape]);
	const [cachedSrc] = useState(() =>
		typeof window === "undefined" ? null : (readyStills.get(stillKey(look, width)) ?? null),
	);
	const [src, setSrc] = useState<string | null>(cachedSrc);
	const [failed, setFailed] = useState(false);
	const liveRef = useRef<HTMLDivElement>(null);

	useEffect(() => {
		if (motion) return;
		let cancelled = false;
		const [w, h] = stillSize(width);
		void import("./agent-avatar-3d")
			.then((m) => m.renderStill(look, w, h))
			.then((url) => {
				if (url) readyStills.set(stillKey(look, width), url);
				if (cancelled) return;
				if (url) setSrc(url);
				else setFailed(true);
			})
			.catch(() => {
				if (!cancelled) setFailed(true);
			});
		return () => {
			cancelled = true;
		};
	}, [motion, look, width]);

	useEffect(() => {
		if (!motion) return;
		let cancelled = false;
		let cleanup: (() => void) | null = null;
		void import("./agent-avatar-3d")
			.then((m) => {
				const host = liveRef.current;
				if (cancelled || !host) return;
				const trigger = hop ? host.closest<HTMLElement>("a, button") : null;
				cleanup = m.mountLive(host, look, width, height, trigger);
				if (!cleanup) setFailed(true);
			})
			.catch(() => {
				if (!cancelled) setFailed(true);
			});
		return () => {
			cancelled = true;
			cleanup?.();
		};
	}, [motion, hop, look, width, height]);

	// The scene does the hop (see HOP_EVENT in agent-avatar-3d): the head
	// leaves the ground and its shadow stays. Nothing to hop before it mounts.
	const lastHopOn = useRef(hopOn);
	useEffect(() => {
		if (lastHopOn.current === hopOn) return;
		lastHopOn.current = hopOn;
		liveRef.current?.dispatchEvent(new Event("avatar:hop"));
	}, [hopOn]);

	if (failed) return <AgentAvatar2D {...props} />;

	return (
		<div
			aria-hidden="true"
			className={cn("relative shrink-0", className)}
			style={{ width, height }}
		>
			{motion ? (
				<div ref={liveRef} className="size-full" />
			) : (
				src && (
					// eslint-disable-next-line @next/next/no-img-element -- a blob: URL rendered client-side
					<img
						src={src}
						alt=""
						draggable={false}
						className={cn(
							"block size-full object-contain",
							// Only a picture that arrives late fades in.
							src !== cachedSrc && "animate-in fade-in duration-200",
						)}
					/>
				)
			)}
		</div>
	);
}
