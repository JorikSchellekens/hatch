// Hatch's glass in SkSL: up to four pieces that flow into each other, over copies of the picture
// behind that were blurred once (copies.ts). Units are dp, y down. Two programs share the shapes:
// FROST is the look Hatch uses (design/next/glass/frost); LENS draws the two others (optic, clear).
// What differs within a program is numbers only (materials.ts). Pure text, so a test can compile it.
//
// At rest they draw only the glass and its shadow and leave the rest see-through. As `focus` rises
// they also draw the picture behind, out of focus, over the live home screen.
const SHAPES = `
uniform shader S0; uniform shader S1; uniform shader S2; uniform shader S3; uniform shader S4;
uniform float2 S;        // screen
uniform float dpr;
uniform float shift;     // how far the wallpaper has moved sideways since the copies were made
uniform float4 B[4];     // pieces: centre, half size. 0 field, 1 results, 2 button, 3 a new thing
uniform float4 Q[4];     // corner radius, corner power, thickness, brightness of its own
uniform float3 K;        // how far 1, 2 and 3 reach for what is before them
uniform float focus;     // 0 home, 1 open
uniform float light;     // 0 dark theme, 1 light theme
uniform float tint;      // smoke or milk, measured from the picture (copies.ts)
uniform float3 touch;    // finger, strength
uniform float4 sel; uniform float2 selR;  // chosen row: centre, half size; radius, alpha

float sd(float2 p, float4 b, float4 q) {
  float2 e = abs(p - b.xy) - b.zw + q.x; float2 m = max(e, 0.0);
  float l = q.y < 2.05 ? length(m) : pow(pow(m.x, q.y) + pow(m.y, q.y), 1.0 / q.y);
  return min(max(e.x, e.y), 0.0) + l - q.x;
}
float2 join(float a, float b, float k) {
  if (k < 0.01) return a < b ? float2(a, 0.0) : float2(b, 1.0);
  float h = clamp(0.5 + 0.5 * (a - b) / k, 0.0, 1.0);
  return float2(mix(a, b, h) - k * h * (1.0 - h), h);
}
// distance, thickness, own brightness, share of the new thing
float4 map(float2 p) {
  float2 a = join(sd(p, B[0], Q[0]), sd(p, B[1], Q[1]), K.x);
  float2 b = join(a.x, sd(p, B[2], Q[2]), K.y);
  float nw = sd(p, B[3], Q[3]);
  float2 c = nw < 0.0 ? float2(nw, 1.0) : join(b.x, nw, K.z);
  float th = mix(mix(mix(Q[0].z, Q[1].z, a.y), Q[2].z, b.y), Q[3].z, c.y);
  return float4(c.x, th, mix(Q[2].w * b.y, Q[3].w, c.y), c.y);
}
float lum(float3 c) { return dot(c, float3(0.2126, 0.7152, 0.0722)); }
float sq(float x) { return x * x; }
`;

