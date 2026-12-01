// Download the current pot as GLB (glTF binary, metres) or STL (millimetres), centred, at real size.
import * as THREE from 'three';
import { exportGeometry } from './clay-mesh.js';
import { CLAYS } from './scene.js';

function save(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export async function exportPot(clay, format, clayKey = 'stoneware') {
  const geometry = exportGeometry(clay);
  const material = new THREE.MeshStandardMaterial({ color: CLAYS[clayKey]?.wet || '#7d7268', roughness: 0.45 });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'Pot';
  if (format === 'stl') {
    const { STLExporter } = await import('three/examples/jsm/exporters/STLExporter.js');
    // STL carries no unit and slicers assume millimetres; glTF is metres by specification.
    mesh.scale.setScalar(1000); mesh.updateMatrixWorld(true);
    const data = new STLExporter().parse(mesh, { binary: true });
    save(new Blob([data], { type: 'model/stl' }), 'clay-wheel-pot.stl');
  } else {
    const { GLTFExporter } = await import('three/examples/jsm/exporters/GLTFExporter.js');
    const data = await new GLTFExporter().parseAsync(mesh, { binary: true });
    save(new Blob([data], { type: 'model/gltf-binary' }), 'clay-wheel-pot.glb');
  }
  geometry.dispose(); material.dispose();
}
