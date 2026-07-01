import { jsx as _jsx, Fragment as _Fragment, jsxs as _jsxs } from "react/jsx-runtime";
import * as React from 'react';
import CrazyGLWrapper, { useContent, useHeroReady, } from '@crazygl/core';
import metadata from './metadata.json';
import './style.css';
const TurntableStage = React.lazy(() => import('./TurntableStage'));
function TurntableStudioHero(props) {
    const { size, input, seed, reducedMotion, rootRef, productSide = 'right', productX = -0.15, productY = 0, stageTilt = 0.14, cameraDistance = 3.5, zoomAmount = 0.4, parallaxStrength = 0.55, dragInertia = 0.25, productModel = 'https://crazygl.com/samples/camera.glb', productScale = 1, modelLift = 0.02, turntableSpeed = 0.22, useGlbMaterials = true, productColor = '#c9ccd2', productMetallic = 0.9, productRoughness = 0.25, discColor = '#1b1e28', discRadius = 0.95, discThickness = 0.07, discMetallic = 0.85, discRoughness = 0.18, discRimColor = '#5b8cff', rimGlow = 0.85, floorColor = '#0e1018', environmentImage = '', envIntensity = 1.35, exposure = 1.05, keyColor = '#fff1dc', keyIntensity = 2.5, fillColor = '#9fb8ff', fillIntensity = 0.7, bgTopColor = '#1a1e2b', bgBottomColor = '#05060a', } = props;
    const content = useContent(props);
    useHeroReady(props);
    const [mounted, setMounted] = React.useState(false);
    React.useEffect(() => setMounted(true), []);
    // Content sits OPPOSITE the turntable. Turntable on the right → copy left.
    const contentAlign = productSide === 'right'
        ? { justifyContent: 'flex-start', textAlign: 'left', padding: '0 0 0 7vw' }
        : productSide === 'left'
            ? { justifyContent: 'flex-end', textAlign: 'right', padding: '0 7vw 0 0' }
            : { justifyContent: 'center', textAlign: 'center', padding: '0 8vw' };
    return (_jsxs(_Fragment, { children: [_jsx("crazygl-stage", { style: {
                    position: 'absolute',
                    inset: 0,
                    zIndex: 0,
                    overflow: 'hidden',
                    background: `linear-gradient(180deg, ${bgTopColor} 0%, ${bgBottomColor} 100%)`,
                }, children: mounted ? (_jsx(React.Suspense, { fallback: null, children: _jsx(TurntableStage, { rootRef: rootRef, size: size, input: input, seed: seed, reducedMotion: reducedMotion, productSide: productSide, productX: productX, productY: productY, stageTilt: stageTilt, cameraDistance: cameraDistance, zoomAmount: zoomAmount, parallaxStrength: parallaxStrength, dragInertia: dragInertia, productModel: productModel, productScale: productScale, modelLift: modelLift, turntableSpeed: turntableSpeed, useGlbMaterials: useGlbMaterials, productColor: productColor, productMetallic: productMetallic, productRoughness: productRoughness, discColor: discColor, discRadius: discRadius, discThickness: discThickness, discMetallic: discMetallic, discRoughness: discRoughness, discRimColor: discRimColor, rimGlow: rimGlow, floorColor: floorColor, environmentImage: environmentImage, envIntensity: envIntensity, exposure: exposure, keyColor: keyColor, keyIntensity: keyIntensity, fillColor: fillColor, fillIntensity: fillIntensity, bgTopColor: bgTopColor, bgBottomColor: bgBottomColor }) })) : null }), environmentImage ? (_jsx("img", { src: environmentImage, alt: "", "aria-hidden": "true", decoding: "async", width: 1, height: 1, style: {
                    position: 'absolute',
                    left: 0,
                    top: 0,
                    width: 1,
                    height: 1,
                    opacity: 0,
                    visibility: 'hidden',
                    pointerEvents: 'none',
                } })) : null, _jsx("crazygl-content", { style: {
                    position: 'absolute',
                    inset: 0,
                    display: 'flex',
                    alignItems: 'center',
                    zIndex: 1,
                    pointerEvents: 'none',
                    ...contentAlign,
                }, children: _jsx("div", { className: "crazygl-tts-content", children: content.node }) })] }));
}
export default function ProductTurntableStudio(props) {
    return _jsx(CrazyGLWrapper, { hero: TurntableStudioHero, metadata: metadata, ...props });
}
export { metadata };
