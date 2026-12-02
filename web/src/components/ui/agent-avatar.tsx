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

type Glasses = "none" | "round" | "square";
type Mustache = "none" | "curly" | "brush";
type Shape = "round" | "square";

interface AvatarLook {
	shape: Shape;
	glasses: Glasses;
	mustache: Mustache;
	headset: boolean;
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

function pick<T>(n: number, options: readonly (readonly [T, number])[]): T {
	let roll = n % 100;
	for (const [value, weight] of options) {
		if (roll < weight) return value;
		roll -= weight;
	}
	return options[0][0];
}

/**
 * The accessories are derived from the agent's stored identity (emoji +
 * colour) rather than persisted: every surface already has those two fields,
 * so an agent looks the same in the sidebar, the list and the chat.
 */
function lookFor(seed: string): AvatarLook {
	const h = hash(seed);
	return {
		shape: pick<Shape>(h >>> 24, [
			["round", 70],
			["square", 30],
		]),
		glasses: pick<Glasses>(h, [
			["none", 50],
			["round", 30],
			["square", 20],
		]),
		mustache: pick<Mustache>(h >>> 7, [
			["none", 70],
			["curly", 15],
			["brush", 15],
		]),
		headset: (h >>> 21) % 100 < 30,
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
				<filter id="av-blur-s" x="-30%" y="-30%" width="160%" height="160%">
					<feGaussianBlur stdDeviation="1.6" />
				</filter>
				<radialGradient id="av-eye" cx="0.38" cy="0.3" r="0.8">
					<stop offset="0" stopColor="#4B5B68" />
					<stop offset="0.55" stopColor="#1F2A33" />
					<stop offset="1" stopColor="#0C1217" />
				</radialGradient>
				<linearGradient id="av-frame" x1="0" y1="0" x2="0" y2="1">
					<stop offset="0" stopColor="#5A6B78" />
					<stop offset="1" stopColor="#151D23" />
				</linearGradient>
				<linearGradient id="av-frame-red" x1="0" y1="0" x2="0" y2="1">
					<stop offset="0" stopColor="#FF9B7A" />
					<stop offset="1" stopColor="#C5412A" />
				</linearGradient>
				<linearGradient id="av-lens" x1="0" y1="0" x2="1" y2="1">
					<stop offset="0" stopColor="#FFFFFF" stopOpacity="0.6" />
					<stop offset="0.5" stopColor="#FFFFFF" stopOpacity="0.12" />
					<stop offset="1" stopColor="#FFFFFF" stopOpacity="0.3" />
				</linearGradient>
				<linearGradient id="av-hair" x1="0" y1="0" x2="0" y2="1">
					<stop offset="0" stopColor="#A06D54" />
					<stop offset="1" stopColor="#4A2B20" />
				</linearGradient>
				<linearGradient id="av-hair-dark" x1="0" y1="0" x2="0" y2="1">
					<stop offset="0" stopColor="#5F6C75" />
					<stop offset="1" stopColor="#1A2126" />
				</linearGradient>
			</defs>
		</svg>
	);
}

/** Head geometry and the headset band that follows it, per shape. */
const HEAD: Record<
	Shape,
	{
		top: number;
		height: number;
		radius: number | string;
		gloss: { left: number; top: number; width: number };
		band: string;
		pad: string;
		padShine: string;
	}
> = {
	round: {
		top: 48,
		height: 116,
		radius: "50%",
		gloss: { left: 24, top: 13, width: 44 },
		band: "M19 98 C19 24 141 24 141 98",
		pad: "M60 44.5 C70 41 90 41 100 44.5",
		padShine: "M65 42 C73 39.8 85 39.8 93 41.6",
	},
	square: {
		top: 50,
		height: 112,
		radius: 34,
		gloss: { left: 13, top: 9, width: 50 },
		band: "M19 98 V72 C19 48 36 44 60 44 H100 C124 44 141 48 141 72 V98",
		pad: "M62 44 H98",
		padShine: "M66 41.5 H92",
	},
};

/** Eyes are tall superellipses rather than plain ellipses. */
const EYE_LEFT =
	"M62.70 113.00 L62.66 115.40 L62.53 116.98 L62.31 118.29 L62.02 119.41 L61.64 120.35 L61.17 121.12 L60.62 121.72 L59.97 122.15 L59.19 122.41 L58.00 122.50 L56.81 122.41 L56.03 122.15 L55.38 121.72 L54.83 121.12 L54.36 120.35 L53.98 119.41 L53.69 118.29 L53.47 116.98 L53.34 115.40 L53.30 113.00 L53.34 110.60 L53.47 109.02 L53.69 107.71 L53.98 106.59 L54.36 105.65 L54.83 104.88 L55.38 104.28 L56.03 103.85 L56.81 103.59 L58.00 103.50 L59.19 103.59 L59.97 103.85 L60.62 104.28 L61.17 104.88 L61.64 105.65 L62.02 106.59 L62.31 107.71 L62.53 109.02 L62.66 110.60 Z";
const EYE_RIGHT =
	"M106.70 113.00 L106.66 115.40 L106.53 116.98 L106.31 118.29 L106.02 119.41 L105.64 120.35 L105.17 121.12 L104.62 121.72 L103.97 122.15 L103.19 122.41 L102.00 122.50 L100.81 122.41 L100.03 122.15 L99.38 121.72 L98.83 121.12 L98.36 120.35 L97.98 119.41 L97.69 118.29 L97.47 116.98 L97.34 115.40 L97.30 113.00 L97.34 110.60 L97.47 109.02 L97.69 107.71 L97.98 106.59 L98.36 105.65 L98.83 104.88 L99.38 104.28 L100.03 103.85 L100.81 103.59 L102.00 103.50 L103.19 103.59 L103.97 103.85 L104.62 104.28 L105.17 104.88 L105.64 105.65 L106.02 106.59 L106.31 107.71 L106.53 109.02 L106.66 110.60 Z";

const CURLY =
	"M80 126 c-5 -6 -15 -6 -20 0 c-4 5 -10 5 -14 1 c2 9 13 13 22 9 c5 -1.5 9 -3 12 -5.5 c3 2.5 7 4 12 5.5 c9 4 20 0 22 -9 c-4 4 -10 4 -14 -1 c-5 -6 -15 -6 -20 0 z";
const BRUSH =
	"M58 125 q22 -10 44 0 q4 9 -1.5 13 q-20.5 -6 -41 0 q-5.5 -4 -1.5 -13 z";

interface AgentAvatarProps {
	color?: string | null;
	emoji?: string | null;
	/** A named step, or an explicit width in px. Height is 1.1× the width. */
	size?: AvatarSize | number;
	/** Idle sway, glance and blink. Reserve for one avatar per view (the chat
	 * header, the agent page hero) — lists stay still. */
	motion?: boolean;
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
	const cast = hsl(-50, -38, 0.42);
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
								left: 22,
								top: head.top,
								width: 116,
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
							<path
								d="M73.5 130.5 q6.5 3.6 13 0"
								transform="translate(0 3)"
								fill="none"
								stroke="#1F2A33"
								strokeWidth="3"
								strokeLinecap="round"
							/>
						</svg>

