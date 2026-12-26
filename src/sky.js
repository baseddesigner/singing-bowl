// One light environment, shared by the reflection probe and the water surface.
export const skyGLSL = /* glsl */ `
float sbox(vec3 d, vec3 c, vec3 u, vec2 half_, float soft){
  float k = dot(d, c); if (k <= 0.0) return 0.0;
  vec3 v = cross(c, u); vec2 p = vec2(dot(d, normalize(v)), dot(d, u)) / k;
  vec2 q = smoothstep(half_ + soft, half_ - soft, abs(p)); return q.x * q.y;
}
vec3 sky(vec3 d, float dusk){
  float h = d.y;
  vec3 day = mix(vec3(.60,.64,.65), vec3(.34,.41,.45), smoothstep(0., .9, h));
  day = mix(day, vec3(.92,.92,.89), exp(-pow((h - .10) * 6., 2.)) * .75);
  day = mix(day, vec3(.10,.095,.09), smoothstep(.02, -.22, h));
  vec3 kc = normalize(vec3(-.62,.62,.48));
  vec3 ku = normalize(vec3(0,1,0) - kc * kc.y);
  day += vec3(1.,.95,.86) * 5.6 * sbox(d, kc, ku, vec2(.34,.5), .08);
  vec3 rc = normalize(vec3(.93,.25,-.25)); vec3 ru = normalize(vec3(0,1,0) - rc * rc.y);
  day += vec3(.75,.88,1.) * 3.0 * sbox(d, rc, ru, vec2(.10,.9), .05);
  vec3 ds = mix(vec3(.075,.10,.115), vec3(.022,.032,.042), smoothstep(-.05, .8, h));
  ds += vec3(.62,.62,.56) * .20 * exp(-pow((h - .04) * 7., 2.)) * (.55 + .45 * d.x);
  ds = mix(ds, vec3(.012,.015,.018), smoothstep(.0, -.25, h));
  ds += vec3(1.,.86,.68) * 2.7 * sbox(d, kc, ku, vec2(.18,.42), .12);
  ds += vec3(.55,.70,.80) * .9 * sbox(d, rc, ru, vec2(.07,.9), .06);
  return mix(day, ds, dusk);
}`;
