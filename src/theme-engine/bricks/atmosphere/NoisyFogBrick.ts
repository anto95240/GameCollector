/**
 * src/theme-engine/bricks/atmosphere/NoisyFogBrick.ts
 *
 * Brique d'ambiance Atmosphérique (Couche 4 : Atmosphere).
 * Brume bruitée volumétrique multi-couches en parallaxe, avec bancs plus denses au sol,
 * volutes tourbillonnaires de type curl noise 2D à deux échelles, compositing en profondeur,
 * diffusion lumineuse Mie autour des sources, déplacement lent non-linéaire et sillage souris optionnel.
 */

import * as THREE from 'three'

import { GLSL_HASH, GLSL_NOISE_2D } from '../../shaders/noise.glsl'
import type { BrickContext, IBrickDefinition, IBrickInstance, QualityTier } from '../../types'
import { BrickRegistry } from '../registry'

/**
 * Paramètres typés et documentés pour la brique Brume Bruitée.
 */
export interface NoisyFogProps {
  /** Teinte dominante de la brume vaporeuse. Si absent, utilise uPaletteSecondary. */
  fogColor?: string
  /** Densité et opacité des bancs de brume (0.2 à 2.5, défaut 1.0). */
  density?: number
  /** Vitesse de dérive du vent et turbulence atmosphérique (0.0 à 1.0, défaut 0.2). */
  speed?: number
  /** Profondeur d'étagement et réactivité à la parallaxe souris (0.0 à 1.0, défaut 0.3). */
  depth?: number
  /** Radiance et diffusion lumineuse dans la brume (0.2 à 2.0, défaut 1.0). */
  intensity?: number
  /** Facteur d'asymétrie et de turbulence chaotique (0.0 à 1.0, défaut 0.35). */
  randomness?: number
  /** Gradient d'atténuation vertical : brume rampante au sol vs diffuse (0.3 à 3.0, défaut 1.5). */
  heightFalloff?: number
  /** Angle de direction du vent en radians (-3.14 à 3.14, défaut 0.15). */
  windAngle?: number
  /** Teinte de la source lumineuse éclairant la brume (si absent, dérivé de uPaletteAccent). */
  lightColor?: string
  /** Position horizontale X normalisée de la source lumineuse (-1.0 à 1.0, défaut 0.35). */
  lightSourceX?: number
  /** Position verticale Y normalisée de la source lumineuse (0.0 à 1.5, défaut 0.85). */
  lightSourceY?: number
  /** Amplitude des volutes tourbillonnaires de type curl noise (0.0 à 1.5, défaut 0.65). */
  curlStrength?: number
  /** Densité additionnelle des bancs de brume épais au niveau du sol (0.2 à 2.0, défaut 1.0). */
  groundDensity?: number
  /** Intensité du halo de diffusion lumineuse Mie autour des sources (0.0 à 2.0, défaut 0.85). */
  lightScatter?: number
}

export class NoisyFogInstance implements IBrickInstance {
  readonly id: string
  readonly type = 'noisy_fog'

  private mesh: THREE.Mesh | null = null
  private material: THREE.ShaderMaterial | null = null
  private scene: THREE.Scene
  private props: NoisyFogProps
  private fogColorVec: THREE.Color
  private lightColorVec: THREE.Color

