/**
 * src/theme-engine/bricks/overlay/HalftoneBrick.ts
 *
 * Brique de style et d'overlay : Trame Comics & Demi-teintes Pop Art (Couche 5 : Overlay).
 * Rendu d'imprimerie offset quadrichromique (CMJN) et bande dessinée réaliste :
 * - Quatre trames CMJN aux angles classiques d'imprimerie (Cyan 15°, Magenta 75°, Jaune 0°, Noir 45°)
 * - Séparation RGB -> CMJN avec retrait sous-couche (GCR) et impression soustractive sur papier
 * - Taille de point liée à la luminance/densité de plaque par aire (sqrt) avec gain de point (Murray-Davies)
 * - Léger décalage de registre entre plaques d'impression (colorOffset)
 * - Texture fibreuse anisotrope de papier presse et micro-capillarité des bords (HIGH)
 * - Aucun mouvement parasite ni réaction à la souris par défaut (fond fixe)
 * - Adaptation stricte aux 3 paliers de qualité (HIGH, MEDIUM, LOW).
 */

import * as THREE from 'three'

import { GLSL_NOISE_2D } from '../../shaders/noise.glsl'
import type { BrickContext, IBrickDefinition, IBrickInstance, QualityTier } from '../../types'
import { BrickRegistry } from '../registry'

/**
 * Paramètres typés et documentés pour la brique Trame Comics (Halftone).
 */
export interface HalftoneProps {
  /** Teinte de l'encre noire (K) d'impression (défaut noir d'imprimerie '#0f0f13'). */
  dotColor?: string
  /** Densité et compacité de la grille de points (0.4 à 3.0, défaut 1.2). */
  density?: number
  /** Vitesse d'animation subtile de la presse / micro-dérive (0.0 à 1.5, défaut 0.2). */
  speed?: number
  /** Profondeur et sensibilité de la trame à la parallaxe souris (0.0 à 1.0, défaut 0.3). */
  depth?: number
  /** Intensité et présence de l'impression tramée (0.1 à 1.0, défaut 0.5). */
  intensity?: number
  /** Facteur de bavure capillaire d'encre et irrégularité organique (0.0 à 1.0, défaut 0.3). */
  randomness?: number
  /** Angle d'inclinaison de la trame noire K en radians (défaut 0.785398 = 45° ; C/M/Y suivent à 15°/75°/0°). */
  patternAngle?: number
  /** Rayon nominal de référence des points de trame (0.1 à 0.85, défaut 0.45). */
  dotRadius?: number
  /** Léger décalage de registre des plaques CMJN type imprimerie (0.0 à 1.0, défaut 0.45). */
  colorOffset?: number
  /** Grain fibreux du papier et capillarité des bords imprimés (0.0 à 1.0, défaut 0.35). */
  paperTexture?: number
  /** Engraissement du point dans les tons moyens (dot gain sur papier non couché, 0.0 à 0.45, défaut 0.18). */
  dotGain?: number
}

export class HalftoneInstance implements IBrickInstance {
  readonly id: string
  readonly type = 'halftone'

  private mesh: THREE.Mesh | null = null
  private material: THREE.ShaderMaterial | null = null
  private frameTex: THREE.FramebufferTexture | null = null
  private dbSize = new THREE.Vector2()
  private scene: THREE.Scene
  private props: HalftoneProps
  private dotColorVec: THREE.Color
  private currentQuality: QualityTier