export const FROST = `${SHAPES}uniform float3 lamp;     // the wallpaper's strongest colour, linear
uniform float3 deep;     // what the glass is tinted with, linear
uniform float2 run;      // light along the lower edge while Hatch works: x, strength
uniform float4 lens;     // edge band at rest and open, bend at rest and open
uniform float4 look;     // share of the nearer blur, saturation, how much thinner the tint is at the edge, satin
uniform float4 body;     // hairline width, light held inside the edge, rim, shadow
uniform float4 shine;    // finger light, rim answers the finger, light that leaks out, tooth
// S0 sharp, S1 2 dp, S2 8 dp, S3 30 dp, S4 the wallpaper alone at 8 dp. Light adds up in linear.
float2 at(float2 p) { return float2(p.x - shift, clamp(p.y, 0.5, S.y - 0.5)); }
float3 toL(float3 c) { return mix(c / 12.92, pow((c + 0.055) / 1.055, float3(2.4)), step(0.04045, c)); }
float3 toS(float3 c) { c = clamp(c, 0.0, 1.0); return mix(c * 12.92, 1.055 * pow(c, float3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
float3 sat(float3 c, float s) { return max(mix(float3(lum(c)), c, s), 0.0); }
float hash(float2 p) { float3 q = fract(p.xyx * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
// light from the upper left; the far edge catches a little of it from inside
float rimLight(float2 g) { float a = dot(g, float2(-0.5, -0.866)); return 0.20 + 0.80 * pow(max(a, 0.0), 1.7) + 0.42 * pow(max(-a, 0.0), 2.2); }
float lights(float2 p) {
  float2 a = p - touch.xy; float2 q = (p - float2(run.x, B[0].y + B[0].w * 0.95)) / float2(54.0, B[0].w * 0.86);
  return touch.z * exp(-dot(a, a) / 5408.0) + run.y * exp(-0.5 * dot(q, q));
}

half4 main(float2 p) {
  float4 m = map(p); float d = m.x; float night = 1.0 - light;
  float show = smoothstep(0.0, 0.10, focus);
  float reach = mix(40.0, 66.0, focus);
  if (d > reach && show <= 0.0) return half4(0.0);
  float3 bg = float3(0.0);
  if (show > 0.0) {
    float2 u = at(S * 0.5 + (p - S * 0.5) * (1.0 - 0.035 * focus));
    float3 c = mix(toL(S0.eval(u).rgb), toL(S1.eval(u).rgb), smoothstep(0.0, 0.35, focus));
    c = mix(c, toL(S2.eval(u).rgb), smoothstep(0.35, 1.0, focus));
    // icons behind step back, those higher up altogether
    c = mix(c, toL(S4.eval(u).rgb), smoothstep(0.35, 1.0, focus) * (1.0 - 0.5 * smoothstep(170.0, 360.0, p.y)));
    bg = mix(c, light > 0.5 ? mix(sat(c, 1.12) * 1.06, float3(1.0), 0.05) : c * float3(0.50, 0.50, 0.53), focus);
  }
  float shade = 0.0; float3 leak = float3(0.0); float3 g = float3(0.0); float cover = 0.0;
  if (d < reach) {
    float th = m.y;
    // two shadows: one wide and low, one tight that grounds the edge
    float wide = 1.0 - smoothstep(mix(-20.0, -34.0, focus), mix(28.0 + 6.0 * th, 46.0, focus), map(p - float2(0.0, mix(8.0 + 3.0 * th, 16.0, focus))).x);
    float tight = 1.0 - smoothstep(-1.0, 3.5, map(p - float2(0.0, 1.0)).x);
    shade = min(wide * wide * mix(body.w, body.w * 0.65, light) + tight * 0.11, 0.95);
    float L = lights(p);
    leak = lamp * L * shine.z * exp(-max(d, 0.0) / 16.0) * (1.0 - focus);
    cover = clamp(0.5 - d * dpr, 0.0, 1.0);
    if (cover > 0.0) {
      float2 e = float2(0.6, 0.0);
      float2 n = float2(map(p + e.xy).x - map(p - e.xy).x, map(p + e.yx).x - map(p - e.yx).x); n /= max(length(n), 1e-4);
      // the edge band bends inward; its picture is less frosted, which is what makes it look thick
      float t = clamp(1.0 + d / mix(lens.x, lens.y, focus), 0.0, 1.0); float edge = t * t * t;
      float2 u = at(p - n * mix(t * t * (lens.z + 12.0 * (th - 1.0)), edge * lens.w, focus));
      float3 far = toL(S3.eval(u).rgb);
      float3 near = mix(toL(S2.eval(u).rgb), toL(S1.eval(u).rgb), 0.75 * t * t * (1.0 - focus));
      float3 c = sat(mix(far, near, look.x + 0.68 * edge), look.y);
      c = mix(c, deep, tint * (1.0 - look.z * edge));
      float high = 1.0 - clamp((p.y - B[0].y + B[0].w) / (2.0 * B[0].w), 0.0, 1.0);
      c *= 1.0 + mix(look.w, look.w * 0.31, light) * high;             // satin: a little more light high up
      c += (hash(p * dpr) - 0.5) * shine.w * (lum(c) + 0.05);          // tooth of the frost
      c += (sat(near, 1.2) * 0.03 + 0.006) * night;
      float inner = 1.0 - 0.35 * edge;
      c = mix(c, lamp, clamp(L * shine.x * mix(1.0, 2.0, light), 0.0, 0.85) * inner);
      // white words stand on this: finger light may not lift dark glass past about 5:1
      if (light < 0.5) { float y = lum(c); c *= mix(1.0, (0.10 + 0.062 * (1.0 - exp(-(y - 0.10) / 0.062))) / max(y, 1e-4), step(0.10, y) * inner * (1.0 - smoothstep(0.0, 0.6, run.y))); }
      c += lamp * L * L * 0.04;
      if (selR.y > 0.003) {                                            // the first answer, lit
        float k = sd(p, sel, float4(selR.x, 2.4, 0.0, 0.0)); float a = clamp(0.5 - k * dpr, 0.0, 1.0) * selR.y;
        c = mix(c, light > 0.5 ? mix(c, float3(1.0), 0.62) : c * 1.15 + lamp * 0.075 + 0.012, a);
        c += (1.0 - smoothstep(0.0, 1.0, -k)) * a * mix(0.07, 0.25, light) * rimLight(normalize(p - sel.xy + 1e-4));
      }
      c = mix(c, mix(float3(0.93), float3(0.008), light), m.z);        // a button lit from inside
      float rl = rimLight(n);
      float hair = 1.0 - smoothstep(0.0, body.x, -d); float glow = exp(d / body.y) * (1.0 - hair);
      float3 rc = mix(float3(1.0), sat(near, 1.8) / max(lum(near), 0.08) * 0.6, 0.28);
      c += rc * (hair * rl * mix(body.z, body.z * 1.7, light) + glow * rl * mix(0.085, 0.18, light)) * th * (1.0 - m.z);
      c += mix(float3(1.0), lamp, 0.55) * (hair * 1.1 + glow * 0.34) * min(L * shine.y, 1.35) * (0.55 + 0.45 * rl);
      g = toS(c / (1.0 + max(max(max(c.r, c.g), c.b) - 0.8, 0.0) * 0.8));
    }
  }
  // the live screen adds up in sRGB, so the shadow there is the same shade put another way
  float dark = 1.0 - pow(1.0 - shade, 0.4545);
  float4 outside = mix(float4(min(toS(leak) * 0.35, float3(dark)), dark), float4(toS(bg * (1.0 - shade) + leak), 1.0), show);
  float4 o = mix(outside, float4(g, 1.0), cover);
  o.rgb += (hash(p * dpr + 7.0) + hash(p * dpr + 31.0) - 1.0) / 255.0 * o.a;
  return half4(clamp(o.rgb, 0.0, o.a), o.a);
}
`;