  constructor(id: string, props: NoisyFogProps = {}, context: BrickContext) {
    this.id = id
    this.props = { ...props }
    this.scene = context.scene

    this.fogColorVec = new THREE.Color(props.fogColor ?? '#94a3b8')
    this.lightColorVec = new THREE.Color(props.lightColor ?? '#fef08a')

    const density = props.density ?? 1.0
    const speed = props.speed ?? 0.2
    const depth = props.depth ?? 0.3
    const intensity = props.intensity ?? 1.0
    const randomness = props.randomness ?? 0.35
    const heightFalloff = props.heightFalloff ?? 1.5
    const windAngle = props.windAngle ?? 0.15
    const lightSourceX = props.lightSourceX ?? 0.35
    const lightSourceY = props.lightSourceY ?? 0.85
    const curlStrength = props.curlStrength ?? 0.65
    const groundDensity = props.groundDensity ?? 1.0
    const lightScatter = props.lightScatter ?? 0.85

    const geometry = new THREE.PlaneGeometry(2, 2)

    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uTime: context.sharedUniforms.uTime,
        uResolution: context.sharedUniforms.uResolution,
        uMouse: context.sharedUniforms.uMouse,
        uScroll: context.sharedUniforms.uScroll,
        uPalettePrimary: context.sharedUniforms.uPalettePrimary,
        uPaletteSecondary: context.sharedUniforms.uPaletteSecondary,
        uPaletteAccent: context.sharedUniforms.uPaletteAccent,
        uFogColor: { value: this.fogColorVec },
        uUseCustomColor: { value: Boolean(props.fogColor) },
        uLightColor: { value: this.lightColorVec },
        uUseCustomLightColor: { value: Boolean(props.lightColor) },
        uDensity: { value: density },
        uSpeed: { value: speed },
        uDepth: { value: depth },
        uIntensity: { value: intensity },
        uRandomness: { value: randomness },
        uHeightFalloff: { value: heightFalloff },
        uWindAngle: { value: windAngle },
        uLightSourceX: { value: lightSourceX },
        uLightSourceY: { value: lightSourceY },
        uCurlStrength: { value: curlStrength },
        uGroundDensity: { value: groundDensity },
        uLightScatter: { value: lightScatter },
        uQualityLevel: {
          value: context.quality === 'HIGH' ? 2 : context.quality === 'MEDIUM' ? 1 : 0,
        },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position.xy, 0.985, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform vec2 uResolution;
        uniform vec2 uMouse;
        uniform float uScroll;
        uniform vec3 uPalettePrimary;
        uniform vec3 uPaletteSecondary;
        uniform vec3 uPaletteAccent;
        uniform vec3 uFogColor;
        uniform bool uUseCustomColor;
        uniform vec3 uLightColor;
        uniform bool uUseCustomLightColor;
        uniform float uDensity;
        uniform float uSpeed;
        uniform float uDepth;
        uniform float uIntensity;
        uniform float uRandomness;
        uniform float uHeightFalloff;
        uniform float uWindAngle;
        uniform float uLightSourceX;
        uniform float uLightSourceY;
        uniform float uCurlStrength;
        uniform float uGroundDensity;
        uniform float uLightScatter;
        uniform int uQualityLevel;
        varying vec2 vUv;

        ${GLSL_NOISE_2D}
        ${GLSL_HASH}

        // FBM atmosphérique avec rotation anti-coutures
        float fogFbm(vec2 coord, int octaves) {
          float v = 0.0;
          float a = 0.52;
          float total = 0.0;
          mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
          for (int i = 0; i < 3; i++) {
            if (i >= octaves) break;
            v += a * snoise(coord);
            total += a;
            coord = rot * coord * 2.07 + vec2(17.2, 43.7);
            a *= 0.48;
          }
          return v / max(total, 0.001);
        }

        // Champ rotationnel symétrique (curl noise 2D) sans divergence pour des volutes réalistes
        vec2 fogCurl(vec2 p) {
          float eps = 0.07;
          float n1 = snoise(p + vec2(0.0, eps));
          float n2 = snoise(p - vec2(0.0, eps));
          float n3 = snoise(p + vec2(eps, 0.0));
          float n4 = snoise(p - vec2(eps, 0.0));
          return vec2((n1 - n2) / (2.0 * eps), -(n3 - n4) / (2.0 * eps));
        }

        // Curl rapide 3 échantillons pour palier MEDIUM
        vec2 fogCurlFast(vec2 p) {
          float eps = 0.08;
          float n0 = snoise(p);
          float nx = snoise(p + vec2(eps, 0.0));
          float ny = snoise(p + vec2(0.0, eps));
          return vec2((ny - n0) / eps, -(nx - n0) / eps);
        }

        // Convertit un point monde en coordonnées étirées le long de la direction du vent
        vec2 windStretch(vec2 p, vec2 windVec, vec2 windPerp, float alongScale, float acrossScale) {
          return vec2(dot(p, windVec) * alongScale, dot(p, windPerp) * acrossScale);
        }

        void main() {
          vec2 uv = vUv;
          float aspect = uResolution.x / max(1.0, uResolution.y);
          vec2 screenP = (uv - 0.5) * vec2(aspect, 1.0);

          vec2 windVec = vec2(cos(uWindAngle), sin(uWindAngle));
          vec2 windPerp = vec2(-windVec.y, windVec.x);

          // Cisaillement vertical du vent : l'air se déplace un peu plus vite au-dessus du sol
          float windShear = 0.72 + 0.56 * smoothstep(0.0, 0.65, uv.y);
          // Déplacement lent et non-linéaire (souffle irrégulier)
          float slowBase = uTime * (uSpeed * 0.13);
          float gustBreath = sin(uTime * uSpeed * 0.23) * 0.12 + sin(uTime * uSpeed * 0.11 + 1.4) * 0.08;
          float t = slowBase + gustBreath * 0.15;
          float scrollDrift = uScroll * 0.14 * uDepth;

          // Sillage de souris actif uniquement si uMouse est non nul (fond fixe par défaut)
          float mouseActive = smoothstep(0.001, 0.02, length(uMouse));
          vec2 mouseScreen = uMouse * 0.5 * vec2(aspect, 1.0);
          vec2 toPixel = screenP - mouseScreen;
          float mouseDist = length(toPixel);
          float mouseWake = smoothstep(0.36, 0.04, mouseDist) * (0.22 + uDepth * 0.34) * mouseActive;
          vec2 wakePush = (mouseDist > 0.001 ? toPixel / mouseDist : vec2(0.0)) * (mouseWake * 0.09);

          // Position de la source lumineuse de scène et direction locale
          vec2 lightCenter = vec2(uLightSourceX * aspect * 0.5, uLightSourceY - 0.5) + uMouse * (uDepth * 0.08);
          vec2 toLight = lightCenter - screenP;
          float lightDist = length(toLight);
          vec2 lightDir = lightDist > 0.001 ? toLight / lightDist : vec2(0.0, 1.0);

          // Profil d'ancrage au sol : bancs denses près du sol et dissipation douce en altitude
          float groundPool = exp(-max(0.0, uv.y) * (1.55 + uHeightFalloff * 1.75)) * uGroundDensity;
          float midAirVeil = exp(-max(0.0, uv.y - 0.04) * (0.62 + uHeightFalloff * 0.72));

          float combinedAlpha = 0.0;
          float combinedLight = 0.0;
          float combinedShadow = 0.0;
          float depthTintMix = 0.5;

          if (uQualityLevel >= 2) {
            // === PALIER HIGH : 3 couches en parallaxe + compositing profondeur + curl 2 échelles ===
            float curlAmp = (0.16 + uRandomness * 0.25) * uCurlStrength;

            // 1. Couche lointaine (lente, peu contrastée, voile de vallée doux)
            vec2 pFar = screenP * 0.58 + uMouse * (uDepth * 0.04) + vec2(0.0, scrollDrift * 0.30);
            vec2 wFar = windStretch(pFar, windVec, windPerp, 0.55, 1.45) - vec2(t * 0.32 * windShear, t * 0.04);
            float nFar = fogFbm(wFar + vec2(3.1, 7.4), 2);
            float dFar = smoothstep(-0.34, 0.48, nFar) * midAirVeil * 0.44;

            // 2. Couche médiane (bancs horizontaux dérivants avec curl doux)
            vec2 pMid = screenP * 0.95 + uMouse * (uDepth * 0.10) + wakePush * 0.45 + vec2(0.0, scrollDrift * 0.65);
            vec2 wMid = windStretch(pMid, windVec, windPerp, 0.52, 1.75) - vec2(t * 0.62 * windShear, t * 0.07);
            vec2 curlMid = fogCurlFast(wMid * 0.75 + vec2(t * 0.09, -t * 0.06)) * (curlAmp * 0.58);
            float nMid = fogFbm(wMid + curlMid + vec2(11.3, 2.7), 2);
            float hMid = clamp(groundPool * 0.85 + midAirVeil * 0.28 + nMid * 0.14 * (1.0 - uv.y), 0.0, 1.0);
            float dMid = smoothstep(-0.26, 0.46, nMid) * hMid * 0.64;

            // 3. Couche proche du sol (bancs denses + volutes curl symétriques à 2 échelles)
            vec2 pNear = screenP * 1.42 + uMouse * (uDepth * 0.18) + wakePush + vec2(0.0, scrollDrift);
            vec2 wNear = windStretch(pNear, windVec, windPerp, 0.48, 1.95) - vec2(t * 1.02 * windShear, t * 0.11);
            vec2 curlLarge = fogCurl(wNear * 0.55 + vec2(t * 0.10, -t * 0.07)) * (curlAmp * 0.75);
            vec2 curlFine = fogCurlFast(wNear * 1.35 + curlLarge * 0.5 + vec2(-t * 0.12, t * 0.08)) * (curlAmp * 0.35);
            vec2 nearCoord = wNear + curlLarge + curlFine;
            float nNear = fogFbm(nearCoord, 3);

            // Échantillon décalé vers la source lumineuse pour liseré brillant / auto-ombrage des volutes
            vec2 lightStep = windStretch(lightDir * 0.15, windVec, windPerp, 0.48, 1.95);
            float nLit = snoise(nearCoord + lightStep);

            float groundNear = exp(-max(0.0, uv.y) * (1.95 + uHeightFalloff * 2.05)) * uGroundDensity;
            float wispCrest = smoothstep(0.50, 0.0, uv.y) * max(0.0, nNear * 0.24);
            float hNear = clamp(groundNear + wispCrest, 0.0, 1.0);
            float dNear = smoothstep(-0.24, 0.48, nNear) * hNear * (1.0 - mouseWake * 0.72) * 0.84;

            // Compositing back-to-front avec occultation partielle des couches lointaines
            float aFar = clamp(dFar * 0.48, 0.0, 0.55);
            float aMid = clamp(dMid * 0.68, 0.0, 0.68);
            float aNear = clamp(dNear * 0.88, 0.0, 0.78);
            float comp = aFar;
            comp = aMid + comp * (1.0 - aMid * 0.78);
            comp = aNear + comp * (1.0 - aNear * 0.82);
            combinedAlpha = comp;

            // Plus le premier plan domine, plus le contraste et les liserés lumineux sont marqués
            depthTintMix = clamp(aNear / max(comp, 0.001), 0.0, 1.0);
            float rimLight = clamp((nNear - nLit) * 2.4, 0.0, 1.0);
            combinedLight = rimLight * 0.72 + (1.0 - smoothstep(0.18, 0.88, dNear)) * 0.28;
            combinedShadow = clamp(dNear * 0.70 + dMid * 0.30, 0.0, 1.0);

          } else if (uQualityLevel >= 1) {
            // === PALIER MEDIUM : 2 couches parallaxe + curl rapide + compositing ===
            float curlAmp = (0.12 + uRandomness * 0.21) * uCurlStrength;

            vec2 pFar = screenP * 0.68 + uMouse * (uDepth * 0.06) + vec2(0.0, scrollDrift * 0.45);
            vec2 wFar = windStretch(pFar, windVec, windPerp, 0.54, 1.55) - vec2(t * 0.42 * windShear, 0.0);
            float nFar = snoise(wFar + vec2(4.2, 1.9));
            float dFar = smoothstep(-0.32, 0.52, nFar) * midAirVeil * 0.48;

            vec2 pNear = screenP * 1.28 + uMouse * (uDepth * 0.16) + wakePush + vec2(0.0, scrollDrift);
            vec2 wNear = windStretch(pNear, windVec, windPerp, 0.50, 1.85) - vec2(t * 0.90 * windShear, t * 0.09);
            vec2 curlNear = fogCurlFast(wNear * 0.70 + vec2(t * 0.10, -t * 0.07)) * curlAmp;
            float nNear = fogFbm(wNear + curlNear, 2);

            float hNear = clamp(groundPool * 0.92 + max(0.0, nNear * 0.18 * (1.0 - uv.y)), 0.0, 1.0);
            float dNear = smoothstep(-0.26, 0.50, nNear) * hNear * (1.0 - mouseWake * 0.65) * 0.82;

            float aFar = clamp(dFar * 0.52, 0.0, 0.55);
            float aNear = clamp(dNear * 0.86, 0.0, 0.76);
            combinedAlpha = aNear + aFar * (1.0 - aNear * 0.80);
            depthTintMix = clamp(aNear / max(combinedAlpha, 0.001), 0.0, 1.0);
            combinedLight = smoothstep(-0.1, 0.55, nNear) * 0.50;
            combinedShadow = clamp(dNear * 0.55, 0.0, 1.0);

          } else {
            // === PALIER LOW : 1 couche étirée au sol + diffusion lumineuse légère ===
            vec2 pLow = screenP * 0.96 + uMouse * (uDepth * 0.12) + vec2(0.0, scrollDrift * 0.7);
            vec2 wLow = windStretch(pLow, windVec, windPerp, 0.52, 1.65) - vec2(t * 0.75, 0.0);
            float nLow = snoise(wLow);
            float lowHeight = clamp(groundPool * 0.75 + midAirVeil * 0.35, 0.0, 1.0);
            float dLow = smoothstep(-0.30, 0.54, nLow) * lowHeight * (1.0 - mouseWake * 0.45);
            combinedAlpha = dLow * 0.90;
            combinedLight = smoothstep(-0.15, 0.60, nLow) * 0.40;
            combinedShadow = dLow * 0.32;
          }

          // Halo subtil de diffusion Mie autour de la source même dans l'air fin supérieur
          float sourceHalo = (exp(-lightDist * 1.55) * 0.55 + exp(-lightDist * 3.8) * 0.45) * uLightScatter;
          float airScatterAlpha = sourceHalo * 0.16 * (0.55 + 0.45 * midAirVeil);

          float alpha = clamp((combinedAlpha * uDensity * 0.52 + airScatterAlpha) * uIntensity, 0.0, 0.64);
          if (alpha <= 0.003) {
            discard;
          }

          // Palette et diffusion lumineuse de la scène dans les bancs de brume
          vec3 baseFog = uUseCustomColor ? uFogColor : mix(uPaletteSecondary, vec3(0.45, 0.54, 0.68), 0.32);
          vec3 sceneLight = uUseCustomLightColor
            ? uLightColor
            : mix(uPaletteAccent, vec3(1.0, 0.96, 0.88), 0.40);

          // Diffusion vers l'avant (Mie) autour de la source, renforcée sur les volutes et en altitude
          float forwardScatter = clamp(sourceHalo * (0.50 + 0.50 * smoothstep(0.0, 0.72, uv.y + 0.12)), 0.0, 1.35);
          // Bancs épais au sol légèrement plus denses et sombres à la base, plus clairs sur les crêtes
          vec3 shadowFog = baseFog * mix(0.62, 0.86, uv.y);
          vec3 farMist = mix(baseFog, vec3(0.65, 0.74, 0.86), 0.22);
          vec3 nearLit = mix(shadowFog, baseFog * 1.18, clamp(combinedLight + 0.24, 0.0, 1.0));
          vec3 litFog = mix(farMist, nearLit, depthTintMix);

          float lightMix = clamp(forwardScatter * 0.68 + combinedLight * forwardScatter * 0.45, 0.0, 0.84);
          vec3 finalColor = mix(litFog, mix(baseFog, sceneLight, 0.78), lightMix);
          finalColor = mix(finalColor, shadowFog, combinedShadow * 0.24 * (1.0 - clamp(forwardScatter, 0.0, 1.0)));

          gl_FragColor = vec4(finalColor, alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      depthTest: false,
    })

    this.mesh = new THREE.Mesh(geometry, this.material)
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = -15 // Au-dessus des silhouettes (-20), sous les rayons (-12)
    this.scene.add(this.mesh)
  }

