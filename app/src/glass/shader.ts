// Hatch's glass in SkSL (the look: design/next/glass/frost, the sheet: design/next/glass/hatch): one
// sheet, a drop that leaves it, and a small glass above both (a letter, a menu), over copies of the
// picture behind that were blurred once (copies.ts). Units are dp, y down. What is taste is numbers
// only (materials.ts). Pure text, so a test can compile it.
//
// At rest it draws only the glass and its shadow and leaves the rest see-through. As `focus` rises
// it also draws the picture behind, out of focus, over the live home screen.
export const FROST = `
uniform shader S0; uniform shader S1; uniform shader S2; uniform shader S3; uniform shader S4; uniform shader S5;
uniform float2 S;        // screen
uniform float dpr;
uniform float shift;     // how far the wallpaper has moved sideways since the copies were made
uniform float4 A;        // the sheet: centre, half size
uniform float3 Aq;       // corner radius, corner power, thickness
uniform float4 D;        // a drop: centre, radius, how far the sheet reaches for it (0 radius: none)
uniform float4 M;        // the small glass: centre, half size
uniform float3 Mq;       // corner radius, corner power, strength (0: none)
uniform float focus;     // 0 home, 1 open
uniform float full;      // 1: home's icons are gone from the glass, so sixty names stand on a calm ground
uniform float bare;      // 1: home is not where it was when it was copied: the wallpaper alone
uniform float light;     // 0 dark glass, 1 light glass
uniform float2 tint;     // smoke or milk in the sheet and in the small glass, measured from the picture
uniform float4 touch;    // finger or caret, strength, radius
uniform float4 sel; uniform float2 selR;  // the lit answer: centre, half size; radius, strength
uniform float3 lamp;     // the wallpaper's strongest colour, linear
uniform float3 deep;     // what the glass is tinted with, linear
uniform float2 run;      // light along the lower edge while Hatch works: x, strength
uniform float4 lens;     // edge band at rest and open, bend at rest and open
uniform float4 look;     // share of the nearer blur, saturation, how much thinner the tint is at the edge, satin
uniform float4 body;     // hairline width, light held inside the edge, rim, shadow
uniform float4 shine;    // finger light, rim answers the finger, light that leaks out, tooth
// S0 sharp, S1 2 dp, S2 8 dp, S3 30 dp; the wallpaper alone: S4 8 dp, S5 30 dp. Light adds up in linear.
float sd(float2 p, float4 b, float2 q) {
  float2 e = abs(p - b.xy) - b.zw + q.x; float2 m = max(e, 0.0);
  float l = q.y < 2.05 ? length(m) : pow(pow(m.x, q.y) + pow(m.y, q.y), 1.0 / q.y);
  return min(max(e.x, e.y), 0.0) + l - q.x;
}
float map(float2 p) {
  float a = sd(p, A, Aq.xy);
  if (D.z < 0.5) return a;
  float b = length(p - D.xy) - D.z; float k = max(D.w, 0.6); float h = max(k - abs(a - b), 0.0) / k;
  return min(a, b) - h * h * k * 0.25;
}
float lum(float3 c) { return dot(c, float3(0.2126, 0.7152, 0.0722)); }
float2 at(float2 p) { return float2(p.x - shift, clamp(p.y, 0.5, S.y - 0.5)); }
float3 toL(float3 c) { return mix(c / 12.92, pow((c + 0.055) / 1.055, float3(2.4)), step(0.04045, c)); }
float3 toS(float3 c) { c = clamp(c, 0.0, 1.0); return mix(c * 12.92, 1.055 * pow(c, float3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
float3 sat(float3 c, float s) { return max(mix(float3(lum(c)), c, s), 0.0); }
float hash(float2 p) { float3 q = fract(p.xyx * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
// light from the upper left; the far edge catches a little of it from inside
float rimLight(float2 g) { float a = dot(g, float2(-0.5, -0.866)); return 0.20 + 0.80 * pow(max(a, 0.0), 1.7) + 0.42 * pow(max(-a, 0.0), 2.2); }
float lights(float2 p) {
  float2 a = p - touch.xy; float2 q = (p - float2(run.x, A.y + A.w * 0.95)) / float2(54.0, A.w * 0.86);
  return touch.z * exp(-0.5 * dot(a, a) / max(touch.w * touch.w, 1.0)) + run.y * exp(-0.5 * dot(q, q));
}

// The material at p, d inside an edge that faces n: what is behind it far and near, tinted and lit.
float3 frost(float2 p, float d, float2 n, float3 far, float3 near, float bez, float k, float th, float high, float rim, float chosen) {
  float night = 1.0 - light;
  float t = clamp(1.0 + d / bez, 0.0, 1.0); float edge = t * t * t;
  float3 c = sat(mix(far, near, look.x + 0.68 * edge), look.y);
  c = mix(c, deep, k * (1.0 - look.z * edge));
  c *= 1.0 + mix(look.w, look.w * 0.31, light) * high;             // satin: a little more light high up
  c += (hash(p * dpr) - 0.5) * shine.w * (lum(c) + 0.05);          // tooth of the frost
  c += (sat(near, 1.2) * 0.03 + 0.006) * night;
  float inner = 1.0 - 0.35 * edge; float L = lights(p);
  c = mix(c, lamp, clamp(L * shine.x * mix(1.0, 2.0, light), 0.0, 0.85) * inner);
  // white words stand on this: finger light may not lift dark glass past about 5:1
  if (light < 0.5) { float y = lum(c); c *= mix(1.0, (0.10 + 0.062 * (1.0 - exp(-(y - 0.10) / 0.062))) / max(y, 1e-4), step(0.10, y) * inner * (1.0 - smoothstep(0.0, 0.6, run.y))); }
  c += lamp * L * L * 0.04;
  float rl = rimLight(n);
  if (chosen > 0.003) {
    float q = sd(p, sel, float2(selR.x, 2.4)); float a = clamp(0.5 - q * dpr, 0.0, 1.0) * chosen;
    c = mix(c, light > 0.5 ? mix(c, float3(1.0), 0.62) : c * 1.15 + lamp * 0.075 + 0.012, a);
    c += (1.0 - smoothstep(0.0, 1.0, -q)) * a * mix(0.07, 0.25, light) * rimLight(normalize(p - sel.xy + 1e-4));
  }
  float hair = 1.0 - smoothstep(0.0, body.x, -d); float glow = exp(d / body.y) * (1.0 - hair);
  float3 rc = mix(float3(1.0), sat(near, 1.8) / max(lum(near), 0.08) * 0.6, 0.28);
  c += rc * (hair * rl * mix(body.z, body.z * 1.7, light) * rim + glow * rl * mix(0.085, 0.18, light)) * th;
  c += mix(float3(1.0), lamp, 0.55) * (hair * 1.1 + glow * 0.34) * min(L * shine.y, 1.35) * (0.55 + 0.45 * rl);
  return c;
}
float3 soft(float3 c) { return c / (1.0 + max(max(max(c.r, c.g), c.b) - 0.8, 0.0) * 0.8); }

half4 main(float2 p) {
  float d = map(p); float dark = mix(body.w, body.w * 0.65, light);
  float show = smoothstep(0.0, 0.10, focus);
  float reach = mix(40.0, 66.0, focus);
  if (d > reach && show <= 0.0) return half4(0.0);
  float3 bg = float3(0.0);
  float2 mid = S * float2(0.5, 0.52);
  if (show > 0.0 && d > -1.0) {
    float2 u = at(mid + (p - mid) * (1.0 + 0.075 * focus));         // home steps back
    float far = smoothstep(0.35, 1.0, focus);
    float3 c = focus < 0.35 ? mix(toL(S0.eval(u).rgb), toL(S1.eval(u).rgb), focus / 0.35) : mix(toL(S1.eval(u).rgb), toL(S2.eval(u).rgb), far);
    // icons behind step back, those higher up altogether
    if (far > 0.0) c = mix(c, toL(S4.eval(u).rgb), far * (1.0 - 0.5 * smoothstep(170.0, 360.0, p.y)));
    if (bare > 0.0) c = mix(c, toL(S4.eval(u).rgb), bare);
    bg = mix(c, light > 0.5 ? mix(sat(c, 1.12) * 1.06, float3(1.0), 0.05) : c * float3(0.50, 0.50, 0.53), focus);
  }
  float shade = 0.0; float3 leak = float3(0.0); float3 g = float3(0.0); float cover = 0.0;
  if (d < reach) {
    float th = Aq.z;
    // two shadows: one wide and low, one tight that grounds the edge
    if (d > -1.0) {
      float wide = 1.0 - smoothstep(mix(-20.0, -34.0, focus), mix(28.0 + 6.0 * th, 46.0, focus), map(p - float2(0.0, mix(8.0 + 3.0 * th, 16.0, focus))));
      float tight = 1.0 - smoothstep(-1.0, 3.5, map(p - float2(0.0, 1.0)));
      shade = min(wide * wide * dark + tight * 0.11, 0.95);
      leak = lamp * lights(p) * shine.z * exp(-max(d, 0.0) / 16.0) * (1.0 - focus);
    }
    cover = clamp(0.5 - d * dpr, 0.0, 1.0);
    if (cover > 0.0) {
      float2 e = float2(0.6, 0.0);
      float2 n = float2(map(p + e.xy) - map(p - e.xy), map(p + e.yx) - map(p - e.yx)); n /= max(length(n), 1e-4);
      // the edge band bends inward; its picture is less frosted, which is what makes it look thick
      float bez = mix(lens.x, lens.y, focus); float t = clamp(1.0 + d / bez, 0.0, 1.0);
      float2 u = at(p - n * mix(t * t * (lens.z + 12.0 * (th - 1.0)), t * t * t * lens.w, focus));
      float calm = max(full, bare);
      float3 far = calm < 1.0 ? toL(S3.eval(u).rgb) : float3(0.0); if (calm > 0.0) far = mix(far, toL(S5.eval(u).rgb), calm);
      float3 near = calm < 1.0 ? toL(S2.eval(u).rgb) : float3(0.0); if (calm > 0.0) near = mix(near, toL(S4.eval(u).rgb), calm);
      if (focus < 1.0) near = mix(near, toL(S1.eval(u).rgb), 0.75 * t * t * (1.0 - focus) * (1.0 - bare));
      float high = 1.0 - clamp((p.y - A.y + A.w) / (2.0 * A.w), 0.0, 1.0);
      g = frost(p, d, n, far, near, bez, tint.x, th, high, 1.0, selR.y);
    }
  }
  if (Mq.z > 0.003) {                                                 // the small glass, over all of it
    float q = sd(p, M, Mq.xy);
    if (q < 40.0) {
      float ws = 1.0 - smoothstep(-26.0, 38.0, sd(p - float2(0.0, 13.0), M, Mq.xy));
      float over = (ws * ws * dark * 1.05 + (1.0 - smoothstep(-1.0, 4.0, sd(p - float2(0.0, 1.0), M, Mq.xy))) * 0.10) * Mq.z;
      g *= 1.0 - over; shade = 1.0 - (1.0 - shade) * (1.0 - over);
      float a = clamp(0.5 - q * dpr, 0.0, 1.0) * Mq.z;
      if (a > 0.0) {
        float2 e = float2(0.6, 0.0);
        float2 n = float2(sd(p + e.xy, M, Mq.xy) - sd(p - e.xy, M, Mq.xy), sd(p + e.yx, M, Mq.xy) - sd(p - e.yx, M, Mq.xy)); n /= max(length(n), 1e-4);
        float t = clamp(1.0 + q / 16.0, 0.0, 1.0); float2 u = at(p - n * t * t * t * 26.0);
        float3 m = frost(p, q, n, toL(S3.eval(u).rgb), toL(S2.eval(u).rgb), 16.0, tint.y, 1.0, 1.0 - clamp((p.y - M.y + M.w) / (2.0 * M.w), 0.0, 1.0), 1.1, 0.0);
        m += (1.0 - light) * (0.016 + lamp * 0.012);
        // where it stands over nothing yet, it is the glass; where it stands on the sheet it covers it
        g = mix(g, m, cover > 0.0 ? a : 1.0); cover = max(cover, a);
      }
    }
  }
  g = toS(soft(g));
  // the live screen adds up in sRGB, so the shadow there is the same shade put another way
  float black = 1.0 - pow(1.0 - shade, 0.4545);
  float4 outside = mix(float4(min(toS(leak) * 0.35, float3(black)), black), float4(toS(bg * (1.0 - shade) + leak), 1.0), show);
  float4 o = mix(outside, float4(g, 1.0), cover);
  o.rgb += (hash(p * dpr + 7.0) + hash(p * dpr + 31.0) - 1.0) / 255.0 * o.a;
  return half4(clamp(o.rgb, 0.0, o.a), o.a);
}
`;
