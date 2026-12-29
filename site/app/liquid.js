// White shapes are blurred and cut at half their brightness, so that neighbours flow together, and then lit like something thick
// and wet. A small water simulation adds the waves.

const HITS = 6;
const SCREEN = 'void main() { gl_Position = vec4(gl_VertexID == 1 ? 3 : -1, gl_VertexID == 2 ? 3 : -1, 0, 1); }';
const BLUR = `
uniform sampler2D from;
uniform vec2 along;
uniform float sigma;
out vec4 to;
void main() {
  vec2 size = vec2(textureSize(from, 0)), at = gl_FragCoord.xy / size;
  float sum = texture(from, at).r, all = 1.;
  for (float i = 1.; i < 3. * sigma + 1.; i += 2.) {
    float a = exp(-i * i / (2. * sigma * sigma)), b = exp(-(i + 1.) * (i + 1.) / (2. * sigma * sigma)), w = a + b;
    vec2 d = along * (i * a + (i + 1.) * b) / max(w, 1e-9) / size;
    sum += w * (texture(from, at + d).r + texture(from, at - d).r);
    all += 2. * w;
  }
  to = vec4(sum / all);
}`;
const WAVES = `
uniform sampler2D before;
uniform vec4 push;
uniform float calm;
out vec4 to;
float at(ivec2 d) { return texelFetch(before, clamp(ivec2(gl_FragCoord.xy) + d, ivec2(0), textureSize(before, 0) - 1), 0).r; }
void main() {
  vec2 now = texelFetch(before, ivec2(gl_FragCoord.xy), 0).rg, d = gl_FragCoord.xy - push.xy;
  float next = ((at(ivec2(1, 0)) + at(ivec2(-1, 0)) + at(ivec2(0, 1)) + at(ivec2(0, -1))) / 2. - now.g) * calm;
  to = vec4(next + push.w * exp(-dot(d, d) / (push.z * push.z)), now.r, 0, 1);
}`;
const SHINE = `
uniform sampler2D drops, name, waves;
uniform vec2 gain, light;
uniform vec3 color;
uniform float ratio, height, bump, wet, swell, wide;
uniform vec4 hits[${HITS}];
out vec4 to;
// Through a linear texture the light would show its pixels as facets.
float soft(sampler2D s, vec2 p) {
  vec2 size = vec2(textureSize(s, 0));
  p -= .5;
  vec2 f = fract(p), i = p - f, e = 1. - f;
  vec2 b = 2. / 3. - f * f * (2. - f) / 2., c = 2. / 3. - e * e * (1. + f) / 2.;
  vec2 g = e * e * e / 6. + b, h = f * f * f / 6. + c;
  vec2 near = (i - .5 + b / g) / size, far = (i + 1.5 + f * f * f / 6. / h) / size;
  return g.y * (g.x * texture(s, near).r + h.x * texture(s, vec2(far.x, near.y)).r) + h.y * (g.x * texture(s, vec2(near.x, far.y)).r + h.x * texture(s, far).r);
}
// A hit opens a hole and pushes the name aside, because a liquid cannot be squeezed. It swings back, further away a bit later.
float open(inout vec2 p) {
  float whole = 1.;
  for (int i = 0; i < ${HITS} && hits[i].w > 0.; i++) {
    vec2 d = p - hits[i].xy;
    float far = length(d) / hits[i].w, since = hits[i].z - far / 16.;
    if (since <= 0.) continue;
    // Once the hole has closed, its middle stays closed.
    float left = 1. - exp(-4. * since) * sin(7. * since) * (1. + far / 4.) / (far * far + (since < .448 ? 1e-4 : .3));
    whole *= smoothstep(0., .4, left);
    p = hits[i].xy + d * sqrt(max(left, 0.));
  }
  return whole;
}
float field(vec2 p) {
  float v = gain.x * soft(drops, p), whole = open(p);
  return v + gain.y * whole * soft(name, p);
}
vec2 rise(sampler2D s, vec2 p) { return vec2(soft(s, p + vec2(1, 0)) - soft(s, p - vec2(1, 0)), soft(s, p + vec2(0, 1)) - soft(s, p - vec2(0, 1))) / 2.; }
void main() {
  vec2 p = vec2(gl_FragCoord.x, height - gl_FragCoord.y) / ratio, q = p, size = vec2(textureSize(drops, 0));
  float whole = open(q);
  if (gain.x * texture(drops, p / size).r + gain.y * whole * texture(name, q / size).r < .1) { to = vec4(0); return; }
  float v = field(p), e = 1. / ratio;
  vec2 slope = vec2(field(p + vec2(e, 0)) - field(p - vec2(e, 0)), field(p + vec2(0, e)) - field(p - vec2(0, e))) / 2.;
  float cover = clamp(.5 + (v - .5) / max(length(slope), .004), 0., 1.);
  vec3 n = normalize(vec3(-slope * ratio * bump - rise(waves, p / wide) * swell, 1)), l = vec3(light, .55);
  float shade = mix(1., .42 + 1.05 * max(0., dot(n, l)), wet);
  float mirror = dot(n, normalize(l + vec3(0, 0, 1)));
  float shine = min(1., pow(max(0., mirror - .9) * 10., 5.) * (1. - n.z) * 9. * wet) * .92;
  to = vec4(min(vec3(1), color * shade + shine * vec3(1, .86, .8)), 1) * cover;
}`;