  constructor(id: string, props: HalftoneProps = {}, context: BrickContext) {
    this.id = id
    this.props = { ...props }
    this.scene = context.scene
    this.currentQuality = context.quality

    this.dotColorVec = new THREE.Color(props.dotColor ?? '#0f0f13')

    const density = props.density ?? 1.2
    const speed = props.speed ?? 0.2
    const depth = props.depth ?? 0.3
    const intensity = props.intensity ?? 0.5
    const randomness = props.randomness ?? 0.3
    const patternAngle = props.patternAngle ?? 0.785398
    const dotRadius = props.dotRadius ?? 0.45
    const colorOffset = props.colorOffset ?? 0.45
    const paperTexture = props.paperTexture ?? 0.35
    const dotGain = props.dotGain ?? 0.18

    const geometry = new THREE.PlaneGeometry(2, 2)

    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uTime: context.sharedUniforms.uTime,
        uResolution: context.sharedUniforms.uResolution,
        uMouse: context.sharedUniforms.uMouse,
        uScroll: context.sharedUniforms.uScroll,
        uDotColor: { value: this.dotColorVec },
        uUseCustomColor: { value: Boolean(props.dotColor) },
        uDensity: { value: density },
        uSpeed: { value: speed },
        uDepth: { value: depth },
        uIntensity: { value: intensity },
        uRandomness: { value: randomness },
        uPatternAngle: { value: patternAngle },
        uDotRadius: { value: dotRadius },
        uColorOffset: { value: colorOffset },
        uPaperTexture: { value: paperTexture },
        uDotGain: { value: dotGain },
        uScreenTex: { value: null },
        uHasScreenTex: { value: false },
        uQualityLevel: {
          value: context.quality === 'HIGH' ? 2 : context.quality === 'MEDIUM' ? 1 : 0,
        },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position.xy, -0.999, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform vec2 uResolution;
        uniform vec2 uMouse;
        uniform float uScroll;
        uniform vec3 uDotColor;
        uniform bool uUseCustomColor;
        uniform float uDensity;
        uniform float uSpeed;
        uniform float uDepth;
        uniform float uIntensity;
        uniform float uRandomness;
        uniform float uPatternAngle;
        uniform float uDotRadius;
        uniform float uColorOffset;
        uniform float uPaperTexture;
        uniform float uDotGain;
        uniform sampler2D uScreenTex;
        uniform bool uHasScreenTex;
        uniform int uQualityLevel;
        varying vec2 vUv;

        ${GLSL_NOISE_2D}

        vec3 unpremultiply(vec4 s) {
          return s.a > 0.002 ? s.rgb / s.a : vec3(0.0);
        }

        // Séparation RGB -> CMJN avec retrait sous-couche (GCR) réaliste
        vec4 rgbToCmyk(vec3 col) {
          vec3 cmy = clamp(1.0 - col, 0.0, 1.0);
          float kMin = min(cmy.x, min(cmy.y, cmy.z));
          float k = smoothstep(0.06, 0.96, kMin) * kMin;
          float invK = 1.0 / max(0.08, 1.0 - k * 0.80);
          vec3 cmyOut = clamp((cmy - k * 0.80) * invK, 0.0, 1.0);
          return vec4(cmyOut, k);
        }

        // Gain de point de Murray-Davies : étalement de l'encre maximal dans les tons moyens
        float applyDotGain(float tone, float gain) {
          float t = clamp(tone, 0.0, 1.0);
          return clamp(t + gain * 4.0 * t * (1.0 - t), 0.0, 1.0);
        }

        // Rayon de disque proportionnel à la racine carrée de l'aire couverte,
        // avec raccord continu jusqu'à 0.82 pour fermer totalement les coins (0.7071 + aa) dans les noirs
        float coverageToRadius(float coverage, float radiusScale, float bulge) {
          float cov = clamp(coverage, 0.0, 1.0);
          float areaR = sqrt(cov / 3.14159265);
          // Au-delà de 75 % d'aire (r ~ 0.49), les points fusionnent jusqu'à couvrir 100 % de la cellule
          float mergeT = smoothstep(0.74, 0.94, cov);
          float baseR = mix(areaR, 0.82, mergeT);
          return clamp(baseR * (radiusScale / 0.45) + bulge, 0.0, 0.84);
        }

        // Échantillonne une plaque CMJN : grille tournée à angle donné + léger décalage de registre
        vec4 sampleHalftoneCell(vec2 px, float angle, float cellSize, vec2 shiftPx, vec2 mouseOff, vec2 res) {
          float s = sin(angle);
          float c = cos(angle);
          mat2 rot = mat2(c, -s, s, c);
          mat2 invRot = mat2(c, s, -s, c);

          vec2 rotatedPos = rot * (px + shiftPx);
          vec2 cellId = floor(rotatedPos / cellSize);
          vec2 cellUv = fract(rotatedPos / cellSize) - 0.5;
          float dist = length(cellUv);

          // Position du centre de cellule dans l'espace écran + léger décalage de séparation de plaque
          vec2 cellCenterPx = invRot * ((cellId + 0.5) * cellSize) - shiftPx * 0.35;
          vec2 sampleUv = clamp((cellCenterPx - mouseOff) / res, vec2(0.001), vec2(0.999));
          vec3 col = unpremultiply(texture2D(uScreenTex, sampleUv));
          return vec4(dist, col);
        }

        // Masque de point imprimé avec rugosité fibreuse et léger bourrelet d'encre
        vec2 evalPrintedDot(float dist, float targetR, float aa, float edgeRough) {
          if (targetR <= 0.015) return vec2(0.0);
          float rFinal = clamp(targetR + edgeRough * smoothstep(0.02, 0.14, targetR), 0.01, 0.84);
          float core = smoothstep(rFinal + aa, rFinal - aa, dist);
          float inkRim = smoothstep(rFinal + aa * 1.3, rFinal - aa * 0.25, dist)
                       * (1.0 - smoothstep(rFinal - aa * 0.25, rFinal - aa * 2.0, dist));
          return vec2(core, inkRim);
        }

        void main() {
          vec2 uv = vUv;
          vec2 res = max(uResolution, vec2(1.0));
          vec2 px = uv * res;

          // Parallaxe souris (strictement nulle par défaut lorsque uMouse = 0)
          vec2 mouseOffset = uMouse * (uDepth * 18.0);
          px += mouseOffset;

          // Calibre uniforme d'une cellule de trame en pixels CSS (même linéature pour C, M, Y, K)
          float cellSize = clamp(14.0 / max(0.25, uDensity), 5.0, 32.0);

          // Dilatation sous le curseur uniquement lorsque la parallaxe souris est active
          float mouseActive = smoothstep(0.001, 0.02, length(uMouse));
          vec2 mouseNorm = uMouse * 0.5 + 0.5;
          float distToMouse = length(uv - mouseNorm);
          float mouseBulge = mouseActive * exp(-distToMouse * 5.0) * (uDepth * 0.06);

          // Angles classiques d'imprimerie quadrichromique CMJN : C=15°, M=75°, Y=0°, K=45°
          float baseOffset = uPatternAngle - 0.78539816;
          float angleC = baseOffset + 0.26179939; // 15 deg
          float angleM = baseOffset + 1.30899694; // 75 deg
          float angleY = baseOffset;              // 0 deg
          float angleK = uPatternAngle;           // 45 deg

          if (uHasScreenTex && uQualityLevel >= 1) {
            // === PALIERS HIGH & MEDIUM : Trame offset CMJN pilotée par la luminance + gain de point ===
            vec4 centerSample = texture2D(uScreenTex, uv);
            vec3 baseScene = unpremultiply(centerSample);

            // Texture fibreuse anisotrope de papier presse mat (ancrée à la page, HIGH)
            float paperGrain = 0.0;
            float inkEdgeRough = 0.0;
            if (uQualityLevel >= 2) {
              float fiberH = snoise(px * vec2(0.16, 0.68));
              float fiberV = snoise(px * vec2(0.64, 0.19) + vec2(23.7, 11.4));
              float tooth = snoise(px * 1.15 + vec2(7.1, 31.9));
              paperGrain = fiberH * 0.36 + fiberV * 0.34 + tooth * 0.30;
              inkEdgeRough = paperGrain * (0.032 * uPaperTexture + 0.024 * uRandomness);
            }

            // Support papier presse mat légèrement chaud
            vec3 paperBase = vec3(0.945, 0.915, 0.855);
            if (uQualityLevel >= 2 && uPaperTexture > 0.01) {
              paperBase *= 1.0 + paperGrain * (0.055 * uPaperTexture);
            }

            float aa = clamp(1.25 / cellSize, 0.025, 0.085);
            float gain = clamp(uDotGain, 0.0, 0.45);

            // Léger décalage de registre entre plaques CMJN (en pixels)
            float misregPx = cellSize * 0.16 * clamp(uColorOffset, 0.0, 1.0);
            vec2 cShift = vec2( misregPx * 1.05, -misregPx * 0.65);
            vec2 mShift = vec2(-misregPx * 0.90,  misregPx * 0.85);
            vec2 yShift = vec2( misregPx * 0.55,  misregPx * 0.95);

            // 1. Plaque Cyan (15°)
            vec4 cSample = sampleHalftoneCell(px, angleC, cellSize, cShift, mouseOffset, res);
            float cTone = rgbToCmyk(cSample.yzw).x;
            float cCov = applyDotGain(cTone, gain);
            float cRad = coverageToRadius(cCov, uDotRadius, mouseBulge * 0.7);
            vec2 cDot = evalPrintedDot(cSample.x, cRad, aa, inkEdgeRough * 0.85);

            // 2. Plaque Magenta (75°)
            vec4 mSample = sampleHalftoneCell(px, angleM, cellSize, mShift, mouseOffset, res);
            float mTone = rgbToCmyk(mSample.yzw).y;
            float mCov = applyDotGain(mTone, gain);
            float mRad = coverageToRadius(mCov, uDotRadius, mouseBulge * 0.7);
            vec2 mDot = evalPrintedDot(mSample.x, mRad, aa, inkEdgeRough * 0.85);

            // 4. Plaque Noire K (45°) : liée à l'obscurité / luminance et au retrait GCR
            vec4 kSample = sampleHalftoneCell(px, angleK, cellSize, vec2(0.0), mouseOffset, res);
            float kLuma = dot(kSample.yzw, vec3(0.2126, 0.7152, 0.0722));
            float kGcr = rgbToCmyk(kSample.yzw).w;
            float kTone = mix(kGcr, 1.0 - kLuma, 0.28);
            float kCov = applyDotGain(kTone, gain);
            float kRad = coverageToRadius(kCov, uDotRadius, mouseBulge);
            vec2 kDot = evalPrintedDot(kSample.x, kRad, aa, inkEdgeRough);

            vec3 printedCol = paperBase;
            // Absorption soustractive des encres offset Cyan et Magenta
            printedCol *= mix(vec3(1.0), vec3(0.08, 0.68, 0.88), cDot.x * 0.90);
            printedCol *= mix(vec3(1.0), vec3(0.86, 0.14, 0.52), mDot.x * 0.88);

            float rimAccum = kDot.y + (cDot.y + mDot.y) * 0.35;

            if (uQualityLevel >= 2) {
              // 3. Plaque Jaune Y (0°) en HIGH pour la quadrichromie complète (15°, 75°, 0°, 45°)
              vec4 ySample = sampleHalftoneCell(px, angleY, cellSize, yShift, mouseOffset, res);
              float yTone = rgbToCmyk(ySample.yzw).z;
              float yCov = applyDotGain(yTone, gain);
              float yRad = coverageToRadius(yCov, uDotRadius, mouseBulge * 0.6);
              vec2 yDot = evalPrintedDot(ySample.x, yRad, aa, inkEdgeRough * 0.8);

              printedCol *= mix(vec3(1.0), vec3(0.97, 0.87, 0.10), yDot.x * 0.92);
              rimAccum += yDot.y * 0.25;
            } else {
              // MEDIUM : approximation légère de la composante Jaune sans 4e échantillon FBO supplémentaire
              float yApprox = rgbToCmyk(kSample.yzw).z;
              printedCol *= mix(vec3(1.0), vec3(0.97, 0.87, 0.10), yApprox * 0.55);
            }

            // Légère absorption capillaire d'encre sur le pourtour des points (HIGH)
            if (uQualityLevel >= 2 && uPaperTexture > 0.01) {
              printedCol = mix(printedCol, printedCol * 0.82, clamp(rimAccum, 0.0, 1.0) * 0.22 * uPaperTexture);
            }

            // Encre Noire (K) imprimée en dernier
            vec3 kInkTone = uUseCustomColor ? mix(uDotColor, vec3(0.05, 0.05, 0.065), 0.35) : vec3(0.055, 0.055, 0.070);
            printedCol = mix(printedCol, kInkTone, kDot.x * 0.94);

            // Modulation de mélange respectant la lisibilité globale et la palette de la scène
            float blendFactor = clamp(uIntensity, 0.0, 1.0);
            vec3 outCol = mix(baseScene, printedCol, blendFactor);
            float outAlpha = clamp(max(centerSample.a, max(kDot.x, max(cDot.x, mDot.x)) * blendFactor * 0.75), 0.0, 1.0);
            gl_FragColor = vec4(clamp(outCol, 0.0, 1.0) * outAlpha, outAlpha);
            return;
          }

          // === PALIER LOW : Grille 45° anti-aliasée légère sans copie FBO ===
          float s = sin(uPatternAngle);
          float c = cos(uPatternAngle);
          vec2 rotatedPos = mat2(c, -s, s, c) * px;
          vec2 cellUv = fract(rotatedPos / cellSize) - 0.5;
          float distToDotCenter = length(cellUv);
          float targetRadius = clamp(uDotRadius * 0.38 + mouseBulge, 0.05, 0.42);
          float aaLow = clamp(1.4 / cellSize, 0.03, 0.10);
          float dotMask = smoothstep(targetRadius + aaLow, targetRadius - aaLow, distToDotCenter);

          float alpha = clamp(dotMask * uIntensity * 0.32, 0.0, 0.45);
          if (alpha <= 0.004) discard;

          vec3 lowInk = uUseCustomColor ? uDotColor : vec3(0.06, 0.06, 0.08);
          gl_FragColor = vec4(lowInk, alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: THREE.NormalBlending,
    })

    this.mesh = new THREE.Mesh(geometry, this.material)
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 95 // Couche 5 (Overlay)

    this.mesh.onBeforeRender = (renderer) => {
      if (!this.material) return
      if (this.currentQuality === 'LOW') {
        this.material.uniforms.uHasScreenTex.value = false
        this.material.blending = THREE.NormalBlending
        return
      }

      renderer.getDrawingBufferSize(this.dbSize)
      const w = Math.floor(this.dbSize.x)
      const h = Math.floor(this.dbSize.y)
      if (w <= 0 || h <= 0) return

      if (!this.frameTex || this.frameTex.image.width !== w || this.frameTex.image.height !== h) {
        if (this.frameTex) this.frameTex.dispose()
        this.frameTex = new THREE.FramebufferTexture(w, h)
        this.frameTex.magFilter = THREE.LinearFilter
        this.frameTex.minFilter = THREE.LinearFilter
        this.frameTex.wrapS = THREE.ClampToEdgeWrapping
        this.frameTex.wrapT = THREE.ClampToEdgeWrapping
      }

      renderer.copyFramebufferToTexture(this.frameTex)
      this.material.uniforms.uScreenTex.value = this.frameTex
      this.material.uniforms.uHasScreenTex.value = true
      this.material.blending = THREE.CustomBlending
      this.material.blendSrc = THREE.OneFactor
      this.material.blendDst = THREE.ZeroFactor
      this.material.blendEquation = THREE.AddEquation
    }

    this.scene.add(this.mesh)
  }

