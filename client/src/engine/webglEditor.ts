import { EditParams } from '../types';

const VERTEX_SHADER = `#version 300 es
in vec2 aPosition;
in vec2 aTexCoord;
out vec2 vUv;

void main() {
  vUv = aTexCoord;
  gl_Position = vec4(aPosition, 0.0, 1.0);
}
`;

const FRAGMENT_SHADER = `#version 300 es
precision highp float;

uniform sampler2D uTexture;
uniform vec2 uTexelSize;

uniform float uSkinSmooth;
uniform float uSkinGlow;
uniform float uExposure;
uniform float uContrast;
uniform float uHighlights;
uniform float uShadows;
uniform float uTemperature;
uniform float uTint;
uniform float uVibrance;
uniform float uSaturation;
uniform float uBrickBoost;
uniform float uFade;
uniform float uGrain;
uniform float uVignette;

uniform float uSplitHighlightHue;
uniform float uSplitHighlightSat;
uniform float uSplitShadowHue;
uniform float uSplitShadowSat;

in vec2 vUv;
out vec4 fragColor;

float luma(vec3 c) {
  return dot(c, vec3(0.2126, 0.7152, 0.0722));
}

vec3 hsl2rgb(float h, float s, float l) {
  vec3 rgb = clamp(abs(mod(h * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0);
  return l + s * (rgb - 0.5) * (1.0 - abs(2.0 * l - 1.0));
}

// Soft skin probability mask using YCbCr skin chroma region
float skinMask(vec3 rgb) {
  float r = rgb.r;
  float g = rgb.g;
  float b = rgb.b;
  float cb = 0.5 - 0.168736 * r - 0.331264 * g + 0.5 * b;
  float cr = 0.5 + 0.5 * r - 0.418688 * g - 0.081312 * b;
  float mCb = smoothstep(0.32, 0.39, cb) * (1.0 - smoothstep(0.47, 0.53, cb));
  float mCr = smoothstep(0.51, 0.56, cr) * (1.0 - smoothstep(0.66, 0.73, cr));
  float warmOrder = smoothstep(-0.02, 0.06, r - g) * smoothstep(0.0, 0.08, r - b);
  float bright = smoothstep(0.12, 0.28, luma(rgb));
  return clamp(mCb * mCr * warmOrder * bright, 0.0, 1.0);
}

// Fast edge-preserving bilateral filter on GPU for natural skin smoothing
vec3 bilateralSkinSmooth(vec2 uv, vec3 center, float strength) {
  if (strength <= 0.005) return center;

  float radius = 1.6 + strength * 3.4;
  vec2 step1 = uTexelSize * radius;
  vec2 step2 = uTexelSize * (radius * 2.0);
  float sigmaColor = 0.075 + strength * 0.055;
  float invTwoSigmaSq = 1.0 / (2.0 * sigmaColor * sigmaColor);

  vec3 sum = center * 1.4;
  float wSum = 1.4;

  vec2 offsets[12] = vec2[12](
    vec2( 1.0,  0.0), vec2(-1.0,  0.0), vec2( 0.0,  1.0), vec2( 0.0, -1.0),
    vec2( 0.7,  0.7), vec2(-0.7,  0.7), vec2( 0.7, -0.7), vec2(-0.7, -0.7),
    vec2( 2.0,  0.0), vec2(-2.0,  0.0), vec2( 0.0,  2.0), vec2( 0.0, -2.0)
  );

  for (int i = 0; i < 12; i++) {
    vec2 off = (i < 8) ? offsets[i] * step1 : offsets[i] * step2 * 0.5;
    vec3 s = texture(uTexture, clamp(uv + off, 0.0, 1.0)).rgb;
    vec3 diff = s - center;
    float colorDistSq = dot(diff, diff);
    float w = exp(-colorDistSq * invTwoSigmaSq);
    float spatialW = (i < 8) ? 1.0 : 0.65;
    w *= spatialW;
    sum += s * w;
    wSum += w;
  }

  vec3 blurred = sum / wSum;
  float mask = mix(0.22, 1.0, skinMask(center));
  return mix(center, blurred, clamp(strength * mask, 0.0, 0.92));
}

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

void main() {
  vec4 tex = texture(uTexture, vUv);
  vec3 col = tex.rgb;

  // 1. Smart skin smoothing + soft skin glow
  float smoothAmt = clamp(uSkinSmooth / 100.0, 0.0, 1.0);
  if (smoothAmt > 0.005) {
    col = bilateralSkinSmooth(vUv, col, smoothAmt);
  }

  float glowAmt = clamp(uSkinGlow / 100.0, 0.0, 1.0);
  if (glowAmt > 0.005) {
    float sm = skinMask(col);
    vec3 lifted = pow(col, vec3(0.91)) + vec3(0.025, 0.014, 0.008);
    col = mix(col, clamp(lifted, 0.0, 1.0), glowAmt * 0.55 * sm);
  }

  // 2. Exposure
  float expStops = (uExposure / 100.0) * 1.25;
  col *= exp2(expStops);

  // 3. White balance: Temperature & Tint
  float temp = uTemperature / 100.0;
  float tint = uTint / 100.0;
  col.r *= 1.0 + temp * 0.18 + tint * 0.06;
  col.g *= 1.0 - tint * 0.10;
  col.b *= 1.0 - temp * 0.18 + tint * 0.06;
  col = clamp(col, 0.0, 1.0);

  // 4. Highlights & Shadows recovery
  float lum = luma(col);
  float hiMask = smoothstep(0.45, 0.95, lum);
  float shMask = 1.0 - smoothstep(0.05, 0.55, lum);
  float hiAdj = (uHighlights / 100.0) * 0.35;
  float shAdj = (uShadows / 100.0) * 0.42;
  col += col * (hiMask * hiAdj);
  col += (1.0 - col) * (shMask * shAdj * 0.55);
  col = clamp(col, 0.0, 1.0);

  // 5. Contrast (S-curve centered at 0.5)
  float cAmt = (uContrast / 100.0) * 0.45;
  col = clamp((col - 0.5) * (1.0 + cAmt) + 0.5, 0.0, 1.0);

  // 6. Brick Boost (enhances warm terracotta red brick of Nha Tho Duc Ba)
  float brickAmt = clamp(uBrickBoost / 100.0, 0.0, 1.0);
  if (brickAmt > 0.005) {
    float maxC = max(col.r, max(col.g, col.b));
    float minC = min(col.r, min(col.g, col.b));
    float sat = (maxC - minC) / (maxC + 0.001);
    float redDominance = smoothstep(0.04, 0.24, col.r - col.g) * smoothstep(0.06, 0.32, col.r - col.b);
    float brickMask = redDominance * smoothstep(0.12, 0.55, sat) * (1.0 - 0.45 * skinMask(col));
    vec3 terracotta = vec3(col.r * 1.12, col.g * 0.98, col.b * 0.90);
    col = mix(col, clamp(terracotta, 0.0, 1.0), brickAmt * 0.65 * brickMask);
  }

  // 7. Vibrance & Saturation
  float gray = luma(col);
  float maxChannel = max(col.r, max(col.g, col.b));
  float minChannel = min(col.r, min(col.g, col.b));
  float curSat = maxChannel - minChannel;
  float vibAmt = (uVibrance / 100.0) * (1.0 - curSat * 0.85);
  float satAmt = 1.0 + (uSaturation / 100.0) + vibAmt * 0.6;
  col = clamp(mix(vec3(gray), col, max(satAmt, 0.0)), 0.0, 1.0);

  // 8. Split Toning (Highlights & Shadows)
  float postLum = luma(col);
  if (uSplitHighlightSat > 0.5) {
    vec3 hiTone = hsl2rgb(uSplitHighlightHue / 360.0, 0.7, 0.55);
    float hiWeight = smoothstep(0.45, 0.95, postLum) * (uSplitHighlightSat / 100.0) * 0.28;
    col = mix(col, col * (0.7 + 0.6 * hiTone), hiWeight);
  }
  if (uSplitShadowSat > 0.5) {
    vec3 shTone = hsl2rgb(uSplitShadowHue / 360.0, 0.65, 0.45);
    float shWeight = (1.0 - smoothstep(0.05, 0.55, postLum)) * (uSplitShadowSat / 100.0) * 0.30;
    col = mix(col, col + shTone * 0.18, shWeight);
  }

  // 9. Film Fade (lifted matte blacks)
  float fadeAmt = clamp(uFade / 100.0, 0.0, 1.0);
  if (fadeAmt > 0.005) {
    float lift = fadeAmt * 0.095;
    col = lift + col * (1.0 - lift * 0.85);
  }

  // 10. Organic Film Grain
  float grainAmt = clamp(uGrain / 100.0, 0.0, 1.0);
  if (grainAmt > 0.005) {
    float n = hash12(vUv * vec2(1920.0, 1920.0)) - 0.5;
    col += n * grainAmt * 0.075;
  }

  // 11. Vignette
  float vigAmt = clamp(uVignette / 100.0, 0.0, 1.0);
  if (vigAmt > 0.005) {
    float dist = distance(vUv, vec2(0.5));
    float vig = smoothstep(0.32, 0.88, dist);
    col *= 1.0 - vig * vigAmt * 0.55;
  }

  fragColor = vec4(clamp(col, 0.0, 1.0), tex.a);
}
`;

