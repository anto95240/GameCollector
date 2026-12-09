/**
 * src/theme-engine/bricks/overlay/PixelationBrick.ts
 *
 * Brique de style et d'overlay : Pixellisation Rétro & Mosaïque Numérique (Couche 5 : Overlay).
 * Rendu authentique de console rétro 8-bit / 16-bit / LCD portable :
 * - Pixélisation à échelle entière stricte (pixels carrés nets en px CSS, sans filtre bilinéaire)
 * - Aucun flou entre les pixels (NearestFilter sur FramebufferTexture, échantillonnage net par bloc)
 * - Palette limitée authentique : 16 couleurs console (PICO-8/EGA), 4 teintes Game Boy ou quantification stricte
 * - Tramage ordonné de Bayer 4x4 (HIGH) ou 2x2 (MEDIUM/LOW) évalué à l'échelle du bloc pixel
 * - Scanlines et grille LCD nettes (step, sans dégradé flou)
 * - Loupe de focus active uniquement si la souris bouge (fond fixe par défaut sans trou central)
 * - Palier LOW sans copie FBO pour préserver 100 % des FPS mobiles.
 */

import * as THREE from 'three'

import { GLSL_HASH } from '../../shaders/noise.glsl'
import type { BrickContext, IBrickDefinition, IBrickInstance, QualityTier } from '../../types'
import { BrickRegistry } from '../registry'

export type PixelationPaletteMode = 'console16' | 'quantized' | 'gameboy'

/**
 * Paramètres typés et documentés pour la brique Pixelisation.
 */
export interface PixelationProps {
  /** Teinte de la trame de mosaïque, des scanlines et joints de pixels (défaut noir '#000000'). */
  tintColor?: string
  /** Échelle et finesse de la grille de blocs (0.3 à 3.0, défaut 1.0). */
  density?: number
  /** Vitesse de pulsation ou balayage temporel rétro (0.0 à 2.0, défaut 0.25). */
  speed?: number
  /** Rayon de la zone nette de focus interactif sous le curseur souris (0.0 à 1.0, défaut 0.4). */
  depth?: number
  /** Intensité et force de la pixellisation et du tramage (0.1 à 1.0, défaut 0.65). */
  intensity?: number
  /** Gigue stochastique et instabilité de blocs rétro (0.0 à 1.0, défaut 0.2). */
  randomness?: number
  /** Taille unitaire nominale d'un bloc de pixel en px CSS (2.0 à 32.0, défaut 8.0). */
  pixelSize?: number
  /** Force du tramage ordonné de Bayer rétro (0.0 à 1.0, défaut 0.35). */
  ditherStrength?: number
  /** Nombre de niveaux de quantification par canal RVB pour le mode 'quantized' (2.0 à 16.0, défaut 6.0). */
  colorDepth?: number
  /** Intensité des scanlines rétro légères sur la grille de pixels (0.0 à 0.6, défaut 0.18). */
  scanlineStrength?: number
  /** Douceur de la transition entre zone nette et zone pixellisée autour du curseur (0.0 à 1.0, défaut 0.35). */
  smoothTransition?: number
  /** Mode de palette limitée : 16 couleurs console, quantification RVB ou 4 teintes Game Boy (défaut 'console16'). */
  paletteMode?: PixelationPaletteMode
}

const PALETTE_MODE_MAP: Record<PixelationPaletteMode, number> = {
  console16: 0,
  quantized: 1,
  gameboy: 2,
}

export class PixelationInstance implements IBrickInstance {
  readonly id: string
  readonly type = 'pixelation'

  private mesh: THREE.Mesh | null = null
  private material: THREE.ShaderMaterial | null = null
  private frameTex: THREE.FramebufferTexture | null = null
  private dbSize = new THREE.Vector2()
  private scene: THREE.Scene
  private props: PixelationProps
  private tintColorVec: THREE.Color
  private currentQuality: QualityTier

