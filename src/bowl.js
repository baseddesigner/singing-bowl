import * as THREE from 'three';
import { skyGLSL } from './sky.js';

export const RIM_Y = 0.93, RIM_R = 0.975, WATER_Y = 0.55, WATER_R = 0.925;

const v2 = (x, y) => new THREE.Vector2(x, y);
// Outer wall up, over the lip, and back down the inside.
function profile() {
  const path = [
    [0.0, 0.012], [0.2, 0.004], [0.38, 0.0], [0.55, 0.03], [0.72, 0.115], [0.86, 0.265], [0.945, 0.46],
    [0.982, 0.66], [0.985, 0.80], [0.984, 0.865], [0.996, 0.9], [0.994, 0.925], [0.972, 0.936], [0.948, 0.925],
    [0.936, 0.89], [0.934, 0.80], [0.93, 0.66], [0.893, 0.475], [0.812, 0.3], [0.68, 0.165], [0.53, 0.088], [0.36, 0.058], [0.18, 0.052], [0.0, 0.05],
  ].map(([x, y]) => new THREE.Vector3(x, y, 0));
  const pts = new THREE.CatmullRomCurve3(path, false, 'centripetal').getSpacedPoints(255);
  return pts.map((p) => v2(Math.max(p.x, 0), p.y));
}

const bakeFrag = /* glsl */ `
precision highp float; varying vec2 vUv; uniform sampler2D prof; uniform int mode; uniform float split;
vec3 hash3(vec3 p){ p = fract(p * vec3(.1031,.1030,.0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }
float noise(vec3 p){ vec3 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); float r=0.;
  for(int k=0;k<8;k++){ vec3 o=vec3(k&1,(k>>1)&1,(k>>2)&1); vec3 w=mix(1.-f,f,o); r+=w.x*w.y*w.z*hash3(i+o).x; } return r; }
float fbm(vec3 p){ return noise(p)*.5+noise(p*2.1)*.25+noise(p*4.3)*.125+noise(p*8.9)*.0625; }
// Overlapping round hammer strikes: the lowest parabola wins, leaving soft ridges between them.
float hammer(vec3 p, float s){ vec3 q=p*s, i=floor(q); float m=0., k=16.;
  for(int x=-1;x<=1;x++)for(int y=-1;y<=1;y++)for(int z=-1;z<=1;z++){ vec3 g=i+vec3(x,y,z); vec3 h=hash3(g);
    vec3 d=q-g-h; float e=dot(d,d)*(.8+.5*h.y)+h.z*.22; m+=exp(-k*e); }
  return -log(m+1e-6)/k; }
vec2 P(float v){ return texture2D(prof, vec2(v*255./256.+.5/256., .5)).xy; }
float height(vec3 p, float inner){
  float wall = smoothstep(.05,.2,p.y)*(1.-smoothstep(.79,.86,p.y));
  float h = hammer(p + .03*fbm(p*5.), inner>.5 ? 8.6 : 10.2) * mix(.2,1.,wall) * mix(.0165,.0085,inner) * (1.-smoothstep(.83,.88,p.y));
  h += fbm(p*26.)*.0009;
  if(inner<.5){ // incised lines below the lip
    for(int i=0;i<3;i++){ float y0 = i==0?.852:(i==1?.836:.742); h -= .0034*exp(-pow((p.y-y0)/.0042,2.)); }
  } else { float r=length(p.xz); for(int i=0;i<2;i++){ float r0=i==0?.30:.335; h -= .002*exp(-pow((r-r0)/.005,2.))*step(p.y,.12);} }
  return h;
}
void main(){
  float v=vUv.y, a=vUv.x*6.2831853; vec2 c=P(v), t=P(min(v+.004,1.))-P(max(v-.004,0.));
  vec3 rad=vec3(sin(a),0,cos(a)); vec3 p=rad*c.x+vec3(0,c.y,0);
  vec3 n=normalize(rad*t.y+vec3(0,-t.x,0)); float inner=step(split,v);
  float h=height(p,inner); 
  if(mode==0){ float e=.0035; vec3 g=vec3(height(p+vec3(e,0,0),inner),height(p+vec3(0,e,0),inner),height(p+vec3(0,0,e),inner))-h; g/=e;
    gl_FragColor=vec4(normalize(n-(g-dot(g,n)*n)*1.15),1.); return; }
  float cavity=hammer(p + .03*fbm(p*5.), inner>.5 ? 8.6 : 10.2);
  float cloud=fbm(p*3.2+7.), fine=fbm(p*30.);
  float lip=smoothstep(.87,.90,p.y);
  float groove=0.; if(inner<.5) for(int i=0;i<3;i++){ float y0=i==0?.852:(i==1?.836:.742); groove+=exp(-pow((p.y-y0)/.0065,2.)); }
  float pat=clamp(smoothstep(.34,.66,cloud)*.55+smoothstep(.18,.45,cavity)*.4+groove*.8,0.,1.)*(1.-lip);
  pat=max(pat,(1.-smoothstep(.02,.35,p.y))*.45*(1.-inner));
  vec3 bright=vec3(.80,.60,.36), worn=vec3(.88,.69,.45), dark=vec3(.31,.205,.125);
  vec3 col=mix(bright,dark,pat*.8); col=mix(col,worn,lip*.9); col*=.93+.14*fine;
  float rough=mix(.23,.46,pat)+.13*(fine-.45); rough=mix(rough,.24,lip);
  gl_FragColor=vec4(col,clamp(rough,.1,.8));
}`;