  public init(): void {}
  public update(): void {}

  public updateProps(newProps: Partial<HalftoneProps>): void {
    if (!this.material) return
    this.props = { ...this.props, ...newProps }

    if (newProps.dotColor !== undefined) {
      this.dotColorVec.set(newProps.dotColor)
      this.material.uniforms.uDotColor.value = this.dotColorVec
      this.material.uniforms.uUseCustomColor.value = true
    }
    if (newProps.density !== undefined) this.material.uniforms.uDensity.value = newProps.density
    if (newProps.speed !== undefined) this.material.uniforms.uSpeed.value = newProps.speed
    if (newProps.depth !== undefined) this.material.uniforms.uDepth.value = newProps.depth
    if (newProps.intensity !== undefined)
      this.material.uniforms.uIntensity.value = newProps.intensity
    if (newProps.randomness !== undefined)
      this.material.uniforms.uRandomness.value = newProps.randomness
    if (newProps.patternAngle !== undefined)
      this.material.uniforms.uPatternAngle.value = newProps.patternAngle
    if (newProps.dotRadius !== undefined)
      this.material.uniforms.uDotRadius.value = newProps.dotRadius
    if (newProps.colorOffset !== undefined)
      this.material.uniforms.uColorOffset.value = newProps.colorOffset
    if (newProps.paperTexture !== undefined)
      this.material.uniforms.uPaperTexture.value = newProps.paperTexture
    if (newProps.dotGain !== undefined) this.material.uniforms.uDotGain.value = newProps.dotGain
  }

