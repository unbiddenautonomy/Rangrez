// Nebula dice skin: coloured gas flowing inside every die.
// One small WebGL canvas renders each die's own patch of an endless gas field (a thick slow body,
// quicker thin wisps, dark dust lanes and a few faint stars) and copies it into a canvas inside the
// die; CSS tints it with the die's colour. Dice in the pool and in your own window flow; dice in
// small preview windows are drawn once. Reduced-motion users get still dice.
(() => {
  const SKIN = 'nebula', SIZE = 112, SPEED = 0.7, FPS = 30;
  const FS = `precision highp float;
uniform vec2 off; uniform float t; uniform vec2 res;
float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
float fbm(vec2 p){ float v = 0.0, a = .5; mat2 m = mat2(1.6, 1.2, -1.2, 1.6);
  for (int i = 0; i < 5; i++) { v += a*n(p); p = m*p; a *= .5; } return v; }
void main(){
  vec2 uv = gl_FragCoord.xy / res; vec2 p = uv*0.95 + off;
  vec2 q = vec2(fbm(p + vec2(0.0, .035*t)), fbm(p + vec2(5.2, 1.3) - .03*t));
  vec2 r = vec2(fbm(p + 3.2*q + vec2(1.7, 9.2) + .06*t), fbm(p + 3.2*q + vec2(8.3, 2.8) - .05*t));
  float body = fbm(p + 3.0*r);
  float w = 1.0 - abs(2.0*fbm(p*2.3 + 2.4*r + vec2(.14*t, -.09*t)) - 1.0); w = pow(w, 7.0);
  float dust = smoothstep(.55, .8, fbm(p*1.4 + 1.5*q - .02*t));
  float v = .16 + .78*smoothstep(.3, .9, body) + .45*w - .3*dust;
  vec2 g = floor(gl_FragCoord.xy * (96.0 / res.x) / 3.0 + off*40.0); float s = h(g);
  v += step(.992, s) * (.5 + .5*sin(t*2.0 + s*90.0)) * .6;
  gl_FragColor = vec4(vec3(clamp(v, 0.0, 1.0)), 1.0);
}`;

  const gc = document.createElement('canvas'); gc.width = gc.height = SIZE;
  const gl = gc.getContext('webgl', { preserveDrawingBuffer: true, antialias: false });
  if (!gl) return; // no WebGL: nebula dice fall back to plain coloured faces
  const shader = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
  const prog = gl.createProgram();
  gl.attachShader(prog, shader(gl.VERTEX_SHADER, 'attribute vec2 a; void main(){ gl_Position = vec4(a, 0, 1); }'));
  gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return;
  gl.useProgram(prog);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const U = { off: gl.getUniformLocation(prog, 'off'), t: gl.getUniformLocation(prog, 't'), res: gl.getUniformLocation(prog, 'res') };
  gl.uniform2f(U.res, SIZE, SIZE); gl.viewport(0, 0, SIZE, SIZE);

  const SEL = '.die:not(.d-X):not(.d-O):not(.broken)';
  const items = new Map(); // die element -> { ctx, off, live }
  const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const on = () => document.body.dataset.skin === SKIN;
  const hash = (s) => { let x = 2166136261; for (const c of s) x = Math.imul(x ^ c.charCodeAt(0), 16777619); return (x >>> 0) / 4294967296; };
  // A stable patch per die, so the gas carries on smoothly when the page re-renders.
  const seed = (el) => {
    const cell = el.closest('.cell');
    const where = el.dataset.die ? 'd' + el.dataset.die : cell ? 'c' + [...cell.parentNode.children].indexOf(cell) : 'x' + [...el.parentNode.children].indexOf(el);
    const k = where + el.className.match(/d-\w/)?.[0];
    return [hash(k) * 60, hash(k + '~') * 60];
  };
  const isLive = (el) => !!el.closest('.pool, .window:not(.small)') && !el.closest('.small, .gcard, .pchoice, .opps, .others');
  const draw = (it, t) => {
    gl.uniform2f(U.off, it.off[0], it.off[1]); gl.uniform1f(U.t, 40 + t * SPEED);
    gl.drawArrays(gl.TRIANGLES, 0, 3); it.ctx.drawImage(gc, 0, 0);
  };
  const now = () => performance.now() / 1000;

  const scan = () => {
    if (!on()) return;
    document.querySelectorAll(SEL).forEach((el) => {
      if (items.has(el)) return;
      const c = document.createElement('canvas'); c.width = c.height = SIZE; c.className = 'nebula'; c.setAttribute('aria-hidden', 'true');
      el.prepend(c);
      const it = { ctx: c.getContext('2d'), off: seed(el), live: isLive(el) };
      items.set(el, it); draw(it, now());
    });
  };
  let queued = false;
  const queue = () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; scan(); }); } };
  new MutationObserver(queue).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-skin'] });
  scan();

  let last = 0;
  const tick = (ms) => {
    requestAnimationFrame(tick);
    if (ms - last < 1000 / FPS) return; last = ms;
    for (const el of items.keys()) if (!el.isConnected) items.delete(el);
    if (!on() || still()) return;
    const t = ms / 1000;
    items.forEach((it) => it.live && draw(it, t));
  };
  requestAnimationFrame(tick);
})();
