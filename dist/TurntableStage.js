import { jsx as _jsx } from "react/jsx-runtime";
import * as React from 'react';
import * as THREE from 'three';
import { RectAreaLightUniformsLib } from 'three/examples/jsm/lights/RectAreaLightUniformsLib.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { useHeroAnimationFrame, useHeroAssetGate } from '@crazygl/core';
/* ─────────────────────────────────────────────────────────────────────────
   TurntableStage — three.js stage for the Product Turntable Studio hero. The
   physics statement lives in index.tsx; this file implements it.

   Coordinate spaces
     • world      — three.js world. Floor at y=0; disc top a hair above. Up=+Y.
     • model      — loaded GLB local space; we centre + normalise it so its
                    floor sits at local y=0 and largest dim ≈ 0.95.
     • stage-local— inside stageGroup (carries world translate productX/Y +
                    stageTilt X-rotation). Disc + product + AO live here.
     • u_input    — runtime pointer in 0..1 (top-left origin). Mapped to a
                    camera orbit; Y is FLIPPED (page-down → camera tilts down).
   ───────────────────────────────────────────────────────────────────────── */
// RectAreaLight LUTs — init once at module scope. Without this, RectAreaLights
// render as solid white squares or contribute nothing. Idempotent.
let __ralInitDone = false;
function ensureRectAreaLightLib() {
    if (__ralInitDone)
        return;
    try {
        RectAreaLightUniformsLib.init();
        __ralInitDone = true;
    }
    catch {
        // SSR / no-DOM — init re-runs when the real effect mounts.
    }
}
function hex(c) {
    return new THREE.Color(c);
}
const SKY_STOPS = [
    { pos: 0.00, rgb: [1.05, 1.02, 0.95] }, // cool-warm ceiling
    { pos: 0.32, rgb: [0.78, 0.80, 0.86] }, // neutral upper
    { pos: 0.52, rgb: [0.50, 0.53, 0.60] }, // soft mid (no horizon band)
    { pos: 0.76, rgb: [0.28, 0.30, 0.36] }, // cool lower
    { pos: 1.00, rgb: [0.12, 0.13, 0.17] }, // dark studio floor
];
const ENV_BOXES = [
    // PRIMARY KEY — hot warm softbox upper-left. The signature rectangular
    // streak on polished metal.
    { u: 0.26, v: 0.22, radiusPx: 210, core: [5.0, 4.4, 3.2], halo: [1.3, 1.0, 0.6], haloStop: 0.40 },
    // Bright hot pin-core inside the key for a sharp sun glint.
    { u: 0.24, v: 0.18, radiusPx: 70, core: [11.0, 10.0, 8.5], halo: [3.0, 2.5, 1.6], haloStop: 0.28 },
    // COOL FILL softbox upper-right.
    { u: 0.76, v: 0.28, radiusPx: 190, core: [2.8, 3.2, 4.4], halo: [0.7, 0.9, 1.4], haloStop: 0.42 },
    // Slim top rim accent.
    { u: 0.52, v: 0.07, radiusPx: 120, core: [5.0, 5.2, 5.6], halo: [1.4, 1.4, 1.6], haloStop: 0.30 },
    // Mid-latitude accent gleams (tiny sparkle highlights on a polished body).
    { u: 0.10, v: 0.44, radiusPx: 52, core: [3.4, 3.0, 2.2], halo: [0.9, 0.7, 0.4], haloStop: 0.30 },
    { u: 0.90, v: 0.46, radiusPx: 52, core: [2.8, 3.0, 3.8], halo: [0.6, 0.8, 1.2], haloStop: 0.30 },
    { u: 0.62, v: 0.50, radiusPx: 36, core: [3.6, 3.4, 3.0], halo: [0.9, 0.7, 0.5], haloStop: 0.35 },
    // Cool floor bounce — radial blobs, NOT a band.
    { u: 0.34, v: 0.84, radiusPx: 160, core: [0.55, 0.62, 0.80], halo: [0.16, 0.18, 0.24], haloStop: 0.40 },
    { u: 0.70, v: 0.88, radiusPx: 150, core: [0.70, 0.62, 0.50], halo: [0.18, 0.16, 0.12], haloStop: 0.40 },
];
function buildStudioHDR() {
    const W = 1024;
    const H = 512;
    const data = new Float32Array(W * H * 4);
    const smix = (a, b, t) => {
        const u = Math.max(0, Math.min(1, t));
        return a + (b - a) * (u * u * (3 - 2 * u));
    };
    const sampleSky = (v) => {
        let lo = SKY_STOPS[0];
        let hi = SKY_STOPS[SKY_STOPS.length - 1];
        for (let i = 0; i < SKY_STOPS.length - 1; i++) {
            if (v >= SKY_STOPS[i].pos && v <= SKY_STOPS[i + 1].pos) {
                lo = SKY_STOPS[i];
                hi = SKY_STOPS[i + 1];
                break;
            }
        }
        const span = Math.max(1e-6, hi.pos - lo.pos);
        const t = (v - lo.pos) / span;
        return [smix(lo.rgb[0], hi.rgb[0], t), smix(lo.rgb[1], hi.rgb[1], t), smix(lo.rgb[2], hi.rgb[2], t)];
    };
    // 1) Vertical sky gradient.
    for (let y = 0; y < H; y++) {
        const v = y / (H - 1);
        const [r, g, b] = sampleSky(v);
        for (let x = 0; x < W; x++) {
            const i = (y * W + x) * 4;
            data[i] = r;
            data[i + 1] = g;
            data[i + 2] = b;
            data[i + 3] = 1.0;
        }
    }
    // 2) Additively splat each softbox as a Gaussian radial disc. Wrap in x so
    //    a softbox near the seam has no cut edge.
    for (const box of ENV_BOXES) {
        const cx = box.u * W;
        const cy = box.v * H;
        const r = box.radiusPx;
        const x0 = Math.floor(cx - r * 2.2);
        const x1 = Math.ceil(cx + r * 2.2);
        const y0 = Math.max(0, Math.floor(cy - r * 2.2));
        const y1 = Math.min(H - 1, Math.ceil(cy + r * 2.2));
        const sig = r * 0.55;
        const inv2sigSq = 1.0 / (2.0 * sig * sig);
        const [coreR, coreG, coreB] = box.core;
        const [haloR, haloG, haloB] = box.halo;
        const haloStop = box.haloStop;
        for (let y = y0; y <= y1; y++) {
            for (let xRaw = x0; xRaw <= x1; xRaw++) {
                const x = ((xRaw % W) + W) % W;
                const dx = xRaw - cx;
                const dy = y - cy;
                const d2 = dx * dx + dy * dy;
                if (d2 > r * r * 4.84)
                    continue;
                const d = Math.sqrt(d2);
                const dN = d / r;
                const fall = Math.exp(-d2 * inv2sigSq);
                let cr, cg, cb;
                if (dN < haloStop) {
                    const t = dN / haloStop;
                    const ts = t * t * (3 - 2 * t);
                    cr = coreR + (haloR - coreR) * ts;
                    cg = coreG + (haloG - coreG) * ts;
                    cb = coreB + (haloB - coreB) * ts;
                }
                else {
                    const t = Math.min(1, (dN - haloStop) / (1.4 - haloStop));
                    const ts = t * t * (3 - 2 * t);
                    cr = haloR * (1 - ts);
                    cg = haloG * (1 - ts);
                    cb = haloB * (1 - ts);
                }
                const i = (y * W + x) * 4;
                data[i] += cr * fall;
                data[i + 1] += cg * fall;
                data[i + 2] += cb * fall;
            }
        }
    }
    const tex = new THREE.DataTexture(data, W, H, THREE.RGBAFormat, THREE.FloatType);
    tex.mapping = THREE.EquirectangularReflectionMapping;
    // Float data is LINEAR — do NOT mark sRGB; PMREM expects linear.
    tex.colorSpace = THREE.LinearSRGBColorSpace;
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.needsUpdate = true;
    return tex;
}
/* Soft radial contact-AO texture — darkens directly under the product so it
   reads as grounded on the disc, not floating. */