/** Gives `null` where the browser cannot draw it. */
export function liquid(canvas) {
  const gl = canvas.getContext('webgl2', { antialias: false });
  // Many phones have only the second one, which may or may not be enough: `holds` finds out.
  if (!gl || !(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'))) return null;
  const program = (text) => {
    const p = gl.createProgram();
    for (const [kind, body] of [
      [gl.VERTEX_SHADER, SCREEN],
      [gl.FRAGMENT_SHADER, text],
    ]) {
      const s = gl.createShader(kind);
      gl.shaderSource(s, `#version 300 es\nprecision highp float;\n${body}`);
      gl.compileShader(s);
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    return p;
  };
  const [blur, waves, shine] = [BLUR, WAVES, SHINE].map(program);
  if (![blur, waves, shine].every((p) => gl.getProgramParameter(p, gl.LINK_STATUS))) return null;

  let made = [];
  const texture = (w, h, inner, outer, type) => {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, p, gl.LINEAR);
    for (const p of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, p, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, inner, w, h, 0, outer, type, null);
    made.push(() => gl.deleteTexture(t));
    return t;
  };
  const target = (w, h, inner, outer) => {
    const [t, f] = [texture(w, h, inner, outer, gl.HALF_FLOAT), gl.createFramebuffer()];
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    made.push(() => gl.deleteFramebuffer(f));
    return { t, f, w, h };
  };
  const holds = (inner, outer) => target(4, 4, inner, outer) && gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
  if (!holds(gl.R16F, gl.RED) || !holds(gl.RG16F, gl.RG)) return null;
  const draw = (p, to, values) => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, to?.f ?? null);
    gl.viewport(0, 0, to?.w ?? canvas.width, to?.h ?? canvas.height);
    gl.useProgram(p);
    let unit = 0;
    for (const [name, v] of Object.entries(values)) {
      const at = gl.getUniformLocation(p, name);
      if (Array.isArray(v)) gl[`uniform${Math.min(v.length, 4)}fv`](at, v);
      else if (typeof v === 'number') gl.uniform1f(at, v);
      else {
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, v);
        gl.uniform1i(at, unit++);
      }
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };

  const WIDE = 4;
  const paper = document.createElement('canvas');
  const g = paper.getContext('2d', { alpha: false });
  let sheet, half, layers, pool, fine, pushes;
  return {
    /** The picture gets `dpr` pixels for each CSS pixel, the field that it is made from `detail`. */
    size(w, h, dpr, detail) {
      for (const drop of made) drop();
      made = [];
      fine = detail;
      pushes = [];
      [canvas.width, canvas.height] = [Math.round(w * dpr), Math.round(h * dpr)];
      const [fw, fh] = [(paper.width = Math.round(w * fine)), (paper.height = Math.round(h * fine))];
      sheet = texture(fw, fh, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE);
      half = target(fw, fh, gl.R16F, gl.RED);
      layers = { drops: target(fw, fh, gl.R16F, gl.RED), name: target(fw, fh, gl.R16F, gl.RED) };
      pool = [0, 1].map(() => target(Math.ceil(w / WIDE), Math.ceil(h / WIDE), gl.RG16F, gl.RG));
    },
    /** Paints what `shapes` draws in white on a layer, blurred. */
    pour(layer, sigma, shapes) {
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.fillStyle = '#000';
      g.fillRect(0, 0, paper.width, paper.height);
      g.setTransform(fine, 0, 0, fine, 0, 0);
      g.fillStyle = '#fff';
      shapes(g);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, sheet);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, paper);
      draw(blur, half, { from: sheet, along: [1, 0], sigma: Math.max(0.3, sigma * fine) });
      draw(blur, layers[layer], { from: half.t, along: [0, 1], sigma: Math.max(0.3, sigma * fine) });
    },
    push: (x, y, r, much) => pushes.push([x / WIDE, y / WIDE, r / WIDE, much]),
    /** Moves the waves by one step and paints everything. `thick` is the blur in CSS pixels that the edges were made with, `hits` start with the last one. */
    shine({ thick, hits, ...values }) {
      for (let i = 0; i < 2; i++) {
        draw(waves, pool[1], { before: pool[0].t, push: pushes.shift() ?? [0, 0, 1, 0], calm: 0.975 });
        pool.reverse();
      }
      draw(shine, null, {
        drops: layers.drops.t,
        name: layers.name.t,
        waves: pool[0].t,
        wide: fine * WIDE,
        ratio: canvas.width / paper.width,
        height: canvas.height,
        bump: thick * fine * 2.1,
        hits: Array.from({ length: HITS }, (_, i) => hits[i] ?? [0, 0, 0, 0]).flatMap(([x, y, since, size]) => [x * fine, y * fine, since, size * fine]),
        ...values,
      });
    },
  };
}