						{look.mustache === "curly" && (
							<svg viewBox="0 0 160 176" className="av-anim" style={turn(10.5)}>
								<path d={CURLY} transform="translate(0 4)" filter="url(#av-blur-s)" fill={cast} />
								<path d={CURLY} fill="url(#av-hair)" />
								<path d="M63 125 c4 -3 9 -3 13 0" fill="none" stroke="#FFFFFF" strokeOpacity="0.4" strokeWidth="2.2" strokeLinecap="round" />
								<path d="M84 125 c4 -3 9 -3 13 0" fill="none" stroke="#FFFFFF" strokeOpacity="0.4" strokeWidth="2.2" strokeLinecap="round" />
							</svg>
						)}

						{look.mustache === "brush" && (
							<svg viewBox="0 0 160 176" className="av-anim" style={turn(10.5)}>
								<path d={BRUSH} transform="translate(0 4)" filter="url(#av-blur-s)" fill={cast} />
								<path d={BRUSH} fill="url(#av-hair-dark)" />
								<path d="M65 124.5 q15 -5.5 30 0" fill="none" stroke="#FFFFFF" strokeOpacity="0.35" strokeWidth="2.2" strokeLinecap="round" />
							</svg>
						)}

						{look.glasses === "round" && (
							<svg viewBox="0 0 160 176" className="av-anim" style={turn(12)}>
								<g transform="translate(0 4.5)" filter="url(#av-blur-s)" fill="none" strokeWidth="5.5" stroke={cast}>
									<circle cx="58" cy="113" r="16" />
									<circle cx="102" cy="113" r="16" />
								</g>
								<path d="M42 110 L24 104" stroke="url(#av-frame)" strokeWidth="4.6" strokeLinecap="round" />
								<path d="M118 110 L136 104" stroke="url(#av-frame)" strokeWidth="4.6" strokeLinecap="round" />
								<circle cx="58" cy="113" r="16" fill="url(#av-lens)" />
								<circle cx="102" cy="113" r="16" fill="url(#av-lens)" />
								<circle cx="58" cy="113" r="16" fill="none" stroke="url(#av-frame)" strokeWidth="5" />
								<circle cx="102" cy="113" r="16" fill="none" stroke="url(#av-frame)" strokeWidth="5" />
								<path d="M73.5 111 q6.5 -5 13 0" fill="none" stroke="#2A363F" strokeWidth="5" strokeLinecap="round" />
								<path d="M47 104 q4 -6 11 -7" fill="none" stroke="#FFFFFF" strokeOpacity="0.85" strokeWidth="2.4" strokeLinecap="round" />
								<path d="M91 104 q4 -6 11 -7" fill="none" stroke="#FFFFFF" strokeOpacity="0.85" strokeWidth="2.4" strokeLinecap="round" />
							</svg>
						)}

