/**
 * The sign-in pages' avatar scene (three.js): three avatars stand scattered
 * on the ground, nearer and further, each turned its own way. A fourth falls
 * from above onto one of them, bounces off its head, flips in the air and
 * lands in a spot of its own. Afterwards each of the four idles on its
 * own: it looks around, glances at a neighbour, now and then hops, and
 * sways, breathes and blinks. None of them follows the pointer.
 *
 * One canvas and one WebGL context for the whole row. Imported dynamically
 * by `avatar-troupe.tsx`, so three.js stays out of the initial bundle.
 */
import * as THREE from "three";
import {
	addLights,
	buildAvatar,
	createRenderer,
	dispose,
	type Built,
} from "@/components/ui/agent-avatar-3d";

/** Screen pixels per world unit at most; a narrow host shrinks the scene. */
const MAX_PX_PER_UNIT = 36;
/** World units the host's width must always show. */
const SPAN = 10.4;
/** Where the middle of the ground sits, in units above the canvas bottom. */
const GROUND = 2.1;
/** The camera looks down enough for depth to read: further back is higher. */
const TILT = THREE.MathUtils.degToRad(20);
/** Heads are tipped back by this much, so that seen from the raised camera
 * they face the viewer instead of the ground in front of them. */
const FACE_UP = -TILT;

/**
 * Where each avatar stands: across (x), toward the viewer (z), how big (k:
 * the camera has no perspective, so nearer ones are simply larger) and which
 * way it faces at rest. The last spot is where the falling one lands; the
 * one before it is the head it lands on first.
 */
const SPOTS = [
	{ x: -1.85, z: -1.9, k: 0.8, rest: 0.16 },
	{ x: -0.9, z: 2.6, k: 1.2, rest: -0.08 },
	{ x: 0.8, z: -0.9, k: 0.9, rest: -0.05 },
	{ x: 2.45, z: 0.9, k: 1.05, rest: -0.16 },
];

const GRAVITY = 46;
/** Seconds the row stands still before the fourth one drops. */
const START_DELAY = 0.7;
/** How far off-centre it hits the head below: enough to send it sideways. */
const HIT_OFFSET = 0.3;
const BOUNCE_APEX = 1.5;
const SETTLE_APEX = 0.3;
const CONTACT = 0.12;
/** How long the row keeps watching the newcomer once it has landed. */
const GREETING = 1.3;
/** An idle hop: seconds it lasts, and how high it goes. */
const HOP_TIME = 0.6;
const HOP_HEIGHT = 0.34;
/** How far from its spot an idle hop may take it: across, and in depth. */
const ROAM = { x: 0.42, z: 0.55 };

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const easeInOut = (p: number) => (p < 0.5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2);
const bump = (u: number) => Math.sin(Math.PI * clamp(u, 0, 1));

interface Actor {
	avatar: Built;
	/** Where it stands once the scene has played, and how. */
	homeX: number;
	homeZ: number;
	k: number;
	rest: number;
	/** Smoothed gaze: yaw and pitch. */
	gaze: { x: number; y: number };
	/** Offsets its idle sway and blink from its neighbours'. */
	phase: number;
	/** Where it has decided to look, until `nextMove` on the scene's clock. */
	aim: { x: number; y: number };
	nextMove: number;
	hopStart: number;
	/** The ground its current (or last) hop leaves and reaches. */
	hopFrom: { x: number; z: number };
	hopTo: { x: number; z: number };
}

/** Picks what an idle avatar does next: look somewhere, turn back to its
 * resting pose, glance at one of the others, and often hop to another point
 * of the small patch around its spot. Each avatar decides for itself. */
