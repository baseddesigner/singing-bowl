import * as THREE from 'three';
import { skyGLSL } from './sky.js';
import { WATER_R, WATER_Y, RIM_Y } from './bowl.js';

const N = 256;
export function createWater(renderer) {
  const mk = () => new THREE.WebGLRenderTarget(N, N, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
  let a = mk(), b = mk();
  const sim = new THREE.ShaderMaterial({
    uniforms: { tex: { value: null }, amp: { value: new THREE.Vector4() }, ph: { value: 0 }, osc: { value: new THREE.Vector4() }, drop: { value: new THREE.Vector4() } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }', depthTest: false,
    fragmentShader: /* glsl */ `precision highp float; varying vec2 vUv; uniform sampler2D tex; uniform vec4 amp,osc,drop; uniform float ph;
    void main(){ vec2 p=vUv*2.-1.; float r=length(p); vec4 c=texture2D(tex,vUv); if(r>1.){ gl_FragColor=texture2D(tex,p/r*.984*.5+.5); return; } // carry the edge outward so nothing downstream sees a cliff
      float e=1./${N}.; float s=0.; 
      for(int i=0;i<4;i++){ vec2 o=i==0?vec2(e,0):i==1?vec2(-e,0):i==2?vec2(0,e):vec2(0,-e); vec2 q=vUv+o; s+=length(q*2.-1.)>1.?c.x:texture2D(tex,q).x; }
      float v=c.y+(s*.25-c.x)*.62; float a=atan(p.x,p.y)-ph; float edge=smoothstep(.86,.985,r);
      vec4 lobes=vec4(cos(2.*a),cos(3.*a),cos(4.*a),cos(5.*a));
      v+=dot(lobes*amp,osc)*edge*.02;
      vec2 d=p-drop.xy; v-=drop.w*exp(-dot(d,d)/(drop.z*drop.z));
      v*=.9925; float h=(c.x+v)*.9985; gl_FragColor=vec4(clamp(h,-1.,1.),clamp(v,-1.,1.),0.,1.); }`,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), sim); quad.frustumCulled = false;
  const scene = new THREE.Scene(); scene.add(quad); const cam = new THREE.Camera();
  const drops = []; let t = 0, acc = 0;

  const uniforms = { h: { value: null }, uDusk: { value: 0 }, uBase: { value: 0 }, uAmp: { value: new THREE.Vector4() }, uPhase: { value: 0 } };
  const mat = new THREE.ShaderMaterial({ uniforms,
    vertexShader: /* glsl */ `uniform sampler2D h; uniform vec4 uAmp; uniform float uPhase; varying vec2 vP; varying vec3 vW;
      void main(){ vP=position.xz/${WATER_R}; vec3 p=position; float r=length(vP); p.y+=texture2D(h,vP*.485+.5).x*.045*smoothstep(1.,.93,r) + .006*smoothstep(.94,1.,r);
      float a=atan(position.x,position.z)-uPhase; if(r>1e-3) p.xz+=normalize(position.xz)*r*r*.35*dot(uAmp,vec4(cos(2.*a),cos(3.*a),cos(4.*a),cos(5.*a))); // follow the wall as it bends
      vec4 w=modelMatrix*vec4(p,1.); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`,
    fragmentShader: /* glsl */ `uniform sampler2D h; uniform float uDusk,uBase; varying vec2 vP; varying vec3 vW; ${skyGLSL}
      vec2 h2(vec2 p){ vec3 q=fract(p.xyx*vec3(.1031,.1030,.0973)); q+=dot(q,q.yzx+33.33); return fract((q.xx+q.yz)*q.zy); }
      vec3 dimple(vec2 p){ vec2 i=floor(p); float m=0.; vec2 g=vec2(0); for(int x=-1;x<=1;x++)for(int y=-1;y<=1;y++){ vec2 c=i+vec2(x,y); vec2 d=p-c-h2(c); float w=exp(-9.*dot(d,d)); m+=w; g+=d*w; } return vec3(g/max(m,1e-4),-log(m+1e-4)/9.); }
      void main(){ float e=1.5/${N}.; vec2 uv=vP*.488+.5; float c=texture2D(h,uv).x;
        float hx=texture2D(h,uv+vec2(e,0)).x-texture2D(h,uv-vec2(e,0)).x, hy=texture2D(h,uv+vec2(0,e)).x-texture2D(h,uv-vec2(0,e)).x;
        float inb=smoothstep(1.,.97,length(vP)); vec3 n=normalize(vec3(-hx*2.6*inb,1.,-hy*2.6*inb)); n=normalize(n+vec3(-vP.x,0.,-vP.y)*.35*smoothstep(.965,1.,length(vP)));
        vec3 V=normalize(cameraPosition-vW); vec3 lp=vW-vec3(0,uBase,0);
        // refracted ray into the bowl, approximated as an ellipsoid
        vec3 rd=refract(-V,n,1./1.33); vec3 ax=vec3(.935,.60,.935); vec3 o=(lp-vec3(0,.65,0))/ax, d=rd/ax;
        float A=dot(d,d),B=dot(o,d),C=dot(o,o)-1.; float t=(-B+sqrt(max(B*B-A*C,0.)))/A; vec3 hit=lp+rd*t;
        vec3 bn=-normalize((hit-vec3(0,.65,0))/(ax*ax)); vec3 dm=dimple(hit.xz*8.6); bn=normalize(bn+vec3(dm.x,0.,dm.y)*.12);
        vec3 L=normalize(vec3(-.62,.62,.48)); vec3 rr=reflect(rd,bn);
        vec3 metal=mix(vec3(.50,.345,.185),vec3(.30,.19,.10),clamp(smoothstep(.0,.35,dm.z)*.45+.35*h2(floor(hit.xz*90.)).x*.25+.5*exp(-pow((length(hit.xz)-.33)/.012,2.)),0.,1.));
        vec3 amb=mix(vec3(.30,.27,.22),vec3(.085,.092,.095),uDusk), key=mix(vec3(1.35,1.10,.76),vec3(.62,.50,.36),uDusk);
        float shade=smoothstep(-.9,.55,dot(hit.xz,vec2(.78,-.62))); // wall shadow falls on the side nearest the light
        vec2 cu=clamp(hit.xz/${WATER_R}*.5+.5,0.,1.); float e2=3./${N}.;
        float lap=texture2D(h,cu+vec2(e2,0)).x+texture2D(h,cu-vec2(e2,0)).x+texture2D(h,cu+vec2(0,e2)).x+texture2D(h,cu-vec2(0,e2)).x-4.*texture2D(h,cu).x;
        lap*=smoothstep(1.,.86,length(hit.xz)/${WATER_R}); float caustic=clamp(1.-lap*7.,.4,3.2);
        vec3 col=metal*(amb*(.45+.55*bn.y)+key*max(dot(bn,L),0.)*shade*caustic*.85+key*pow(max(dot(rr,L),0.),14.)*.9*shade);
        col*=exp(-t*mix(vec3(.75,.42,.40),vec3(.62,.44,.38),uDusk));
        vec3 R=reflect(-V,n); float tr=(${RIM_Y}-lp.y)/max(R.y,.02); float rad=length(lp.xz+R.xz*tr);
        float open=smoothstep(1.0,.93,rad); vec3 wall=mix(vec3(.40,.30,.18),vec3(.085,.066,.048),uDusk);
        vec3 refl=mix(wall,sky(R,uDusk),open);
        float F=.02+.98*pow(1.-max(dot(n,V),0.),5.);
        col=mix(col,refl,clamp(F*1.35+mix(.05,.035,uDusk),0.,1.));
        col*=mix(.55,1.,smoothstep(1.,.9,length(vP)));
        gl_FragColor=vec4(col,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const geo = new THREE.CircleGeometry(WATER_R, 160).rotateX(-Math.PI / 2);
  // rings so the surface can actually displace
  const rg = new THREE.RingGeometry(0.0001, WATER_R, 256, 48).rotateX(-Math.PI / 2); geo.dispose();
  const mesh = new THREE.Mesh(rg, mat); mesh.position.y = WATER_Y;

  return { mesh, uniforms,
    drop(x, z, size = 0.05, power = 0.25) { if (drops.length < 24) drops.push([x / WATER_R, z / WATER_R, size, power]); },
    step(dt, amps, phase) {
      acc = Math.min(acc + dt, 1 / 20); const prev = renderer.getRenderTarget();
      while (acc >= 1 / 120) { acc -= 1 / 120; t += 1 / 120;
        sim.uniforms.amp.value.set(...amps); sim.uniforms.ph.value = phase;
        sim.uniforms.osc.value.set(Math.cos(t * 21), Math.cos(t * 29), Math.cos(t * 38), Math.cos(t * 47));
        const d = drops.shift(); d ? sim.uniforms.drop.value.set(...d) : sim.uniforms.drop.value.set(9, 9, 1, 0);
        sim.uniforms.tex.value = a.texture; renderer.setRenderTarget(b); renderer.render(scene, cam); [a, b] = [b, a]; }
      renderer.setRenderTarget(prev); uniforms.h.value = a.texture;
    } };
}