  constructor(id: string, props: PixelationProps = {}, context: BrickContext) {
    this.id = id
    this.props = { ...props }
    this.scene = context.scene
    this.currentQuality = context.quality

    this.tintColorVec = new THREE.Color(props.tintColor ?? '#000000')

    const density = props.density ?? 1.0
    const speed = props.speed ?? 0.25
    const depth = props.depth ?? 0.4
    const intensity = props.intensity ?? 0.65
    const randomness = props.randomness ?? 0.2
    const pixelSize = props.pixelSize ?? 8.0
    const ditherStrength = props.ditherStrength ?? 0.35
    const colorDepth = props.colorDepth ?? 6.0
    const scanlineStrength = props.scanlineStrength ?? 0.18
    const smoothTransition = props.smoothTransition ?? 0.35
    const paletteModeIdx = PALETTE_MODE_MAP[props.paletteMode ?? 'console16'] ?? 0

    const geometry = new THREE.PlaneGeometry(2, 2)

    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uTime: context.sharedUniforms.uTime,
        uResolution: context.sharedUniforms.uResolution,
        uMouse: context.sharedUniforms.uMouse,
        uScroll: context.sharedUniforms.uScroll,
        uTintColor: { value: this.tintColorVec },
        uUseCustomColor: { value: Boolean(props.tintColor) },
        uDensity: { value: density },
        uSpeed: { value: speed },
        uDepth: { value: depth },
        uIntensity: { value: intensity },
        uRandomness: { value: randomness },
        uPixelSize: { value: pixelSize },
        uDitherStrength: { value: ditherStrength },
        uColorDepth: { value: colorDepth },
        uScanlineStrength: { value: scanlineStrength },
        uSmoothTransition: { value: smoothTransition },
        uPaletteMode: { value: paletteModeIdx },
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
          // Overlay premier plan immédiat (z = -0.999)
          gl_Position = vec4(position.xy, -0.999, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform vec2 uResolution;
        uniform vec2 uMouse;
        uniform float uScroll;
        uniform vec3 uTintColor;
        uniform bool uUseCustomColor;
        uniform float uDensity;
        uniform float uSpeed;
        uniform float uDepth;
        uniform float uIntensity;
        uniform float uRandomness;
        uniform float uPixelSize;
        uniform float uDitherStrength;
        uniform float uColorDepth;
        uniform float uScanlineStrength;
        uniform float uSmoothTransition;
        uniform int uPaletteMode;
        uniform sampler2D uScreenTex;
        uniform bool uHasScreenTex;
        uniform int uQualityLevel;
        varying vec2 vUv;

        ${GLSL_HASH}

        vec3 unpremultiply(vec4 s) {
          return s.a > 0.002 ? s.rgb / s.a : vec3(0.0);
        }

        // Matrice de Bayer 4x4 ordonnée pour dithering rétro authentique
        float getBayer4x4(vec2 p) {
          int x = int(mod(p.x, 4.0));
          int y = int(mod(p.y, 4.0));
          int index = x + y * 4;

          if (index == 0) return 0.0 / 16.0;
          if (index == 1) return 8.0 / 16.0;
          if (index == 2) return 2.0 / 16.0;
          if (index == 3) return 10.0 / 16.0;
          if (index == 4) return 12.0 / 16.0;
          if (index == 5) return 4.0 / 16.0;
          if (index == 6) return 14.0 / 16.0;
          if (index == 7) return 6.0 / 16.0;
          if (index == 8) return 3.0 / 16.0;
          if (index == 9) return 11.0 / 16.0;
          if (index == 10) return 1.0 / 16.0;
          if (index == 11) return 9.0 / 16.0;
          if (index == 12) return 15.0 / 16.0;
          if (index == 13) return 7.0 / 16.0;
          if (index == 14) return 13.0 / 16.0;
          return 5.0 / 16.0;
        }

        // Palette console 16 couleurs (type PICO-8 / matériel rétro 8/16-bit)
        vec3 nearestConsole16(vec3 c) {
          vec3 p0  = vec3(0.000, 0.000, 0.000);
          vec3 p1  = vec3(0.114, 0.169, 0.325);
          vec3 p2  = vec3(0.494, 0.145, 0.325);
          vec3 p3  = vec3(0.000, 0.529, 0.318);
          vec3 p4  = vec3(0.671, 0.322, 0.212);
          vec3 p5  = vec3(0.373, 0.341, 0.310);
          vec3 p6  = vec3(0.761, 0.765, 0.780);
          vec3 p7  = vec3(1.000, 0.945, 0.910);
          vec3 p8  = vec3(1.000, 0.000, 0.302);
          vec3 p9  = vec3(1.000, 0.639, 0.000);
          vec3 p10 = vec3(1.000, 0.925, 0.153);
          vec3 p11 = vec3(0.000, 0.894, 0.212);
          vec3 p12 = vec3(0.161, 0.678, 1.000);
          vec3 p13 = vec3(0.514, 0.463, 0.612);
          vec3 p14 = vec3(1.000, 0.467, 0.659);
          vec3 p15 = vec3(1.000, 0.800, 0.667);

          vec3 w = vec3(0.299, 0.587, 0.114) * 2.2 + vec3(0.35);
          vec3 best = p0;
          float bestD = 1e9;
          vec3 d; float dist;

          #define CHECK_PAL(col) d = (c - col) * w; dist = dot(d, d); if (dist < bestD) { bestD = dist; best = col; }
          CHECK_PAL(p0)  CHECK_PAL(p1)  CHECK_PAL(p2)  CHECK_PAL(p3)
          CHECK_PAL(p4)  CHECK_PAL(p5)  CHECK_PAL(p6)  CHECK_PAL(p7)
          CHECK_PAL(p8)  CHECK_PAL(p9)  CHECK_PAL(p10) CHECK_PAL(p11)
          CHECK_PAL(p12) CHECK_PAL(p13) CHECK_PAL(p14) CHECK_PAL(p15)
          #undef CHECK_PAL

          return best;
        }

        // Palette LCD 4 nuances (Game Boy DMG ou teintée par tintColor)
        vec3 nearestGameBoy4(vec3 c, vec3 tint, bool useCustom, float tintLum) {
          float lum = clamp(dot(c, vec3(0.299, 0.587, 0.114)), 0.0, 1.0);
          float q = floor(lum * 3.0 + 0.5);
          vec3 c0 = (useCustom && tintLum > 0.04) ? tint * 0.14 : vec3(0.059, 0.220, 0.059);
          vec3 c1 = (useCustom && tintLum > 0.04) ? tint * 0.42 : vec3(0.188, 0.384, 0.188);
          vec3 c2 = (useCustom && tintLum > 0.04) ? mix(tint, vec3(0.85, 0.92, 0.78), 0.35) : vec3(0.545, 0.675, 0.059);
          vec3 c3 = (useCustom && tintLum > 0.04) ? mix(tint, vec3(0.95, 0.98, 0.90), 0.72) : vec3(0.608, 0.737, 0.059);
          if (q < 0.5) return c0;
          if (q < 1.5) return c1;
          if (q < 2.5) return c2;
          return c3;
        }

        void main() {
          vec2 uv = vUv;
          vec2 res = max(uResolution, vec2(1.0));
          // Coordonnées cohérentes en pixels CSS (indépendantes du DPR)
          vec2 px = uv * res;

          // Pixélisation à échelle entière stricte (aucun sous-pixel fractionnaire)
          float rawSize = clamp(uPixelSize / clamp(uDensity, 0.3, 3.0), 2.0, 48.0);
          float effectivePixelSize = max(2.0, floor(rawSize + 0.5));

          // Loupe de focus active uniquement lorsque l'interaction souris est active (uMouse != 0)
          bool mouseActive = length(uMouse) > 0.001 && uDepth > 0.01;
          float focusFactor = 1.0;
          if (mouseActive) {
            vec2 mousePx = (uMouse * 0.5 + 0.5) * res;
            float distToMouse = length(px - mousePx);
            float focusRadius = 210.0 * clamp(uDepth, 0.0, 1.2);
            float feather = mix(0.02, 0.65, clamp(uSmoothTransition, 0.0, 1.0));
            focusFactor = smoothstep(focusRadius * (1.0 - feather), focusRadius * (1.0 + feather * 0.35), distToMouse);
          }

          // Grille stricte de blocs pixels carrés
          vec2 blockId = floor(px / effectivePixelSize);
          vec2 inBlock = fract(px / effectivePixelSize);

          if (uHasScreenTex && uQualityLevel >= 1) {
            vec4 sharpSample = texture2D(uScreenTex, uv);

            // Si hors zone pixélisée (sous la loupe souris), restitution nette immédiate
            if (focusFactor <= 0.01 || uIntensity <= 0.01) {
              gl_FragColor = sharpSample;
              return;
            }

            // Légère micro-instabilité de bloc optionnelle si randomness > 0 et speed > 0
            vec2 jitterOffset = vec2(0.0);
            if (uQualityLevel >= 2 && uRandomness > 0.01 && uSpeed > 0.001) {
              float tick = floor(uTime * max(0.1, uSpeed) * 8.0);
              float blockRand = hash12(blockId + vec2(tick * 1.37, tick * 0.71));
              float glitchGate = step(1.0 - uRandomness * 0.04, blockRand);
              jitterOffset.x = (hash12(blockId + tick) - 0.5) * 2.0 * glitchGate * effectivePixelSize;
            }

            // Échantillonnage strictement net au centre du bloc (NearestFilter = zéro flou entre pixels)
            vec2 blockCenterPx = (blockId + 0.5) * effectivePixelSize + jitterOffset;
            vec2 blockUv = clamp(blockCenterPx / res, vec2(0.001), vec2(0.999));
            vec3 pixCol = unpremultiply(texture2D(uScreenTex, blockUv));

            // Matrice de Bayer évaluée à l'échelle du bloc pixel (pas du pixel écran)
            float bayer = uQualityLevel >= 2
              ? getBayer4x4(blockId)
              : ((mod(blockId.x, 2.0) + mod(blockId.y, 2.0) * 2.0) + 0.5) / 4.0;

            float tintLum = dot(uTintColor, vec3(0.299, 0.587, 0.114));
            float ditherAmt = clamp(uDitherStrength, 0.0, 1.0) * clamp(uIntensity * 1.2, 0.25, 1.0);

            vec3 retroCol;
            if (uPaletteMode == 2 || (uUseCustomColor && tintLum > 0.04 && uPaletteMode == 0)) {
              // Palette 4 teintes Game Boy / LCD monochrome tramée par Bayer
              vec3 dithered = clamp(pixCol + (bayer - 0.5) * (ditherAmt * 0.28), 0.0, 1.0);
              retroCol = nearestGameBoy4(dithered, uTintColor, uUseCustomColor, tintLum);
            } else if (uPaletteMode == 0) {
              // Palette console 16 couleurs tramée par matrice de Bayer
              vec3 dithered = clamp(pixCol + (bayer - 0.5) * (ditherAmt * 0.24), 0.0, 1.0);
              retroCol = nearestConsole16(dithered);
            } else {
              // Quantification stricte par canal RVB (sans mélange vers couleur continue)
              float levels = clamp(floor(uColorDepth + 0.5), 2.0, 16.0);
              float ditherAmp = ditherAmt * (1.15 / levels);
              vec3 dithered = clamp(pixCol + (bayer - 0.5) * ditherAmp, 0.0, 1.0);
              retroCol = floor(dithered * (levels - 1.0) + 0.5) / (levels - 1.0);
            }

            // Scanlines horizontales nettes (step, sans dégradé flou)
            float scanAmt = clamp(uScanlineStrength, 0.0, 0.6) * clamp(uIntensity, 0.2, 1.0);
            if (scanAmt > 0.005 && effectivePixelSize >= 3.0) {
              float isScanLine = step(0.55, inBlock.y);
              retroCol *= mix(1.0, 1.0 - scanAmt * 0.48, isScanLine);
            }

            // Séparation nette entre blocs pixels (grille LCD discrète en HIGH, sans flou)
            if (uQualityLevel >= 2 && effectivePixelSize >= 5.0) {
              float borderDist = min(min(inBlock.x, 1.0 - inBlock.x), min(inBlock.y, 1.0 - inBlock.y));
              float groove = 1.0 - step(0.06, borderDist);
              vec3 grooveTint = uUseCustomColor ? uTintColor : vec3(0.0);
              retroCol = mix(retroCol, grooveTint, groove * 0.14 * clamp(uIntensity, 0.0, 1.0));
            }

            // Aucun mélange avec sharpCol hors zone de focus souris (zéro flou fantôme)
            vec3 outCol = mouseActive ? mix(unpremultiply(sharpSample), retroCol, focusFactor) : retroCol;
            float outAlpha = sharpSample.a;
            gl_FragColor = vec4(clamp(outCol, 0.0, 1.0) * outAlpha, outAlpha);
            return;
          }

          // === PALIER LOW : Grille rétro nette + Bayer 2x2 + scanline sans copie FBO ===
          vec2 b2 = mod(blockId, 2.0);
          float bayer2 = (b2.x + b2.y * 2.0) / 4.0;
          float ditherMask = step(0.5, bayer2) * uDitherStrength * 0.22;
          float borderDist = min(min(inBlock.x, 1.0 - inBlock.x), min(inBlock.y, 1.0 - inBlock.y));
          float joint = (1.0 - step(0.08, borderDist)) * 0.28;
          float scanLow = step(0.5, inBlock.y) * clamp(uScanlineStrength, 0.0, 0.6) * 0.28;

          float lowAlpha = clamp((ditherMask + joint + scanLow) * uIntensity * focusFactor, 0.0, 0.72);
          if (lowAlpha <= 0.005) discard;
          gl_FragColor = vec4(uTintColor, lowAlpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: THREE.NormalBlending,
    })

    this.mesh = new THREE.Mesh(geometry, this.material)
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 96 // Couche 5 (Overlay)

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
        this.frameTex.magFilter = THREE.NearestFilter
        this.frameTex.minFilter = THREE.NearestFilter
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

  public updateProps(newProps: Partial<PixelationProps>): void {
    if (!this.material) return
    this.props = { ...this.props, ...newProps }

    if (newProps.tintColor !== undefined) {
      this.tintColorVec.set(newProps.tintColor)
      this.material.uniforms.uTintColor.value = this.tintColorVec
      this.material.uniforms.uUseCustomColor.value = true
    }
    if (newProps.density !== undefined) this.material.uniforms.uDensity.value = newProps.density
    if (newProps.speed !== undefined) this.material.uniforms.uSpeed.value = newProps.speed
    if (newProps.depth !== undefined) this.material.uniforms.uDepth.value = newProps.depth
    if (newProps.intensity !== undefined)
      this.material.uniforms.uIntensity.value = newProps.intensity
    if (newProps.randomness !== undefined)
      this.material.uniforms.uRandomness.value = newProps.randomness
    if (newProps.pixelSize !== undefined)
      this.material.uniforms.uPixelSize.value = newProps.pixelSize
    if (newProps.ditherStrength !== undefined)
      this.material.uniforms.uDitherStrength.value = newProps.ditherStrength
    if (newProps.colorDepth !== undefined)
      this.material.uniforms.uColorDepth.value = newProps.colorDepth
    if (newProps.scanlineStrength !== undefined)
      this.material.uniforms.uScanlineStrength.value = newProps.scanlineStrength
    if (newProps.smoothTransition !== undefined)
      this.material.uniforms.uSmoothTransition.value = newProps.smoothTransition
    if (newProps.paletteMode !== undefined) {
      this.material.uniforms.uPaletteMode.value = PALETTE_MODE_MAP[newProps.paletteMode] ?? 0
    }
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

export const PixelationDefinition: IBrickDefinition<PixelationProps> = {
  type: 'pixelation',
  category: 'overlay',
  create: (id, props, context) => new PixelationInstance(id, props, context),
}

export const PixelationAliasDefinition: IBrickDefinition<PixelationProps> = {
  type: 'pixelisation',
  category: 'overlay',
  create: (id, props, context) => new PixelationInstance(id, props, context),
}

// Enregistrement dans le registre central
BrickRegistry.register(PixelationDefinition)
BrickRegistry.register(PixelationAliasDefinition)