function decide(actor: Actor, actors: Actor[], clock: number, mayHop: boolean) {
	const r = Math.random();
	// Mostly they look at the viewer; the rest are short looks away.
	if (r < 0.55) {
		actor.aim.x = actor.rest;
		actor.aim.y = 0;
	} else if (r < 0.82) {
		actor.aim.x = (Math.random() * 2 - 1) * 0.4;
		actor.aim.y = Math.random() * 0.2 - 0.12;
	} else {
		const others = actors.filter((a) => a !== actor);
		const other = others[Math.floor(Math.random() * others.length)];
		actor.aim.x = Math.sign(other.homeX - actor.homeX) * 0.5;
		actor.aim.y = clamp((other.homeZ - actor.homeZ) * 0.03, -0.1, 0.1);
	}
	if (mayHop && Math.random() < 0.45) {
		// The last hop is long over by the time the next move is decided.
		actor.hopFrom = actor.hopTo;
		const a = Math.random() * Math.PI * 2;
		const d = Math.sqrt(Math.random());
		actor.hopTo = {
			x: actor.homeX + Math.cos(a) * d * ROAM.x,
			z: actor.homeZ + Math.sin(a) * d * ROAM.z,
		};
		actor.hopStart = clock + 0.25;
	}
	actor.nextMove = clock + 1.1 + Math.random() * 3.2;
}

/**
 * Plays the scene in `host` until the returned cleanup is called. `tints` are
 * the head colours, one per spot in `SPOTS`; the last one is the avatar that falls.
 * Returns null without WebGL.
 */
