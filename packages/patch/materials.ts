import {
  CanvasTexture,
  Mesh,
  MeshStandardMaterial,
  SRGBColorSpace,
  type Object3D,
} from "three";

/** Keeps the original Tripo geometry while using the preview's restrained PBR finish. */
export function tunePatchShell(asset: Object3D) {
  const body = asset.getObjectByName("Patch");
  if (!(body instanceof Mesh)) return;

  const originalMaterials = Array.isArray(body.material)
    ? body.material
    : [body.material];
  const old = originalMaterials[0] as MeshStandardMaterial | undefined;
  if (!old) return;

  const material = new MeshStandardMaterial({
    map: old.map,
    normalMap: old.normalMap,
    normalScale: old.normalScale,
    roughnessMap: old.roughnessMap,
    metalnessMap: old.metalnessMap,
    emissiveMap: old.emissiveMap,
    emissive: old.emissive,
    emissiveIntensity: 0.7,
    metalness: 0.75,
    roughness: 1,
  });
  material.name = "PatchCoatedMetal";
  material.normalScale.set(0.26, 0.26);
  material.customProgramCacheKey = () => "patch-companion-shell-v1";
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <roughnessmap_fragment>",
        `#include <roughnessmap_fragment>
         roughnessFactor = clamp(roughnessFactor * .68 + .16, .32, .82);`,
      )
      .replace(
        "#include <metalnessmap_fragment>",
        `#include <metalnessmap_fragment>
         float darkShell = 1. - smoothstep(.08, .22, max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b)));
         metalnessFactor = mix(min(metalnessFactor, .12), .64, darkShell);
         diffuseColor.rgb *= mix(1., .68, darkShell);`,
      );
  };
  body.material = material;
  // Texture maps remain referenced by `material`; only the replaced shader
  // material is released here.
  for (const original of originalMaterials) original.dispose();
}

/** A static texture avoids paying for a shadow-map pass on the compact companion. */
export function createContactShadowTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 64;
  const context = canvas.getContext("2d");
  if (!context) return null;
  const gradient = context.createRadialGradient(32, 32, 3, 32, 32, 31);
  gradient.addColorStop(0, "rgba(0,0,0,.30)");
  gradient.addColorStop(0.55, "rgba(0,0,0,.15)");
  gradient.addColorStop(1, "rgba(0,0,0,0)");
  context.fillStyle = gradient;
  context.fillRect(0, 0, 64, 64);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}