function buildContactAOTexture(size = 256) {
    const cv = document.createElement('canvas');
    cv.width = cv.height = size;
    const ctx = cv.getContext('2d');
    const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    g.addColorStop(0.0, 'rgba(0,0,0,0.78)');
    g.addColorStop(0.35, 'rgba(0,0,0,0.40)');
    g.addColorStop(0.7, 'rgba(0,0,0,0.10)');
    g.addColorStop(1.0, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
}
export default function TurntableStage(props) {
    const { rootRef, size, input, reducedMotion, productSide, productX, productY, stageTilt, cameraDistance, zoomAmount, parallaxStrength, dragInertia, productModel, productScale, modelLift, turntableSpeed, useGlbMaterials, productColor, productMetallic, productRoughness, discColor, discRadius, discThickness, discMetallic, discRoughness, discRimColor, rimGlow, floorColor, environmentImage, envIntensity, exposure, keyColor, keyIntensity, fillColor, fillIntensity, bgTopColor, bgBottomColor, } = props;
    const canvasRef = React.useRef(null);
    // Readiness gate: the hero is "ready" once BOTH required async assets — the
    // product GLB and the environment texture — have settled (success, failure,
    // or empty/built-in/skipped). Track each, flip the single gate true once
    // both settle, so onReady never fires early and never hangs.
    const [assetReady, setAssetReady] = React.useState(false);
    useHeroAssetGate(assetReady);
    const settle = React.useRef({ model: false, env: false });
    const markSettled = React.useCallback((which) => {
        settle.current[which] = true;
        if (settle.current.model && settle.current.env)
            setAssetReady(true);
    }, []);
    // All long-lived three objects live in one ref so the init effect is
    // one-shot and prop-sync effects mutate in place (no rebuild churn).
    const s = React.useRef({
        ready: false,
        renderer: null, scene: null, camera: null,
        pmrem: null, envRT: null, envMap: null, userEnvMap: null,
        bgPlane: null, bgMat: null,
        stageGroup: null, // world translate + stageTilt
        spinGroup: null, // turntable Y-rotation; product lives inside
        productRoot: null,
        discMesh: null, discRim: null,
        floorMesh: null,
        contactAO: null, contactAOTex: null,
        keyLight: null, fillLight: null, hemi: null,
        overrideMat: null,
        // gating
        envLoaded: false, startMs: 0,
        // keys to detect prop changes
        productKey: '', envKey: '__init__',
        // GLB prefetch (started in init, consumed by the load effect)
        prefetchModel: '', prefetchGLB: null,
        // model bbox (stage-local, post-fit)
        fitScale: 1, modelMinY: 0, modelMaxY: 0,
        // camera lerp
        camYaw: 0, camPitch: 0, camZoom: 0,
        // turntable phase + drag
        turntablePhase: undefined,
        dragging: false, dragYaw: 0, dragVelocity: 0,
        dragLastX: 0, dragLastT: 0, dragInertiaUntil: 0,
    });
    /* ── One-shot init ────────────────────────────────────────────────── */
    React.useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas)
            return;
        const state = s.current;
        // Kick off the GLB network fetch FIRST so the download overlaps the
        // synchronous renderer/PMREM/HDR build below. The GLB-load effect picks
        // up this in-flight promise instead of starting a fresh fetch.
        if (productModel) {
            state.prefetchModel = productModel;
            state.prefetchGLB = new GLTFLoader().loadAsync(productModel).catch((err) => {
                console.error('[product-turntable-studio] GLB load failed:', err);
                return null;
            });
        }
        const renderer = new THREE.WebGLRenderer({
            canvas, antialias: true, alpha: true,
            premultipliedAlpha: false, powerPreference: 'high-performance',
        });
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = exposure;
        // 0.85× DPR — GLB + IBL is fill-rate bound on software WebGL.
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5) * 0.85);
        renderer.shadowMap.enabled = false; // contact-AO disc handles grounding.
        renderer.setClearColor(0x000000, 0);
        state.renderer = renderer;
        const scene = new THREE.Scene();
        scene.background = null; // own gradient plane; never the HDRI (skill rule).
        state.scene = scene;
        // 30° fov — long-lens product-shot compression. Subject centred so the
        // heading copy (vertical middle of <crazygl-content>) overlaps it.
        const camera = new THREE.PerspectiveCamera(30, 16 / 9, 0.05, 60);
        camera.position.set(0, 0.7, cameraDistance);
        camera.lookAt(0, 0.5, 0);
        state.camera = camera;
        ensureRectAreaLightLib();
        // Soft hemisphere fill — gentle underside lift so the dark body keeps
        // detail in shadow.
        const hemi = new THREE.HemisphereLight(0xdfe8ff, 0x1a1c24, 0.45);
        scene.add(hemi);
        state.hemi = hemi;
        // KEY — warm RectAreaLight front-left → rectangular specular streak.
        const key = new THREE.RectAreaLight(hex(keyColor), keyIntensity * 6.0, 3.2, 2.4);
        key.position.set(-2.2, 3.0, 2.6);
        key.lookAt(0, 0.55, 0);
        scene.add(key);
        state.keyLight = key;
        // FILL — cool RectAreaLight back-right → silhouette separation.
        const fill = new THREE.RectAreaLight(hex(fillColor), fillIntensity * 5.0, 2.4, 2.2);
        fill.position.set(2.4, 2.4, -2.0);
        fill.lookAt(0, 0.55, 0);
        scene.add(fill);
        state.fillLight = fill;
        // Background gradient plane: vertical gradient + soft vignette + grain.
        const bgGeom = new THREE.PlaneGeometry(48, 28);
        const bgMat = new THREE.ShaderMaterial({
            uniforms: {
                u_top: { value: hex(bgTopColor) },
                u_bot: { value: hex(bgBottomColor) },
                u_time: { value: 0 },
            },
            vertexShader: /* glsl */ `
				varying vec2 vUv;
				void main() {
					vUv = uv;
					gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
				}
			`,
            fragmentShader: /* glsl */ `
				precision highp float;
				varying vec2 vUv;
				uniform vec3 u_top;
				uniform vec3 u_bot;
				uniform float u_time;
				// Coordinate spaces:
				//   vUv  — 0..1 over the bg plane, origin bottom-left.
				//   gl_FragCoord.xy — pixel space.

				// Multi-step non-linear hash (skill rule: no fract(sin) moire).
				float filmGrain(vec2 fragCoord, float seed) {
					vec2 p = fract((fragCoord + vec2(seed * 7919.0, seed * 1283.0))
						* vec2(123.34, 456.21));
					p += dot(p, p + 45.32);
					return fract(p.x * p.y);
				}

				void main() {
					float t = clamp(vUv.y, 0.0, 1.0);
					vec3 col = mix(u_bot, u_top, smoothstep(0.0, 1.0, t));

					// Soft pooled glow behind the subject (centre-low) so the
					// product reads against a lit backdrop rather than flat fill.
					vec2 c = vUv - vec2(0.5, 0.42);
					float pool = smoothstep(0.6, 0.0, length(c * vec2(1.1, 1.6)));
					col += u_top * 0.10 * pool;

					// Radial vignette darker at corners.
					vec2 vc = vUv - 0.5;
					float vig = smoothstep(0.55, 1.15, length(vc) * 1.2);
					col *= mix(1.0, 0.82, vig);

					// Film grain — tiny amplitude for richness, not speckle.
					float seed = fract(u_time * 71.41);
					float g = filmGrain(gl_FragCoord.xy, seed);
					col += (g - 0.5) * 0.020;

					gl_FragColor = vec4(col, 1.0);
				}
			`,
            depthWrite: false,
            depthTest: false,
            side: THREE.DoubleSide,
        });
        const bgPlane = new THREE.Mesh(bgGeom, bgMat);
        bgPlane.position.set(0, 0, -14);
        bgPlane.renderOrder = -1000;
        scene.add(bgPlane);
        state.bgPlane = bgPlane;
        state.bgMat = bgMat;
        // Studio floor: a large matte base plane providing a tonal backdrop
        // under the turntable. Non-reflective — the polished mirror disc has
        // been removed.
        //
        // Floor is pushed BELOW the turntable's base plane (y = FLOOR_DROP
        // world units down) so that stageTilt + camera parallax can never
        // drive the disc/product edges through the floor. The disc still
        // reads as grounded thanks to the contact-AO plane that lives inside
        // spinGroup (tracks the tilt), so the visible studio floor is purely
        // a tonal backdrop — the "studio cyclorama" look.
        const FLOOR_DROP = 0.6;
        const floorGeom = new THREE.PlaneGeometry(40, 40);
        const floorMat = new THREE.MeshStandardMaterial({
            color: hex(floorColor),
            roughness: 0.62,
            metalness: 0.15,
            envMapIntensity: 0.9,
        });
        const floor = new THREE.Mesh(floorGeom, floorMat);
        floor.rotation.x = -Math.PI / 2;
        floor.position.y = -FLOOR_DROP;
        scene.add(floor);
        state.floorMesh = floor;
        // Turntable disc + product live inside spinGroup (Y-rotation), which
        // lives inside stageGroup (world translate + stageTilt).
        const stageGroup = new THREE.Group();
        scene.add(stageGroup);
        state.stageGroup = stageGroup;
        const spinGroup = new THREE.Group();
        stageGroup.add(spinGroup);
        state.spinGroup = spinGroup;
        // Disc: thin bevelled cylinder. Beziers spin WITH the product so any
        // engraving / texture on the disc would rotate too (premium turntable).
        const discGeom = new THREE.CylinderGeometry(discRadius, discRadius * 0.93, discThickness, 96, 1, false);
        const discMat = new THREE.MeshStandardMaterial({
            color: hex(discColor),
            metalness: discMetallic,
            roughness: discRoughness,
            envMapIntensity: 1.0,
        });
        const disc = new THREE.Mesh(discGeom, discMat);
        disc.position.set(0, 0, 0);
        disc.userData.r = discRadius;
        disc.userData.t = discThickness;
        spinGroup.add(disc);
        state.discMesh = disc;
        // Emissive rim ring just above the disc edge.
        const rimGeom = new THREE.RingGeometry(discRadius * 0.985, discRadius * 1.02, 96);
        const rimMat = new THREE.MeshBasicMaterial({
            color: hex(discRimColor),
            transparent: true,
            opacity: 0.85,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            side: THREE.DoubleSide,
        });
        const rim = new THREE.Mesh(rimGeom, rimMat);
        rim.rotation.x = -Math.PI / 2;
        rim.position.y = discThickness * 0.51;
        spinGroup.add(rim);
        state.discRim = rim;
        // Contact-AO disc — under the PRODUCT (inside spinGroup so it tracks).
        const aoTex = buildContactAOTexture(256);
        state.contactAOTex = aoTex;
        const aoGeom = new THREE.PlaneGeometry(1.0, 1.0);
        const aoMat = new THREE.MeshBasicMaterial({
            map: aoTex, transparent: true, depthWrite: false, color: 0xffffff,
        });
        const ao = new THREE.Mesh(aoGeom, aoMat);
        ao.rotation.x = -Math.PI / 2;
        ao.position.set(0, discThickness * 0.5 + 0.004, 0);
        ao.renderOrder = 4;
        spinGroup.add(ao);
        state.contactAO = ao;
        // PMREM + the built-in TRUE HDR environment (used when no user HDRI).
        state.pmrem = new THREE.PMREMGenerator(renderer);
        state.pmrem.compileEquirectangularShader();
        state.ready = true;
        state.startMs = (typeof performance !== 'undefined' ? performance.now() : Date.now());
        return () => {
            const st = s.current;
            st.ready = false;
            st.discMesh?.geometry?.dispose?.();
            st.discMesh?.material?.dispose?.();
            st.discRim?.geometry?.dispose?.();
            st.discRim?.material?.dispose?.();
            st.contactAO?.geometry?.dispose?.();
            st.contactAO?.material?.dispose?.();
            st.contactAOTex?.dispose?.();
            st.floorMesh?.geometry?.dispose?.();
            st.floorMesh?.material?.dispose?.();
            st.bgPlane?.geometry?.dispose?.();
            st.bgMat?.dispose?.();
            st.productRoot?.traverse?.((c) => { if (c.isMesh)
                c.geometry?.dispose?.(); });
            st.overrideMat?.dispose?.();
            st.envMap?.dispose?.();
            st.userEnvMap?.dispose?.();
            st.envRT?.dispose?.();
            st.pmrem?.dispose?.();
            st.renderer?.dispose?.();
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    /* ── Environment: built-in HDR or user equirect ──────────────────── */
    React.useEffect(() => {
        const state = s.current;
        if (!state.ready)
            return;
        const key = environmentImage || '__builtin__';
        if (state.envKey === key)
            return;
        state.envKey = key;
        if (!environmentImage) {
            // Built-in procedural TRUE HDR.
            const envTex = buildStudioHDR();
            const rt = state.pmrem.fromEquirectangular(envTex);
            envTex.dispose();
            if (state.envRT)
                state.envRT.dispose();
            state.envRT = rt;
            state.envMap = rt.texture;
            state.scene.environment = rt.texture;
            applyEnvIntensity(state, envIntensity);
            state.envLoaded = true;
            markSettled('env');
            return;
        }
        // User-supplied equirect image.
        const loader = new THREE.TextureLoader();
        loader.setCrossOrigin?.('anonymous');
        loader.load(environmentImage, (tex) => {
            markSettled('env');
            if (!state.ready) {
                tex.dispose();
                return;
            }
            tex.mapping = THREE.EquirectangularReflectionMapping;
            tex.colorSpace = THREE.SRGBColorSpace;
            const env = state.pmrem.fromEquirectangular(tex).texture;
            tex.dispose();
            if (state.userEnvMap)
                state.userEnvMap.dispose();
            state.userEnvMap = env;
            state.scene.environment = env;
            applyEnvIntensity(state, envIntensity);
            state.envLoaded = true;
        }, undefined, (err) => {
            console.error('[product-turntable-studio] env load failed:', err);
            state.envLoaded = true; // don't permanently blank.
            markSettled('env');
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [environmentImage]);
    /* ── Load product GLB ─────────────────────────────────────────────── */
    React.useEffect(() => {
        const state = s.current;
        if (!state.ready)
            return;
        // Already showing this exact model — nothing to do. (Don't gate on a
        // key set BEFORE load: a StrictMode / Suspense double-mount would then
        // cancel the first load yet skip the reload, leaving no product.)
        if (state.productKey === productModel && state.productRoot)
            return;
        // Bump the generation so an in-flight older load discards itself.
        const gen = (state.loadGen = (state.loadGen || 0) + 1);
        if (!productModel) {
            state.productKey = productModel;
            if (state.productRoot) {
                state.spinGroup.remove(state.productRoot);
                state.productRoot.traverse?.((c) => { if (c.isMesh)
                    c.geometry?.dispose?.(); });
                state.productRoot = null;
            }
            markSettled('model');
            return;
        }
        // Reuse the in-flight fetch started in the init effect when the model
        // matches; otherwise start a fresh fetch. Either way the bytes arrive
        // via the same loadAsync promise.
        let gltfPromise;
        if (state.prefetchModel === productModel && state.prefetchGLB) {
            gltfPromise = state.prefetchGLB;
            state.prefetchGLB = null;
        }
        else {
            gltfPromise = new GLTFLoader().loadAsync(productModel).catch((err) => {
                console.error('[product-turntable-studio] GLB load failed:', err);
                return null;
            });
        }
        gltfPromise.then((gltf) => {
            // Failure (null) is terminal: settle so the gate never hangs.
            if (!gltf) {
                markSettled('model');
                return;
            }
            // Discard only if a NEWER load superseded this one (model
            // changed) or the stage tore down. A bare remount of the SAME
            // model is fine — gen still matches. A superseding load settles
            // the gate, so don't mark on the gen-stale branch.
            if (gen !== state.loadGen || !state.ready)
                return;
            markSettled('model');
            state.productKey = productModel;
            if (state.productRoot) {
                state.spinGroup.remove(state.productRoot);
                state.productRoot.traverse?.((c) => { if (c.isMesh)
                    c.geometry?.dispose?.(); });
            }
            const root = new THREE.Group();
            root.add(gltf.scene);
            // Auto-fit: largest dim ≈ 1.12; floor at local y=0; XZ centred.
            const bbox = new THREE.Box3().setFromObject(gltf.scene);
            const sizeV = new THREE.Vector3();
            const center = new THREE.Vector3();
            bbox.getSize(sizeV);
            bbox.getCenter(center);
            const maxDim = Math.max(sizeV.x, sizeV.y, sizeV.z) || 1;
            // Target largest dim ≈ 1.12 so the product commands the frame
            // (the disc radius is ~0.95, so this sits proud on the platform).
            const fitScale = 1.12 / maxDim;
            gltf.scene.position.set(-center.x * fitScale, -bbox.min.y * fitScale, -center.z * fitScale);
            gltf.scene.scale.setScalar(fitScale);
            state.fitScale = fitScale;
            state.modelMinY = 0; // floor sits at 0 post-fit
            state.modelMaxY = sizeV.y * fitScale; // top of subject
            applyProductMaterials(state, useGlbMaterials, productColor, productMetallic, productRoughness, envIntensity);
            state.spinGroup.add(root);
            state.productRoot = root;
        });
        // No cleanup-cancel: the generation counter handles supersession. A
        // double-mount of the same model lets the load apply once.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [productModel]);
    /* ── Material override sync (gated by useGlbMaterials) ────────────── */
    React.useEffect(() => {
        const state = s.current;
        if (!state.ready || !state.productRoot)
            return;
        applyProductMaterials(state, useGlbMaterials, productColor, productMetallic, productRoughness, envIntensity);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [useGlbMaterials, productColor, productMetallic, productRoughness]);
    /* ── Disc / floor / rim / light / bg / env sync ───────────────────── */
    React.useEffect(() => {
        const state = s.current;
        if (!state.ready)
            return;
        // BG gradient.
        state.bgMat.uniforms.u_top.value.copy(hex(bgTopColor));
        state.bgMat.uniforms.u_bot.value.copy(hex(bgBottomColor));
        // Disc material.
        const disc = state.discMesh;
        disc.material.color.copy(hex(discColor));
        disc.material.metalness = discMetallic;
        disc.material.roughness = discRoughness;
        disc.material.envMapIntensity = envIntensity;
        disc.material.needsUpdate = true;
        // Rebuild disc geometry only if dimensions changed.
        const needsRebuild = Math.abs((disc.userData.r ?? -1) - discRadius) > 1e-3 ||
            Math.abs((disc.userData.t ?? -1) - discThickness) > 1e-3;
        if (needsRebuild) {
            disc.geometry.dispose();
            disc.geometry = new THREE.CylinderGeometry(discRadius, discRadius * 0.93, discThickness, 96, 1, false);
            disc.userData.r = discRadius;
            disc.userData.t = discThickness;
            state.discRim.geometry.dispose();
            state.discRim.geometry = new THREE.RingGeometry(discRadius * 0.985, discRadius * 1.02, 96);
            state.discRim.position.y = discThickness * 0.51;
            state.contactAO.position.y = discThickness * 0.5 + 0.004;
        }
        // Rim glow.
        state.discRim.material.color.copy(hex(discRimColor));
        state.discRim.material.opacity = Math.min(1.5, rimGlow);
        // Floor.
        state.floorMesh.material.color.copy(hex(floorColor));
        state.floorMesh.material.envMapIntensity = Math.min(1.6, 0.9 * envIntensity);
        // Lights.
        state.keyLight.color.copy(hex(keyColor));
        state.keyLight.intensity = keyIntensity * 6.0;
        state.fillLight.color.copy(hex(fillColor));
        state.fillLight.intensity = fillIntensity * 5.0;
        // Tonemap.
        state.renderer.toneMappingExposure = exposure;
        // Env intensity → product + disc.
        applyEnvIntensity(state, envIntensity);
    }, [
        bgTopColor, bgBottomColor,
        discColor, discRadius, discThickness, discMetallic, discRoughness,
        discRimColor, rimGlow,
        floorColor,
        keyColor, keyIntensity, fillColor, fillIntensity,
        exposure, envIntensity,
    ]);
    /* ── Drag-spin (press & drag horizontally to free-spin) ───────────── */
    React.useEffect(() => {
        const el = rootRef?.current;
        if (!el)
            return;
        const state = s.current;
        const onDown = (e) => {
            if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse')
                return;
            state.dragging = true;
            state.dragVelocity = 0;
            state.dragLastX = e.clientX;
            state.dragLastT = (typeof performance !== 'undefined' ? performance.now() : Date.now());
            try {
                e.target?.setPointerCapture?.(e.pointerId);
            }
            catch { /* noop */ }
        };
        const onMove = (e) => {
            if (!state.dragging)
                return;
            const now = (typeof performance !== 'undefined' ? performance.now() : Date.now());
            const dx = e.clientX - state.dragLastX;
            const dt = Math.max(1, now - state.dragLastT);
            const w = el.getBoundingClientRect().width || 1;
            const dyaw = (dx / w) * Math.PI * 2; // ~1 rev per element-width drag.
            state.dragYaw += dyaw;
            state.dragVelocity = (dyaw / dt) * 1000; // rad/s
            state.dragLastX = e.clientX;
            state.dragLastT = now;
        };
        const onUp = (e) => {
            if (!state.dragging)
                return;
            state.dragging = false;
            try {
                e.target?.releasePointerCapture?.(e.pointerId);
            }
            catch { /* noop */ }
            state.dragInertiaUntil = (typeof performance !== 'undefined' ? performance.now() : Date.now()) + 1000;
        };
        el.addEventListener('pointerdown', onDown);
        el.addEventListener('pointermove', onMove);
        el.addEventListener('pointerup', onUp);
        el.addEventListener('pointercancel', onUp);
        const prevCursor = el.style.cursor;
        const prevTouch = el.style.touchAction;
        el.style.cursor = 'grab';
        el.style.touchAction = 'none';
        return () => {
            el.removeEventListener('pointerdown', onDown);
            el.removeEventListener('pointermove', onMove);
            el.removeEventListener('pointerup', onUp);
            el.removeEventListener('pointercancel', onUp);
            el.style.cursor = prevCursor;
            el.style.touchAction = prevTouch;
        };
    }, [rootRef]);
    /* ── Resize ───────────────────────────────────────────────────────── */
    React.useEffect(() => {
        const state = s.current;
        if (!state.ready)
            return;
        const w = Math.max(2, Math.floor(size.width || canvasRef.current?.parentElement?.clientWidth || 1440));
        const h = Math.max(2, Math.floor(size.height || canvasRef.current?.parentElement?.clientHeight || 760));
        state.renderer.setSize(w, h, false);
        state.camera.aspect = w / h;
        state.camera.updateProjectionMatrix();
    }, [size.width, size.height]);
    /* ── Animation loop ─────────────────────────────────────────────── */
    const turntableEff = reducedMotion ? 0 : turntableSpeed;
    useHeroAnimationFrame(rootRef, ({ time, elapsed, delta }) => {
        const state = s.current;
        if (!state.ready || !state.renderer || !state.scene || !state.camera)
            return;
        if (state.bgMat)
            state.bgMat.uniforms.u_time.value = time;
        // Turntable-side preset → coarse X offset; productX is fine offset.
        const sideX = productSide === 'right' ? 1.0 : productSide === 'left' ? -1.0 : 0.0;
        const totalX = sideX + productX;
        // ── Drag inertia integration ──
        const nowMs = (typeof performance !== 'undefined' ? performance.now() : Date.now());
        const inertiaActive = !state.dragging && nowMs < state.dragInertiaUntil;
        if (inertiaActive) {
            state.dragYaw += state.dragVelocity * delta;
            const decayPerSec = 1.0 / Math.max(0.05, dragInertia);
            state.dragVelocity *= Math.exp(-decayPerSec * delta);
            if (Math.abs(state.dragVelocity) < 0.002)
                state.dragVelocity = 0;
        }
        else if (!state.dragging) {
            state.dragVelocity = 0;
        }
        // ── Turntable phase ──
        if (state.turntablePhase === undefined) {
            // Flattering three-quarter starting pose.
            state.turntablePhase = 0.55;
        }
        const spin = state.spinGroup;
        if (state.dragging || inertiaActive) {
            spin.rotation.y = state.turntablePhase + state.dragYaw;
        }
        else {
            if (Math.abs(state.dragYaw) > 1e-6) {
                // Fold drag offset into the phase, then resume auto-spin smoothly.
                state.turntablePhase += state.dragYaw;
                state.dragYaw = 0;
            }
            state.turntablePhase += turntableEff * delta;
            spin.rotation.y = state.turntablePhase;
        }
        // Product position above the disc (small float). Inside spinGroup so it
        // rotates with the platform; gentle bob via elapsed.
        if (state.productRoot) {
            const discTop = (state.discMesh?.userData?.t ?? discThickness) * 0.5;
            const bob = reducedMotion ? 0 : Math.sin(elapsed * 0.6) * 0.01;
            state.productRoot.position.set(0, discTop + modelLift + bob, 0);
            state.productRoot.scale.setScalar(productScale);
        }
        // Stage transform: world translate + stageTilt. (Camera & bg stay level.)
        state.stageGroup.position.set(totalX, productY, 0);
        state.stageGroup.rotation.x = stageTilt;
        // Floor tracks the stage so a downward productY or large stageTilt
        // can never bring the disc/product through the floor surface. We
        // drop the floor by a base buffer + the worst-case tilt depth of the
        // disc edge (radius * |sin(tilt)|). The visible separation reads as
        // a studio cyclorama / set-piece look, not a contact ground — the
        // contact-AO disc inside spinGroup still grounds the product.
        if (state.floorMesh) {
            const baseDrop = 0.6;
            const r = state.discMesh?.userData?.r ?? discRadius;
            const tiltDepth = r * Math.abs(Math.sin(stageTilt));
            state.floorMesh.position.y = productY - baseDrop - tiltDepth;
        }
        // ── Camera orbit (pointer parallax) + hover-zoom ──
        const ix = (input && typeof input.x === 'number') ? input.x : 0.5;
        const iy = (input && typeof input.y === 'number') ? input.y : 0.5;
        const active = !!(input && input.active);
        // Parallax orbit (±~6° azimuth, ±~4° elevation), eased.
        const targetYaw = active ? (ix - 0.5) * (Math.PI / 180 * 12) * parallaxStrength : 0;
        const targetPitch = active ? -(iy - 0.5) * (Math.PI / 180 * 8) * parallaxStrength : 0;
        const ease = Math.min(1, delta * 4);
        state.camYaw += (targetYaw - state.camYaw) * ease;
        state.camPitch += (targetPitch - state.camPitch) * ease;
        // Hover-zoom: dolly in as the pointer nears the product's screen anchor.
        // The product's screen-x is roughly proportional to its world X relative
        // to frame centre. Map productSide to an expected pointer x; proximity
        // there pulls the camera closer. Y proximity (vertical centre) also adds.
        const anchorX = productSide === 'right' ? 0.72 : productSide === 'left' ? 0.28 : 0.5;
        const dxh = (ix - anchorX);
        const dyh = (iy - 0.5);
        const prox = active ? Math.max(0, 1 - Math.sqrt(dxh * dxh * 2.2 + dyh * dyh * 1.4) / 0.55) : 0;
        const targetZoom = prox * zoomAmount; // 0..zoomAmount
        state.camZoom += (targetZoom - state.camZoom) * Math.min(1, delta * 3.5);
        // Aim height: the product's visible vertical centre (in stage-local
        // world Y, plus the productY translate). Keeps the subject vertically
        // centred where the heading copy sits, instead of floating low.
        const discTopY = (state.discMesh?.userData?.t ?? discThickness) * 0.5;
        const subjCenterY = (discTopY + modelLift + state.modelMaxY * 0.5 + productY) || 0.5;
        const aimY = subjCenterY * 0.95;
        // Camera position from yaw/pitch around the WORLD ORIGIN (X). The
        // subject lives at (totalX, productY) so the user can shove it within
        // the frame while the camera stays put. We look slightly UP at the
        // product (heroic low-ish angle). Hover-zoom shrinks the radius.
        const camR = cameraDistance * (1 - 0.32 * state.camZoom);
        const yaw = state.camYaw;
        const pitch = state.camPitch;
        const camX = Math.sin(yaw) * Math.cos(pitch) * camR;
        const camY = Math.sin(pitch) * camR;
        const camZ = Math.cos(yaw) * Math.cos(pitch) * camR;
        state.camera.position.set(camX, aimY + 0.32 + camY, camZ);
        state.camera.lookAt(0, aimY, 0);
        // ── Render gate: defer first paint until env PMREM ready (watchdog 1.5s)
        // so there's no un-prefiltered HDRI flash / matte-grey first frame.
        const now = (typeof performance !== 'undefined' ? performance.now() : Date.now());
        if (!state.envLoaded && (now - (state.startMs || now)) < 1500) {
            state.renderer.setClearColor(state.bgMat.uniforms.u_bot.value, 1.0);
            state.renderer.clear(true, true, true);
            return;
        }
        state.renderer.setClearColor(0x000000, 0);
        state.renderer.render(state.scene, state.camera);
    });
    return (_jsx("canvas", { ref: canvasRef, className: "crazygl-tts-canvas", "aria-hidden": "true" }));
}
/* Push env-map intensity onto disc + product materials. */
function applyEnvIntensity(state, intensity) {
    if (state.discMesh?.material)
        state.discMesh.material.envMapIntensity = intensity;
    if (state.productRoot) {
        state.productRoot.traverse((node) => {
            if (node.isMesh && node.material) {
                const mats = Array.isArray(node.material) ? node.material : [node.material];
                for (const m of mats) {
                    if ('envMapIntensity' in m)
                        m.envMapIntensity = intensity;
                }
            }
        });
    }
}
/* Apply (or restore) product materials. useGlbMaterials=true preserves the
   authored PBR; false swaps in a shared override MeshPhysicalMaterial. The
   authored material is cached on userData so toggling back restores it. */
function applyProductMaterials(state, useGlb, color, metallic, roughness, envIntensity) {
    if (!state.productRoot)
        return;
    if (!state.overrideMat) {
        state.overrideMat = new THREE.MeshPhysicalMaterial({
            color: hex(color),
            metalness: metallic,
            roughness: roughness,
            clearcoat: 0.4,
            clearcoatRoughness: 0.2,
            envMapIntensity: envIntensity,
        });
    }
    const ov = state.overrideMat;
    ov.color.copy(hex(color));
    ov.metalness = metallic;
    ov.roughness = roughness;
    ov.envMapIntensity = envIntensity;
    ov.needsUpdate = true;
    state.productRoot.traverse((node) => {
        if (!node.isMesh)
            return;
        if (node.userData.__authoredMaterial === undefined) {
            node.userData.__authoredMaterial = node.material;
        }
        node.material = useGlb ? node.userData.__authoredMaterial : ov;
        const mats = Array.isArray(node.material) ? node.material : [node.material];
        for (const m of mats) {
            if (m && 'envMapIntensity' in m) {
                m.envMapIntensity = envIntensity;
                m.needsUpdate = true;
            }
        }
    });
}