export function mountTroupe(host: HTMLElement, tints: string[]): (() => void) | null {
	const canvas = document.createElement("canvas");
	canvas.style.display = "block";
	canvas.style.width = "100%";
	canvas.style.height = "100%";
	const renderer = createRenderer(canvas);
	if (!renderer) return null;
	host.append(canvas);
	renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));

	const scene = new THREE.Scene();
	addLights(scene);
	const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 60);

	const count = tints.length;
	const actors: Actor[] = tints.map((tint, i) => {
		const avatar = buildAvatar({ tint, shape: "soft" });
		const spot = SPOTS[i % SPOTS.length];
		// Stand on the ground: the avatar's shadow plane at y = 0.
		avatar.root.position.set(spot.x, (avatar.halfHeight + 0.06) * spot.k, spot.z);
		scene.add(avatar.root);
		return {
			avatar,
			homeX: spot.x,
			homeZ: spot.z,
			k: spot.k,
			rest: spot.rest,
			gaze: { x: spot.rest, y: 0 },
			phase: i * 1.37 + Math.random(),
			aim: { x: spot.rest, y: 0 },
			nextMove: Math.random() * 0.6,
			hopStart: -1e9,
			hopFrom: { x: spot.x, z: spot.z },
			hopTo: { x: spot.x, z: spot.z },
		};
	});
	const faller = actors[count - 1];
	const target = actors[count - 2];
	/** The only one that follows the fall with its eyes: the one it lands on.
	 * The others carry on, or the group turns as one and looks mechanical. */
	const watcher = target;
	const hitX = target.homeX + HIT_OFFSET;
	/** Lift at which the faller's base meets the target's crown. */
	const hitLift = 2 * target.avatar.halfHeight * target.k;

	// The view: a fixed scale, so a wider or taller host shows more room
	// around the scene instead of zooming it; only a narrow host shrinks it.
	let viewHeight = 1;
	const fit = () => {
		const w = Math.max(1, host.clientWidth);
		const h = Math.max(1, host.clientHeight);
		renderer.setSize(w, h, false);
		const px = Math.min(MAX_PX_PER_UNIT, w / SPAN);
		const halfW = w / px / 2;
		viewHeight = h / px;
		camera.left = -halfW;
		camera.right = halfW;
		camera.top = viewHeight / 2;
		camera.bottom = -viewHeight / 2;
		const centerY = (viewHeight / 2 - GROUND) / Math.cos(TILT);
		camera.position.set(0, centerY + 20 * Math.sin(TILT), 20 * Math.cos(TILT));
		camera.lookAt(0, centerY, 0);
		camera.updateProjectionMatrix();
	};
	fit();
	const ro = new ResizeObserver(fit);
	ro.observe(host);

	// The fall's timeline, fixed once from the height of the view.
	const startLift = viewHeight / Math.cos(TILT) + 0.4;
	const fallTime = Math.sqrt((2 * (startLift - hitLift)) / GRAVITY);
	const bounceV = Math.sqrt(2 * GRAVITY * BOUNCE_APEX);
	const flightTime = (bounceV + Math.sqrt(bounceV ** 2 + 2 * GRAVITY * hitLift)) / GRAVITY;
	const settleV = Math.sqrt(2 * GRAVITY * SETTLE_APEX);
	const settleTime = (2 * settleV) / GRAVITY;
	const tHit = fallTime;
	const tLaunch = tHit + CONTACT;
	const tLand = tLaunch + flightTime;
	const tHop = tLand + CONTACT;
	const tTouch = tHop + settleTime;
	const tDone = tTouch + CONTACT;

	const still = window.matchMedia("(prefers-reduced-motion: reduce)");

	let visible = true;
	const io = new IntersectionObserver(([entry]) => {
		visible = entry.isIntersecting;
		schedule();
	});
	io.observe(canvas);
	const onVisibility = () => {
		schedule();
	};
	document.addEventListener("visibilitychange", onVisibility);

	let raf = 0;
	let last = 0;
	// The scene's own clock: it only runs while frames are drawn, so the fall
	// waits for a hidden tab instead of being over when the tab is shown.
	let clock = 0;

	function frame(ms: number) {
		raf = 0;
		const dt = last ? Math.min(0.05, (ms - last) / 1000) : 0;
		last = ms;
		clock += dt;
		const calm = still.matches;
		const t = calm ? tDone + GREETING + 1 : clock - START_DELAY;

		/* ----- the faller's path ----- */
		let x = faller.homeX;
		// It comes down in the target's plane and at its size, and crosses to
		// its own depth and size during the flight.
		let z = faller.homeZ;
		let k = faller.k;
		let lift = 0;
		let squash = 0;
		let roll = 0;
		let targetSquash = 0;
		if (t < tHit) {
			const s = Math.max(0, t);
			x = hitX;
			z = target.homeZ;
			k = target.k;
			lift = startLift - (GRAVITY * s * s) / 2;
			squash = -0.07 * (s / fallTime) ** 2;
		} else if (t < tLaunch) {
			const u = (t - tHit) / CONTACT;
			x = hitX;
			z = target.homeZ;
			k = target.k;
			targetSquash = 0.13 * bump(u);
			lift = hitLift * (1 - targetSquash);
			squash = 0.14 * bump(u);
		} else if (t < tLand) {
			const s = t - tLaunch;
			const f = s / flightTime;
			x = hitX + (faller.homeX - hitX) * f;
			z = target.homeZ + (faller.homeZ - target.homeZ) * f;
			k = target.k + (faller.k - target.k) * f;
			lift = hitLift + bounceV * s - (GRAVITY * s * s) / 2;
			// One flip, as the eye counts it: the head is the same upside down
			// (a rounded box, eyes at mid-height), so a full turn reads as two
			// flips. Half a turn reads as one, and the head is put back upright
			// on landing, while it is squashed with its eyes shut.
			roll = -Math.PI * (0.6 * f + 0.4 * easeInOut(f));
		} else if (t < tHop) {
			squash = 0.17 * bump((t - tLand) / CONTACT);
		} else if (t < tTouch) {
			const s = t - tHop;
			lift = settleV * s - (GRAVITY * s * s) / 2;
		} else if (t < tDone) {
			squash = 0.07 * bump((t - tTouch) / CONTACT);
		}
		if (t >= tLaunch) {
			// The head that was landed on springs back and wobbles to rest.
			const s = t - tLaunch;
			targetSquash = -0.07 * Math.exp(-8 * s) * Math.sin(24 * s);
		}

		const playing = !calm && t >= 0 && t < tDone + GREETING;
		const follow = 1 - Math.exp(-dt * 7);

		for (const actor of actors) {
			const { avatar } = actor;
			const isFaller = actor === faller;
			const time = clock + actor.phase;

			/* ----- where it looks ----- */
			let yaw = 0;
			let pitch = 0;
			if (playing && actor === watcher) {
				// It watches the newcomer come down, then land.
				yaw = clamp((x - actor.homeX) * 0.16, -0.6, 0.6);
				pitch = -clamp(lift * 0.1, 0, 0.5);
			} else if (playing && isFaller) {
				if (t < tHit) pitch = 0.3;
				else if (t >= tDone) yaw = -0.45;
			} else if (!calm && (!isFaller || t >= tDone)) {
				// The one about to be landed on stays where the fall is aimed.
				const mayHop = actor !== target || calm || t > tLaunch + 0.6;
				if (clock >= actor.nextMove) decide(actor, actors, clock, mayHop);
				yaw = actor.aim.x;
				pitch = actor.aim.y;
			}
			const lead = yaw - actor.gaze.x;
			actor.gaze.x += lead * follow;
			actor.gaze.y += (pitch - actor.gaze.y) * follow;

			/* ----- body ----- */
			// An idle hop: crouch, jump to the new point, land.
			const hop = (clock - actor.hopStart) / HOP_TIME;
			const across = clamp((hop - 0.15) / 0.6, 0, 1);
			const groundX = actor.hopFrom.x + (actor.hopTo.x - actor.hopFrom.x) * across;
			const groundZ = actor.hopFrom.z + (actor.hopTo.z - actor.hopFrom.z) * across;
			const hopping = !calm && hop > 0 && hop < 1;
			const hopLift = hopping ? HOP_HEIGHT * bump((hop - 0.15) / 0.6) : 0;
			const hopSquash = !hopping
				? 0
				: hop < 0.18
					? 0.09 * bump(hop / 0.18)
					: hop > 0.75
						? 0.06 * bump((hop - 0.75) / 0.25)
						: 0;
			const s = (isFaller ? squash : actor === target ? targetSquash : 0) + hopSquash;
			const flying = isFaller && t >= tLaunch && t < tLand;
			const sway = calm || flying ? 0 : Math.sin(time * 0.9) * 0.03;
			avatar.head.rotation.set(
				FACE_UP + (flying ? 0 : actor.gaze.y),
				flying ? 0 : actor.gaze.x,
				(isFaller ? roll : 0) + sway,
			);
			// Squash about the base, so the head presses into what it stands on.
			avatar.head.scale.set(1 + s * 0.6, 1 - s, 1 + s * 0.6);
			const size = isFaller ? k : actor.k;
			// `lift` is in world units; the head moves in its root's.
			avatar.head.position.y = (isFaller ? lift / size : 0) + hopLift - s * avatar.halfHeight;
			const arrived = !isFaller || t >= tDone;
			avatar.root.position.set(
				arrived ? groundX : x,
				(avatar.halfHeight + 0.06) * size,
				arrived ? groundZ : z,
			);
			const breathe = calm ? 0 : Math.sin(time * 1.8) * 0.012;
			avatar.root.scale.set(size * (1 + breathe), size * (1 - breathe), size * (1 + breathe));

			/* ----- eyes ----- */
			const cycle = time % 4.2;
			let shut = calm ? 0 : Math.max(0, 1 - Math.abs(cycle - 3.9) / 0.1);
			// Being landed on, and landing, both make you close your eyes.
			if (actor === target && t >= tHit && t < tLaunch + 0.12) shut = 1;
			if (isFaller && t >= tLand && t < tHop) shut = 1;
			for (const eye of avatar.eyes) {
				eye.scale.y = 1 - 0.9 * shut;
				eye.position.x = lead * 0.06;
			}

			/* ----- ground shadow ----- */
			if (!isFaller) {
				const air = hopLift / HOP_HEIGHT;
				avatar.shadow.scale.set(1 - 0.2 * air, 0.55 * (1 - 0.2 * air), 1);
				avatar.shadow.material.opacity = 1 - 0.35 * air;
			} else {
				const air = clamp((lift + hopLift) / 5, 0, 1);
				// No shadow while it is above another head: only once it is on
				// its way to its own spot.
				const clear = clamp((x - hitX) / ((faller.homeX - hitX) * 0.5), 0, 1);
				avatar.shadow.scale.set(1 - 0.4 * air, 0.55 * (1 - 0.4 * air), 1);
				avatar.shadow.material.opacity = (1 - 0.8 * air) * clear;
			}
		}

		renderer?.render(scene, camera);
		schedule();
	}
	function schedule() {
		if (raf || !visible || document.hidden) {
			if (!raf) last = 0;
			return;
		}
		raf = requestAnimationFrame(frame);
	}
	schedule();

	return () => {
		if (raf) cancelAnimationFrame(raf);
		ro.disconnect();
		io.disconnect();
		document.removeEventListener("visibilitychange", onVisibility);
		for (const actor of actors) dispose(actor.avatar.root);
		renderer.dispose();
		renderer.forceContextLoss();
		canvas.remove();
	};
}