  public init(): void {}
  public update(): void {}

  public updateProps(newProps: Partial<NoisyFogProps>): void {
    if (!this.material) return
    this.props = { ...this.props, ...newProps }

    if (newProps.fogColor !== undefined) {
      this.fogColorVec.set(newProps.fogColor)
      this.material.uniforms.uFogColor.value = this.fogColorVec
      this.material.uniforms.uUseCustomColor.value = true
    }
    if (newProps.lightColor !== undefined) {
      this.lightColorVec.set(newProps.lightColor)
      this.material.uniforms.uLightColor.value = this.lightColorVec
      this.material.uniforms.uUseCustomLightColor.value = true
    }
    if (newProps.density !== undefined) this.material.uniforms.uDensity.value = newProps.density
    if (newProps.speed !== undefined) this.material.uniforms.uSpeed.value = newProps.speed
    if (newProps.depth !== undefined) this.material.uniforms.uDepth.value = newProps.depth
    if (newProps.intensity !== undefined)
      this.material.uniforms.uIntensity.value = newProps.intensity
    if (newProps.randomness !== undefined)
      this.material.uniforms.uRandomness.value = newProps.randomness
    if (newProps.heightFalloff !== undefined)
      this.material.uniforms.uHeightFalloff.value = newProps.heightFalloff
    if (newProps.windAngle !== undefined)
      this.material.uniforms.uWindAngle.value = newProps.windAngle
    if (newProps.lightSourceX !== undefined)
      this.material.uniforms.uLightSourceX.value = newProps.lightSourceX
    if (newProps.lightSourceY !== undefined)
      this.material.uniforms.uLightSourceY.value = newProps.lightSourceY
    if (newProps.curlStrength !== undefined)
      this.material.uniforms.uCurlStrength.value = newProps.curlStrength
    if (newProps.groundDensity !== undefined)
      this.material.uniforms.uGroundDensity.value = newProps.groundDensity
    if (newProps.lightScatter !== undefined)
      this.material.uniforms.uLightScatter.value = newProps.lightScatter
  }

  public onQualityChange(quality: QualityTier): void {
    if (!this.material) return
    const tierVal = quality === 'HIGH' ? 2 : quality === 'MEDIUM' ? 1 : 0
    this.material.uniforms.uQualityLevel.value = tierVal
  }

  public dispose(): void {
    if (this.mesh) {
      this.scene.remove(this.mesh)
      if (this.mesh.geometry) this.mesh.geometry.dispose()
      if (this.material) this.material.dispose()
      this.mesh = null
      this.material = null
    }
  }
}

export const NoisyFogDefinition: IBrickDefinition<NoisyFogProps> = {
  type: 'noisy_fog',
  category: 'atmosphere',
  create: (id, props, context) => new NoisyFogInstance(id, props, context),
}

BrickRegistry.register(NoisyFogDefinition)