						{look.glasses === "square" && (
							<svg viewBox="0 0 160 176" className="av-anim" style={turn(12)}>
								<g transform="translate(0 4.5)" filter="url(#av-blur-s)" fill="none" strokeWidth="5.5" stroke={cast}>
									<rect x="40" y="98" width="35" height="30" rx="10" />
									<rect x="85" y="98" width="35" height="30" rx="10" />
								</g>
								<path d="M40 110 L24 104" stroke="url(#av-frame-red)" strokeWidth="4.6" strokeLinecap="round" />
								<path d="M120 110 L136 104" stroke="url(#av-frame-red)" strokeWidth="4.6" strokeLinecap="round" />
								<rect x="40" y="98" width="35" height="30" rx="10" fill="url(#av-lens)" />
								<rect x="85" y="98" width="35" height="30" rx="10" fill="url(#av-lens)" />
								<rect x="40" y="98" width="35" height="30" rx="10" fill="none" stroke="url(#av-frame-red)" strokeWidth="5.2" />
								<rect x="85" y="98" width="35" height="30" rx="10" fill="none" stroke="url(#av-frame-red)" strokeWidth="5.2" />
								<path d="M75 110 h10" stroke="#E0603F" strokeWidth="5.2" strokeLinecap="round" />
								<path d="M47 104 h12" stroke="#FFFFFF" strokeOpacity="0.85" strokeWidth="2.4" strokeLinecap="round" />
								<path d="M92 104 h12" stroke="#FFFFFF" strokeOpacity="0.85" strokeWidth="2.4" strokeLinecap="round" />
							</svg>
						)}