export const LENS = `${SHAPES}uniform float glint;     // where the window light sits
uniform float4 lens;     // chamfer bend, dome bend, round bend, clear middle
uniform float4 look;     // blur at rest, blur open, fringe, edge clears
uniform float4 body;     // smoke, pull, magnify x, magnify y
uniform float4 shine;    // window width, coating, mirror, sheen
// The picture behind at blur level l: 0 sharp, .5 1.5 dp, 1 4 dp, 2 13 dp, 3 38 dp.
float3 scene(float2 p, float l) {
  float2 u = float2(p.x - shift, clamp(p.y, 0.5, S.y - 0.5));
  if (l < 0.5) return mix(S0.eval(u).rgb, S1.eval(u).rgb, max(l, 0.0) * 2.0);
  if (l < 1.0) return mix(S1.eval(u).rgb, S2.eval(u).rgb, l * 2.0 - 1.0);
  if (l < 2.0) return mix(S2.eval(u).rgb, S3.eval(u).rgb, l - 1.0);
  return mix(S3.eval(u).rgb, S4.eval(u).rgb, min(l - 2.0, 1.0));
}
float hair(float d, float c, float w) { float px = 1.0 / dpr; return clamp((w * 0.5 + px * 0.5 - abs(d - c)) / px, 0.0, 1.0) * min(1.0, w * dpr); }

half4 main(float2 p) {
  float4 m = map(p); float d = m.x;
  float show = smoothstep(0.0, 0.10, focus);       // the out of focus picture comes in over the live one
  if (d > 34.0 && show <= 0.0) return half4(0.0);
  float dimK = mix(1.0, mix(0.74, 0.97, light), focus);
  float back = focus * 2.15;
  float3 bg = float3(0.0);
  if (show > 0.0) bg = scene(S * 0.5 + (p - S * 0.5) / (1.0 + 0.035 * focus), back) * dimK;
  float shade = 0.0; float3 gather = float3(0.0); float3 g = float3(0.0); float cover = 0.0;
  if (d < 34.0) {
    // shadow: a tight contact line and a wide soft one, cast down
    float ds = max(map(p - float2(0.0, 7.0)).x + 3.0, 0.0);
    shade = (0.10 + 0.10 * (1.0 - light)) * exp(-max(d, 0.0) / 2.2) + (0.20 - 0.07 * light) * exp(-ds * ds / 260.0);
    float2 e = float2(0.6, 0.0);
    float2 n = float2(map(p + e.xy).x - map(p - e.xy).x, map(p + e.yx).x - map(p - e.yx).x); n /= max(length(n), 1e-4);
    // light the glass gathers and throws just below its lower edge
    if (d > 0.0) gather = scene(p - n * 14.0, 2.6) * 0.13 * sq(max(n.y, 0.0)) * exp(-sq((d - 3.2) / 3.0)) * mix(1.0, 0.5, light);
    cover = clamp(0.5 - d * dpr, 0.0, 1.0);
    if (cover > 0.0) {
      float s = max(-d, 0.0); float th = m.y; float rest = 1.0 - smoothstep(0.0, 0.3, focus);
      // the profile: a polished chamfer, a dome that flattens out, and a round shoulder
      float ch = 1.0 - smoothstep(0.0, 2.6, s); float t = clamp(s / (16.0 + 6.0 * th), 0.0, 1.0); float dome = (1.0 - t) * (1.0 - t) * (1.0 - t);
      float ix = 1.0 - clamp(s / min(20.0, B[0].w * 0.62), 0.0, 1.0);
      float bend = (lens.x * ch * ch + lens.y * dome + lens.z * (1.0 - sqrt(max(1.0 - ix * ix, 0.0)))) * th;
      // smoke only where words are: the middle of the resting field stays clear, so the lens is seen
      float D = 1.0 - mix(0.52, 0.36, light) * lens.w * rest * smoothstep(140.0, 262.0, p.x) * (1.0 - smoothstep(288.0, 362.0, p.x));
      float2 r = p - n * bend; r = mix(r, B[0].xy + (r - B[0].xy) * (1.0 - body.zw), rest);
      float2 v = p - touch.xy; float press = touch.z * exp(-dot(v, v) / 2600.0);
      r -= v * press * 0.42;                       // it gives under the finger
      float lv = mix(look.x, look.y, focus) * D * (1.0 - 0.6 * touch.z * exp(-dot(v, v) / 9000.0));
      lv = max(lv - look.w * (dome + ch) * (1.0 - min(rest * (1.0 - D) * 1.9, 1.0)), back * 0.92);
      float disp = look.z * (dome + ch) * bend;
      if (disp > 0.02) g = float3(scene(r + n * disp, lv).r, scene(r, lv).g, scene(r - n * disp, lv).b);
      else g = scene(r, lv);
      g *= dimK;
      float L = lum(g); g = max(mix(float3(L), g, mix(1.06, 1.15, light)), 0.0);
      // body: smoke or milk (optic), or only the light pulled as far as words need (clear)
      float tn = tint * D; float fill = 1.0 - mix(0.42, 0.30, light) * dome - mix(0.50, 0.36, light) * ch;
      float3 dk = g * (1.0 - tn * fill) * (1.0 + 0.16 * (1.0 - D)) + float3(0.030, 0.033, 0.038) * fill;
      float3 lt = mix(g, float3(0.975, 0.98, 0.99), tn * fill) + 0.02;
      float3 pd = mix(g * mix(1.0, 0.30 / max(L, 0.30), 0.86), float3(0.07, 0.075, 0.085), 0.13);
      float3 pl = mix(g + max(0.68 - L, 0.0) * 0.86, float3(1.0), 0.16);
      g = mix(g, mix(dk, lt, light), body.x);
      g = mix(g, mix(pd, pl, light), body.y * tint);
      // coating: one soft window, sage on one side and amber on the other, moves with you
      float u = p.x * 0.86 + p.y * 0.5 - glint - S.y * 0.43;
      float3 coat = mix(float3(0.62, 0.80, 0.74), float3(0.92, 0.80, 0.64), smoothstep(-50.0, 60.0, u));
      g += coat * (exp(-sq(u / 58.0)) * 0.050 + exp(-sq((u - 86.0) / 20.0)) * 0.030) * (1.0 - 0.35 * light) * shine.y;
      g += (1.0 - light) * 0.020 * (1.0 - smoothstep(0.0, 1.0, s / 26.0)) * max(-n.y, 0.0);
      g += press * mix(0.15, 0.16, light);
      if (selR.y > 0.003) {                        // chosen row: a second, thinner lens
        float k = sd(p, sel, float4(selR.x, 2.4, 0.0, 0.0));
        g = mix(g, mix(g + 0.062, g * 0.948, light), clamp(0.5 - k * dpr, 0.0, 1.0) * selR.y);
        g += mix(0.10, 0.0, light) * hair(k, -0.25, 0.5) * selR.y * (0.35 + 0.65 * clamp(1.0 - (p.y - sel.y + sel.w) / (sel.w * 1.2), 0.0, 1.0));
      }
      // the button: the same glass, lit from inside
      float3 own = mix(float3(0.965, 0.97, 0.98), float3(0.075, 0.08, 0.09), light);
      own += sq(1.0 - smoothstep(0.0, 9.0, s)) * mix(-0.075, 0.16, light) * (0.5 + 0.5 * mix(n.y, -n.y, light));
      g = mix(g, own, m.z);
      // polished edge. Two lights: the window above left, its bounce below right
      float win = exp(-sq((p.x - glint * 0.62 - 60.0) / shine.x)); float bounce = exp(-sq((p.x - S.x + glint * 0.42 + 20.0) / (shine.x * 0.85)));
      float up = max(dot(n, normalize(float2(-0.35, -1.0))), 0.0); float dn = max(dot(n, normalize(float2(0.35, 1.0))), 0.0);
      float near = touch.z * exp(-dot(v, v) / 3600.0);
      float3 amb = scene(p + n * 9.0, 2.4) * dimK; float al = max(lum(amb), 0.04);
      float3 rc = mix(float3(1.0), min(amb / al, float3(2.2)), 0.34);     // the edge carries the colour next to it
      g = mix(g, amb * 1.08 + 0.04, shine.z * ch * ch);
      g += rc * exp(-s / 4.2) * (up * up * 0.20 + dn * dn * 0.13) * shine.w;
      float e1 = 0.16 + up * up * (0.26 + 0.74 * win) + dn * dn * (0.14 + 0.52 * bounce) + near * 0.8;
      float str = mix(0.52 + 0.42 * smoothstep(0.0, 0.5, al), 1.0, light);
      g = mix(g, min(rc, float3(1.25)), clamp(hair(s, 0.42, 0.84) * e1 * str, 0.0, 1.0) * (1.0 - 0.75 * m.z));
      float e2 = dn * dn * (0.02 + 0.62 * win * win) + up * up * 0.55 * bounce * bounce + near * 0.25;
      g = mix(g, rc, clamp(hair(s, 2.7, 0.5) * e2 * 0.55, 0.0, 1.0) * (1.0 - m.z));
      g *= 1.0 - mix(0.16, 0.05, light) * ch * (1.0 - hair(s, 0.42, 0.84)) * (1.0 - m.z);
    }
  }
  // a dark hairline outside keeps the edge exact on bright pictures
  float line = d < 34.0 ? mix(0.26, 0.13, light) * clamp(1.0 - abs(d - 0.45) * dpr * 0.8, 0.0, 1.0) : 0.0;
  float dark = 1.0 - (1.0 - shade) * (1.0 - line);
  float4 outside = mix(float4(min(gather, float3(dark)), dark), float4(bg * (1.0 - dark) + gather, 1.0), show);
  float4 o = mix(outside, float4(g * (1.0 - line), 1.0), cover);
  float z = fract(52.9829189 * fract(dot(p * dpr, float2(0.06711056, 0.00583715))));
  o.rgb += (z - 0.5) / 255.0 * o.a;
  return half4(clamp(o.rgb, 0.0, o.a), o.a);
}
`;
