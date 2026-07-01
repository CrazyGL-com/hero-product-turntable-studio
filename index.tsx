import * as React from 'react';
import CrazyGLWrapper, {
	useContent,
	useHeroReady,
	type HeroComponentProps,
} from '@crazygl/core';
import metadata from './metadata.json';
import './style.css';

/* ─────────────────────────────────────────────────────────────────────────
   Product Turntable Studio — a 3D product GLB rotates on a premium polished
   turntable disc beside the hero copy. The CTA area reads like a high-end
   product launch: studio HDRI light and a subtle pointer hover-zoom.

   Physics statement (full implementation in TurntableStage.tsx)
     • Material  — PBR metal/roughness (Cook-Torrance microfacet, F0-tinted
                   IBL reflection). Authored GLB materials are PRESERVED by
                   default (useGlbMaterials=true); colour/metallic/roughness
                   overrides are gated behind that toggle.
                   Ref: Karis 2013 "Real Shading in Unreal Engine 4";
                   three.js MeshPhysicalMaterial.
     • Lighting  — IBL via PMREMGenerator over a TRUE HDR (Float32) equirect
                   environment: vertical sky-to-floor gradient + discrete
                   radial softboxes (NO horizontal continuous structure — it
                   would stretch around the equator on metal). Two
                   RectAreaLights (warm key, cool fill) add the rectangular
                   specular streaks that read as studio softboxes.
                   Ref: three.js webgl_lights_rectarealight.
     • Turntable — Y-rotation: angle += turntableSpeed * delta. This is the
                   documented exception to the no-autonomous-spin rule — the
                   brief explicitly calls for rotation. Paused under
                   reduced-motion; drag to free-spin with inertia.
     • Hover zoom— pointer proximity to the product dollies the camera in
                   (camR scaled by zoomAmount). Pointer also drives a gentle
                   parallax orbit.
     • Tonemap   — ACES filmic. Output is sRGB.
   ───────────────────────────────────────────────────────────────────────── */

type ProductSide = 'left' | 'right' | 'center';

const TurntableStage = React.lazy(() => import('./TurntableStage'));

function TurntableStudioHero(props: HeroComponentProps) {
	const {
		size,
		input,
		seed,
		reducedMotion,
		rootRef,
		productSide = 'right' as ProductSide,
		productX = -0.15,
		productY = 0,
		stageTilt = 0.14,
		cameraDistance = 3.5,
		zoomAmount = 0.4,
		parallaxStrength = 0.55,
		dragInertia = 0.25,
		productModel = 'https://crazygl.com/samples/camera.glb',
		productScale = 1,
		modelLift = 0.02,
		turntableSpeed = 0.22,
		useGlbMaterials = true,
		productColor = '#c9ccd2',
		productMetallic = 0.9,
		productRoughness = 0.25,
		discColor = '#1b1e28',
		discRadius = 0.95,
		discThickness = 0.07,
		discMetallic = 0.85,
		discRoughness = 0.18,
		discRimColor = '#5b8cff',
		rimGlow = 0.85,
		floorColor = '#0e1018',
		environmentImage = '',
		envIntensity = 1.35,
		exposure = 1.05,
		keyColor = '#fff1dc',
		keyIntensity = 2.5,
		fillColor = '#9fb8ff',
		fillIntensity = 0.7,
		bgTopColor = '#1a1e2b',
		bgBottomColor = '#05060a',
	} = props as any;

	const content = useContent(props);
	useHeroReady(props);
	const [mounted, setMounted] = React.useState(false);
	React.useEffect(() => setMounted(true), []);

	// Content sits OPPOSITE the turntable. Turntable on the right → copy left.
	const contentAlign: React.CSSProperties =
		productSide === 'right'
			? { justifyContent: 'flex-start', textAlign: 'left', padding: '0 0 0 7vw' }
			: productSide === 'left'
				? { justifyContent: 'flex-end', textAlign: 'right', padding: '0 7vw 0 0' }
				: { justifyContent: 'center', textAlign: 'center', padding: '0 8vw' };

	return (
		<>
			<crazygl-stage
				style={{
					position: 'absolute',
					inset: 0,
					zIndex: 0,
					overflow: 'hidden',
					background: `linear-gradient(180deg, ${bgTopColor} 0%, ${bgBottomColor} 100%)`,
				} as React.CSSProperties}
			>
				{mounted ? (
					<React.Suspense fallback={null}>
						<TurntableStage
							rootRef={rootRef}
							size={size}
							input={input}
							seed={seed}
							reducedMotion={reducedMotion}
							productSide={productSide}
							productX={productX}
							productY={productY}
							stageTilt={stageTilt}
							cameraDistance={cameraDistance}
							zoomAmount={zoomAmount}
							parallaxStrength={parallaxStrength}
							dragInertia={dragInertia}
							productModel={productModel}
							productScale={productScale}
							modelLift={modelLift}
							turntableSpeed={turntableSpeed}
							useGlbMaterials={useGlbMaterials}
							productColor={productColor}
							productMetallic={productMetallic}
							productRoughness={productRoughness}
							discColor={discColor}
							discRadius={discRadius}
							discThickness={discThickness}
							discMetallic={discMetallic}
							discRoughness={discRoughness}
							discRimColor={discRimColor}
							rimGlow={rimGlow}
							floorColor={floorColor}
							environmentImage={environmentImage}
							envIntensity={envIntensity}
							exposure={exposure}
							keyColor={keyColor}
							keyIntensity={keyIntensity}
							fillColor={fillColor}
							fillIntensity={fillIntensity}
							bgTopColor={bgTopColor}
							bgBottomColor={bgBottomColor}
						/>
					</React.Suspense>
				) : null}
			</crazygl-stage>
			{/* Hidden 1×1 helper img tagged with the HDRI URL so the
			    generate-hero-media script's image-readiness check waits for the
			    fetch via Resource Timing. INLINE style so it can never paint at
			    HDRI native size before CSS arrives (skill: HDRI flash fix).
			    Only present when a user HDRI is supplied — the built-in env is
			    procedural and needs no fetch gate. */}
			{environmentImage ? (
				<img
					src={environmentImage}
					alt=""
					aria-hidden="true"
					decoding="async"
					width={1}
					height={1}
					style={{
						position: 'absolute',
						left: 0,
						top: 0,
						width: 1,
						height: 1,
						opacity: 0,
						visibility: 'hidden',
						pointerEvents: 'none',
					}}
				/>
			) : null}
			<crazygl-content
				style={{
					position: 'absolute',
					inset: 0,
					display: 'flex',
					alignItems: 'center',
					zIndex: 1,
					pointerEvents: 'none',
					...contentAlign,
				} as React.CSSProperties}
			>
				<div className="crazygl-tts-content">{content.node}</div>
			</crazygl-content>
		</>
	);
}

export default function ProductTurntableStudio(props: any) {
	return <CrazyGLWrapper hero={TurntableStudioHero} metadata={metadata as any} {...props} />;
}

export { metadata };