						{look.headset && (
							<svg viewBox="0 0 160 176" className="av-anim" style={turn(3)}>
								<rect x="24" y="93" width="10" height="34" rx="5" filter="url(#av-blur-s)" fill={cast} />
								<rect x="126" y="93" width="10" height="34" rx="5" filter="url(#av-blur-s)" fill={cast} />
								<path d={head.band} fill="none" stroke="url(#av-frame)" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />
								<path d={head.pad} fill="none" stroke="#3A4852" strokeWidth="11" strokeLinecap="round" />
								<path d={head.padShine} fill="none" stroke="#FFFFFF" strokeOpacity="0.3" strokeWidth="2.4" strokeLinecap="round" />
								<path d="M20 120 C20 144 34 152 50 149" fill="none" stroke="#2A363F" strokeWidth="4.2" strokeLinecap="round" />
								<ellipse cx="55" cy="148" rx="8.5" ry="5.8" fill="url(#av-frame)" transform="rotate(-10 55 148)" />
								<path d="M50 146 q4 -2.5 9 -1.5" fill="none" stroke="#FFFFFF" strokeOpacity="0.45" strokeWidth="1.8" strokeLinecap="round" />
								<rect x="9" y="90" width="20" height="38" rx="9.5" fill="url(#av-frame)" />
								<rect x="131" y="90" width="20" height="38" rx="9.5" fill="url(#av-frame)" />
								<rect x="13" y="96" width="4.5" height="20" rx="2.25" fill="#FFFFFF" fillOpacity="0.3" />
								<rect x="135" y="96" width="4.5" height="20" rx="2.25" fill="#FFFFFF" fillOpacity="0.3" />
							</svg>
						)}
					</div>
				</div>
			</div>
		</div>
	);
}

/**
 * Agent avatar, in 3D (three.js): a fuzzy tinted head, round or square, with
 * a derived set of features (glasses, mustache, headset). The tint
 * comes from the agent's colour; the features from its emoji + colour, see
 * `lookFor`.
 *
 * Still avatars are pictures rendered once by a shared offscreen renderer
 * and cached, so a long list costs one WebGL context. `motion` mounts a live
 * scene that follows the pointer — keep it to one or two per view. Without
 * WebGL the flat SVG avatar is shown instead.
 */
export function AgentAvatar(props: AgentAvatarProps) {
	const { color, emoji, size = "md", motion = false, className } = props;
	const width = typeof size === "number" ? size : SIZE_PX[size];
	const height = Math.round(width * 1.1);
	const tint = agentTint(color);
	const { shape, glasses, mustache, headset } = lookFor(`${emoji ?? ""}|${color ?? ""}`);
	const look = useMemo(
		() => ({ tint, shape, glasses, mustache, headset }),
		[tint, shape, glasses, mustache, headset],
	);
	const [src, setSrc] = useState<string | null>(null);
	const [failed, setFailed] = useState(false);
	const liveRef = useRef<HTMLDivElement>(null);

	useEffect(() => {
		if (motion) return;
		let cancelled = false;
		// Supersample 2× past the screen's pixels: drawn 1:1 the hairs alias
		// into sparkle, and a 2:1 downscale is one the browser averages cleanly.
		const dpr = Math.min(window.devicePixelRatio || 1, 3);
		const w = Math.min(1024, Math.round(width * dpr * 2));
		const h = Math.round(w * 1.1);
		void import("./agent-avatar-3d")
			.then((m) => m.renderStill(look, w, h))
			.then((url) => {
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
				cleanup = m.mountLive(host, look, width, height);
				if (!cleanup) setFailed(true);
			})
			.catch(() => {
				if (!cancelled) setFailed(true);
			});
		return () => {
			cancelled = true;
			cleanup?.();
		};
	}, [motion, look, width, height]);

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
						className="block size-full object-contain animate-in fade-in duration-200"
					/>
				)
			)}
		</div>
	);
}
