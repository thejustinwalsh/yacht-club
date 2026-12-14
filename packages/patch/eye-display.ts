import {
  LinearFilter,
  Mesh,
  SRGBColorSpace,
  TextureLoader,
  type Object3D,
  type Texture,
} from "three";

import lidsSvg from "./oled-emotes.svg?raw";

type Expression = "calm" | "happy" | "focused";

/** The preview's OLED replacement is retained without modifying the source mesh. */
export class EyeDisplay {
  static async create(asset: Object3D) {
    const texture = await new TextureLoader().loadAsync(
      `data:image/svg+xml;charset=utf-8,${encodeURIComponent(lidsSvg)}`,
    );
    texture.colorSpace = SRGBColorSpace;
    texture.generateMipmaps = false;
    texture.minFilter = texture.magFilter = LinearFilter;
    return new EyeDisplay(asset, texture);
  }

  private readonly texture: Texture;
  private readonly uniforms: { lidAtlas: { value: Texture }; lidFrame: { value: number } };
  private expression: Expression = "calm";
  private blinkElapsed: number | null = null;

  private constructor(asset: Object3D, texture: Texture) {
    const body = asset.getObjectByName("Patch");
    if (!(body instanceof Mesh) || Array.isArray(body.material)) {
      throw new Error("Patch OLED display needs the named Patch mesh.");
    }
    this.texture = texture;
    this.uniforms = { lidAtlas: { value: texture }, lidFrame: { value: 0 } };
    const material = body.material;
    const previousCompile = material.onBeforeCompile;
    material.customProgramCacheKey = () => "patch-companion-oled-v1";
    material.onBeforeCompile = (shader: unknown) => {
      const compiled = shader as {
        uniforms: Record<string, unknown>;
        vertexShader: string;
        fragmentShader: string;
      };
      previousCompile(shader);
      Object.assign(compiled.uniforms, this.uniforms);
      compiled.vertexShader = `varying vec3 eyeSurfacePosition;\n${compiled.vertexShader}`;
      compiled.vertexShader = compiled.vertexShader.replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\neyeSurfacePosition = position;",
      );
      compiled.fragmentShader = `varying vec3 eyeSurfacePosition;
        uniform sampler2D lidAtlas;
        uniform float lidFrame;
        vec4 eyeLid(vec2 center) {
          vec2 uv = (eyeSurfacePosition.zy - center) / vec2(.142, .188) + .5;
          if (eyeSurfacePosition.x < .40 || any(lessThan(uv, vec2(0.))) || any(greaterThan(uv, vec2(1.)))) return vec4(0.);
          return texture2D(lidAtlas, vec2((lidFrame + uv.x) / 10., uv.y));
        }
      ${compiled.fragmentShader}`
        .replace(
          "#include <map_fragment>",
          `#include <map_fragment>
           vec4 eyeTexel = eyeLid(vec2(-.155, .650)) + eyeLid(vec2(.128, .639));
           float lidCoverage = eyeTexel.a;
           diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.009, .012, .018), lidCoverage);`,
        )
        .replace(
          "#include <emissivemap_fragment>",
          `#include <emissivemap_fragment>
           totalEmissiveRadiance = totalEmissiveRadiance * (1. - lidCoverage) + eyeTexel.rgb * .95;`,
        )
        .replace(
          "#include <opaque_fragment>",
          `outgoingLight = mix(outgoingLight, vec3(.003, .004, .006) + eyeTexel.rgb * .95, lidCoverage);
           #include <opaque_fragment>`,
        );
    };
    material.needsUpdate = true;
  }

  setExpression(expression: Expression) {
    this.expression = expression;
  }

  blink() {
    this.blinkElapsed = 0;
  }

  open() {
    this.blinkElapsed = null;
    this.uniforms.lidFrame.value = { calm: 0, happy: 4, focused: 5 }[this.expression];
  }

  update(delta: number, reducedMotion: boolean) {
    let frame = { calm: 0, happy: 4, focused: 5 }[this.expression];
    if (this.blinkElapsed !== null) {
      this.blinkElapsed += delta;
      const blinkFrames = [0, 1, 2, 3, 3, 2, 1, 0];
      if (reducedMotion || this.blinkElapsed >= 0.32) this.blinkElapsed = null;
      else frame = blinkFrames[Math.min(7, Math.floor(this.blinkElapsed / 0.04))]!;
    }
    this.uniforms.lidFrame.value = frame;
    return this.blinkElapsed !== null;
  }

  dispose() {
    this.texture.dispose();
  }
}