function bake(renderer, prof, split) {
  const data = new Float32Array(prof.length * 4);
  prof.forEach((p, i) => { data[i * 4] = p.x; data[i * 4 + 1] = p.y; });
  const tex = new THREE.DataTexture(data, prof.length, 1, THREE.RGBAFormat, THREE.FloatType); tex.needsUpdate = true;
  // sampled at texel centres; linear float filtering is not universal, so interpolate in the shader
  const frag = bakeFrag.replace('return texture2D(prof, vec2(v*255./256.+.5/256., .5)).xy;',
    'float x=v*255.; float i=floor(x); vec2 a=texture2D(prof,vec2((i+.5)/256.,.5)).xy, b=texture2D(prof,vec2((min(i+1.,255.)+.5)/256.,.5)).xy; return mix(a,b,x-i);');
  const mat = new THREE.ShaderMaterial({ uniforms: { prof: { value: tex }, mode: { value: 0 }, split: { value: split } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }', fragmentShader: frag, depthTest: false });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat); quad.frustumCulled = false;
  const s = new THREE.Scene(); s.add(quad); const cam = new THREE.Camera();
  // Normals need the precision or smooth metal shows bands; colour does not. Phones get a quarter of the pixels.
  const w = Math.min(screen.width, screen.height) < 700 ? 2048 : 4096;
  const targets = [THREE.HalfFloatType, THREE.UnsignedByteType].map((type) => new THREE.WebGLRenderTarget(w, w / 2, { type, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, wrapS: THREE.RepeatWrapping, depthBuffer: false, anisotropy: 8 }));
  const paint = () => { targets.forEach((rt, mode) => { mat.uniforms.mode.value = mode; renderer.setRenderTarget(rt); renderer.render(s, cam); }); renderer.setRenderTarget(null); };
  paint();
  return { textures: targets.map((rt) => rt.texture), paint };
}

export function createBowl(renderer) {
  const prof = profile();
  let top = 0; prof.forEach((p, i) => { if (p.y > prof[top].y) top = i; });
  const split = top / (prof.length - 1);
  const { textures: [normals, surface], paint } = bake(renderer, prof, split);
  const geo = new THREE.LatheGeometry(prof, 256);
  const uniforms = {
    uNormals: { value: normals }, uSurface: { value: surface }, uSplit: { value: split }, uBaseY: { value: 0 },
    uAmp: { value: new THREE.Vector4() }, uPhase: { value: 0 }, uDusk: { value: 0 },
  };
  const mode = /* glsl */ `
    uniform vec4 uAmp; uniform float uPhase;
    // Bell modes: the rim bends into 4, 6, 8 and 10 lobes, with the base nearly still.
    float flex(float a){ a-=uPhase; return uAmp.x*cos(2.*a)+uAmp.y*cos(3.*a)+uAmp.z*cos(4.*a)+uAmp.w*cos(5.*a); }
    float dflex(float a){ a-=uPhase; return -(2.*uAmp.x*sin(2.*a)+3.*uAmp.y*sin(3.*a)+4.*uAmp.z*sin(4.*a)+5.*uAmp.w*sin(5.*a)); }
    float reach(float y){ float k=clamp(y/.93,0.,1.); return k*k; }`;
  const mat = new THREE.MeshStandardMaterial({ metalness: 1, roughness: 1, side: THREE.DoubleSide });
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nvarying vec3 vP; varying vec2 vSt;${mode}`)
      .replace('#include <begin_vertex>', `vec3 transformed=position; vP=position; vSt=uv;
        float rr=length(position.xz); if(rr>1e-4) transformed.xz+=position.xz/rr*flex(atan(position.x,position.z))*reach(position.y);`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vP; varying vec2 vSt; uniform sampler2D uNormals,uSurface; uniform float uSplit,uDusk;${mode}`)
      .replace('#include <color_fragment>', `vec4 surf=texture2D(uSurface,vSt); diffuseColor.rgb=surf.rgb;`)
      .replace('#include <roughnessmap_fragment>', `float roughnessFactor=surf.a;`)
      .replace('#include <normal_fragment_maps>', `
        vec3 on=texture2D(uNormals,vSt).xyz; float ang=atan(vP.x,vP.z); vec3 er=vec3(sin(ang),0.,cos(ang)), et=vec3(cos(ang),0.,-sin(ang));
        float inside=step(uSplit,vSt.y); on-=et*dflex(ang)*reach(vP.y)*(1.-2.*inside); on=normalize(on);
        normal=normalize((viewMatrix*vec4(on,0.)).xyz);`)
      .replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>
        { // A metal bowl mostly reflects itself and what it sits on; the probe alone cannot know that.
          vec3 wr=inverseTransformDirection(reflect(-geometryViewDir,normal),viewMatrix);
          vec3 bounce=mix(vec3(.47,.35,.21),vec3(.105,.082,.060),uDusk);
          if(inside>.5){
            float t=(.93-vP.y)/max(wr.y,.02); float r=length(vP.xz+wr.xz*t);
            float open=smoothstep(1.22,.62,r)*smoothstep(-.05,.25,wr.y); open=max(open,smoothstep(.86,.93,vP.y));
            float depth=mix(.38,1.,smoothstep(.25,.93,vP.y));
            radiance=mix(bounce*depth*(.55+.6*clamp(wr.y+.4,0.,1.)),radiance,open);
          } else {
            float low=smoothstep(.05,-.35,wr.y)*(1.-smoothstep(.1,.95,vP.y));
            vec3 cloth=mix(vec3(.24,.225,.20),vec3(.040,.045,.047),uDusk);
            radiance=mix(radiance,cloth,low*.9); radiance*=mix(.35,1.,smoothstep(.0,.30,vP.y));
          }
        }`);
  };
  const mesh = new THREE.Mesh(geo, mat); mesh.castShadow = mesh.receiveShadow = true;
  return { mesh, uniforms, repaint: paint };
}
export { skyGLSL };