  public onQualityChange(quality: QualityTier): void {
    this.currentQuality = quality
    if (!this.material) return
    const tierVal = quality === 'HIGH' ? 2 : quality === 'MEDIUM' ? 1 : 0
    this.material.uniforms.uQualityLevel.value = tierVal

    if (quality === 'LOW') {
      this.material.uniforms.uHasScreenTex.value = false
      this.material.uniforms.uScreenTex.value = null
      this.material.blending = THREE.NormalBlending
      if (this.frameTex) {
        this.frameTex.dispose()
        this.frameTex = null
      }
    }
  }

  public dispose(): void {
    if (this.frameTex) {
      this.frameTex.dispose()
      this.frameTex = null
    }
    if (this.mesh) {
      this.scene.remove(this.mesh)
      if (this.mesh.geometry) this.mesh.geometry.dispose()
      if (this.material) this.material.dispose()
      this.mesh = null
      this.material = null
    }
  }
}

export const HalftoneDefinition: IBrickDefinition<HalftoneProps> = {
  type: 'halftone',
  category: 'overlay',
  create: (id, props, context) => new HalftoneInstance(id, props, context),
}

export const HalftoneAliasDefinition: IBrickDefinition<HalftoneProps> = {
  type: 'comic_halftone',
  category: 'overlay',
  create: (id, props, context) => new HalftoneInstance(id, props, context),
}

// Enregistrement dans le registre central
BrickRegistry.register(HalftoneDefinition)
BrickRegistry.register(HalftoneAliasDefinition)