function compileShader(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new Error('Failed to create shader');
  gl.shaderSource(shader, src);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const info = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error(`Shader compile error: ${info}`);
  }
  return shader;
}

export class WebGLPhotoEngine {
  private canvas: HTMLCanvasElement;
  private gl: WebGL2RenderingContext | null;
  private program: WebGLProgram | null = null;
  private texture: WebGLTexture | null = null;
  private uniforms: Record<string, WebGLUniformLocation | null> = {};
  private currentWidth = 0;
  private currentHeight = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.gl = canvas.getContext('webgl2', {
      preserveDrawingBuffer: true,
      antialias: false,
      powerPreference: 'high-performance',
    });
    if (this.gl) {
      this.initGL();
    }
  }

  private initGL() {
    const gl = this.gl!;
    const vs = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
    const program = gl.createProgram()!;
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(`Program link error: ${gl.getProgramInfoLog(program)}`);
    }
    this.program = program;
    gl.useProgram(program);

    const quad = new Float32Array([
      -1, -1, 0, 0,
       1, -1, 1, 0,
      -1,  1, 0, 1,
       1,  1, 1, 1,
    ]);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, quad, gl.STATIC_DRAW);

    const posLoc = gl.getAttribLocation(program, 'aPosition');
    const texLoc = gl.getAttribLocation(program, 'aTexCoord');
    gl.enableVertexAttribArray(posLoc);
    gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 16, 0);
    gl.enableVertexAttribArray(texLoc);
    gl.vertexAttribPointer(texLoc, 2, gl.FLOAT, false, 16, 8);

    const uniformNames = [
      'uTexture',
      'uTexelSize',
      'uSkinSmooth',
      'uSkinGlow',
      'uExposure',
      'uContrast',
      'uHighlights',
      'uShadows',
      'uTemperature',
      'uTint',
      'uVibrance',
      'uSaturation',
      'uBrickBoost',
      'uFade',
      'uGrain',
      'uVignette',
      'uSplitHighlightHue',
      'uSplitHighlightSat',
      'uSplitShadowHue',
      'uSplitShadowSat',
    ];
    for (const name of uniformNames) {
      this.uniforms[name] = gl.getUniformLocation(program, name);
    }

    this.texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  }

  setImage(img: HTMLImageElement | HTMLCanvasElement, maxDim = 1800) {
    const srcW = img instanceof HTMLImageElement ? img.naturalWidth : img.width;
    const srcH = img instanceof HTMLImageElement ? img.naturalHeight : img.height;
    const scale = Math.min(1, maxDim / Math.max(srcW, srcH));
    const w = Math.max(1, Math.round(srcW * scale));
    const h = Math.max(1, Math.round(srcH * scale));

    this.currentWidth = w;
    this.currentHeight = h;
    this.canvas.width = w;
    this.canvas.height = h;

    if (!this.gl || !this.texture) return;
    const gl = this.gl;

    // Downscale cleanly via offscreen 2D canvas if image exceeds maxDim
    let source: TexImageSource = img;
    if (scale < 1) {
      const tmp = document.createElement('canvas');
      tmp.width = w;
      tmp.height = h;
      const ctx = tmp.getContext('2d');
      if (ctx) {
        ctx.drawImage(img, 0, 0, w, h);
        source = tmp;
      }
    }

    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
  }

  render(params: EditParams, fallbackImage?: HTMLImageElement | HTMLCanvasElement) {
    if (!this.gl || !this.program || !this.texture) {
      // Fallback 2D canvas if WebGL2 unavailable
      if (fallbackImage) {
        const ctx = this.canvas.getContext('2d');
        if (ctx) {
          ctx.filter = `brightness(${1 + params.exposure / 200}) contrast(${1 + params.contrast / 200}) saturate(${1 + params.saturation / 100})`;
          ctx.drawImage(fallbackImage, 0, 0, this.canvas.width, this.canvas.height);
        }
      }
      return;
    }

    const gl = this.gl;
    gl.viewport(0, 0, this.currentWidth, this.currentHeight);
    gl.useProgram(this.program);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.texture);

    gl.uniform1i(this.uniforms.uTexture, 0);
    gl.uniform2f(this.uniforms.uTexelSize, 1 / this.currentWidth, 1 / this.currentHeight);

    gl.uniform1f(this.uniforms.uSkinSmooth, params.skinSmooth);
    gl.uniform1f(this.uniforms.uSkinGlow, params.skinGlow);
    gl.uniform1f(this.uniforms.uExposure, params.exposure);
    gl.uniform1f(this.uniforms.uContrast, params.contrast);
    gl.uniform1f(this.uniforms.uHighlights, params.highlights);
    gl.uniform1f(this.uniforms.uShadows, params.shadows);
    gl.uniform1f(this.uniforms.uTemperature, params.temperature);
    gl.uniform1f(this.uniforms.uTint, params.tint);
    gl.uniform1f(this.uniforms.uVibrance, params.vibrance);
    gl.uniform1f(this.uniforms.uSaturation, params.saturation);
    gl.uniform1f(this.uniforms.uBrickBoost, params.brickBoost);
    gl.uniform1f(this.uniforms.uFade, params.fade);
    gl.uniform1f(this.uniforms.uGrain, params.grain);
    gl.uniform1f(this.uniforms.uVignette, params.vignette);
    gl.uniform1f(this.uniforms.uSplitHighlightHue, params.splitHighlightHue);
    gl.uniform1f(this.uniforms.uSplitHighlightSat, params.splitHighlightSat);
    gl.uniform1f(this.uniforms.uSplitShadowHue, params.splitShadowHue);
    gl.uniform1f(this.uniforms.uSplitShadowSat, params.splitShadowSat);

    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  dispose() {
    if (!this.gl) return;
    if (this.texture) this.gl.deleteTexture(this.texture);
    if (this.program) this.gl.deleteProgram(this.program);
  }
}

export function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = (err) => reject(err);
    img.src = url;
  });
}

/**
 * Renders full-resolution edited JPEG blob via WebGL2 GPU in milliseconds.
 */
export async function renderEditedJpegBlob(
  imageUrl: string,
  params: EditParams,
  maxDim = 3200,
  quality = 0.92,
): Promise<Blob> {
  const img = await loadImage(imageUrl);
  const offscreen = document.createElement('canvas');
  const engine = new WebGLPhotoEngine(offscreen);
  engine.setImage(img, maxDim);
  engine.render(params, img);

  const blob = await new Promise<Blob>((resolve, reject) => {
    offscreen.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Failed to encode JPEG'))),
      'image/jpeg',
      quality,
    );
  });
  engine.dispose();
  return blob;
}
