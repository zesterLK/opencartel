// What glows. A material hands its glow colour to the second render target ("emissive") that the bloom reads.
// Passes that have no such target (the water mirror, for one) must not see it, so it is switched per render.
import { mrt } from 'three/tsl';
export const glowContext = { renderer: null };
export function setGlow(material, colorNode) {
  const node = mrt({ emissive: colorNode });
  Object.defineProperty(material, 'mrtNode', { configurable: true, get: () => (glowContext.renderer && glowContext.renderer.getMRT() ? node : null), set() {} });
  return material;
}
