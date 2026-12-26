// EF2 stores positions as Z-up, 48 bytes per draw vertex, 132 bytes per face.
export const add=(a,b)=>a.map((x,i)=>x+b[i]), mul=(a,k)=>a.map(x=>x*k)
export const sub=(a,b)=>add(a,mul(b,-1)), unit=a=>mul(a,1/(Math.hypot(...a)||1))
export const cross=([a,b,c],[x,y,z])=>[b*z-c*y,c*x-a*z,a*y-b*x]
const TAU=2*Math.PI

function mesh(data,info) {
  const {shaders,ranges,parts}=info
  const floats=new Float32Array(data,parts[6][0],parts[6][1]/4)
  const colors=new Uint8Array(data,parts[6][0],parts[6][1])
  const faces=new Int32Array(data,parts[5][0],parts[5][1]/4)
  const indices=new Int32Array(data,parts[7][0],parts[7][1]/4)
  const vertices=[], groups=new Map()
  function vertex(i,offset,lm) {
    const j=i*12,k=i*48+32
    return [floats[j]+offset[0],floats[j+1]+offset[1],floats[j+2]+offset[2],
      floats[j+3],floats[j+4],lm<0?0:floats[j+10],lm<0?0:floats[j+11],lm,
      ...[0,1,2,3].map(a=>colors[k+a]/255)]
  }
  function weights(t){return [(1-t)**2,2*t*(1-t),t*t]}
  // Each 3x3 window of the control grid defines one biquadratic patch.
  function patch(grid,w,h,out) {
    const steps=5
    for(let y=0;y<h-2;y+=2) for(let x=0;x<w-2;x+=2){
      const start=vertices.length/12
      for(let j=0;j<=steps;j++) for(let i=0;i<=steps;i++){
        const a=weights(i/steps),b=weights(j/steps),p=new Array(12).fill(0)
        for(let dy=0;dy<3;dy++) for(let dx=0;dx<3;dx++){
          const q=grid[(y+dy)*w+x+dx],m=a[dx]*b[dy]
          for(let k=0;k<12;k++) p[k]+=q[k]*m
        }
        vertices.push(...p)
        if(i<steps&&j<steps){
          const s=start+j*(steps+1)+i,t=s+steps+1
          out.push(s,t,s+1,s+1,t,t+1)
        }
      }
    }
  }
  for(const [first,count,offset] of ranges) for(let i=first;i<first+count;i++){
    const j=i*33, name=shaders[faces[j]]
    if(!parts[name])continue
    if(!groups.has(name))groups.set(name,[])
    const out=groups.get(name), [type,base,n,index,len,lm]=faces.subarray(j+2,j+8)
    const grid=Array.from({length:n},(_,k)=>vertex(base+k,offset,lm))
    if(type===2)patch(grid,faces[j+24],faces[j+25],out)
    else {
      const start=vertices.length/12
      for(const p of grid)vertices.push(...p)
      for(let k=0;k<len;k++)out.push(start+indices[index+k])
    }
  }
  const batches=[],all=[]
  for(const [name,ids] of groups){
    const kind=/glass|sfwater/.test(name)?2:/plant|bush|handrail|grate|alpha/.test(name)?1:0
    batches.push({name,kind,count:ids.length,offset:all.length*4})
    for(const id of ids)all.push(id)
  }
  return {batches:batches.sort((a,b)=>a.kind-b.kind),vertices:new Float32Array(vertices),indices:new Uint32Array(all)}
}

// Decode the game's BC2 / DXT3 images once, including explicit 4-bit alpha.
function texture(gl,bytes){
  const h=new DataView(bytes.buffer,bytes.byteOffset),w=h.getUint32(16,true),height=h.getUint32(12,true)
  if(h.getUint32(84,true)!==0x33545844) throw Error('Expected DXT3')
  const rgba=new Uint8Array(w*height*4)
  const rgb=v=>[(v>>11)*255/31,((v>>5)&63)*255/63,(v&31)*255/31]
  let pos=128
  for(let y=0;y<height;y+=4) for(let x=0;x<w;x+=4,pos+=16){
    const a=rgb(h.getUint16(pos+8,true)),b=rgb(h.getUint16(pos+10,true))
    const palette=[a,b,a.map((v,i)=>(2*v+b[i])/3),a.map((v,i)=>(v+2*b[i])/3)]
    for(let j=0;j<4;j++)for(let i=0;i<4;i++){
      const k=((y+j)*w+x+i)*4,c=palette[(bytes[pos+12+j]>>(i*2))&3]
      rgba[k]=c[0];rgba[k+1]=c[1];rgba[k+2]=c[2]
      rgba[k+3]=((bytes[pos+2*j+(i>>1)]>>(4*(i%2)))&15)*17
    }
  }
  const t=gl.createTexture()
  gl.bindTexture(gl.TEXTURE_2D,t)
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,w,height,0,gl.RGBA,gl.UNSIGNED_BYTE,rgba)
  gl.generateMipmap(gl.TEXTURE_2D)
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR)
  return t
}

const cameraGLSL=`
  uniform vec3 eye,front,right,up;
  uniform vec2 projection;
  vec4 project(vec3 p){
    vec3 d=p-eye;
    float z=dot(d,front);
    return vec4(vec2(dot(d,right),dot(d,up))*projection,z*1.0001-2.0,z);
  }`
const surfaceVS=cameraGLSL+`
  layout(location=0) in vec3 pos;
  layout(location=1) in vec2 uv;
  layout(location=2) in vec3 lm;
  layout(location=3) in vec4 color;
  out vec2 st;
  out vec3 page;
  out vec4 tint;
  void main(){gl_Position=project(pos); st=uv; page=lm; tint=color;}`
const surfaceFS=`
  uniform sampler2D diffuse;
  uniform highp sampler2DArray maps;
  uniform int mode,kind;
  uniform float exposure;
  in vec2 st;
  in vec3 page;
  in vec4 tint;
  out vec4 frag;
  void main(){
    vec4 base=texture(diffuse,st);
    if(kind==1 && base.a<0.45)discard;
    vec3 light=page.z<0.0?tint.rgb:texture(maps,page).rgb;
    vec3 c=mode==1?light:mode==2?base.rgb:base.rgb*light;
    if(kind==2)c=mix(base.rgb,vec3(0.29,0.54,0.74),0.45);
    frag=vec4(c*exposure,kind==2?0.21:1.0);
  }`
const markerVS=cameraGLSL+`
  layout(location=0) in vec3 origin;
  layout(location=1) in vec3 delta;
  layout(location=2) in vec4 color;
  layout(location=3) in float id;
  layout(location=4) in vec3 corner;
  uniform float size;
  out vec4 tint;
  flat out int number;
  out vec3 bary;
  void main(){
    gl_Position=project(origin+delta*size);
    tint=color; number=int(id); bary=corner;
  }`
const markerFS=`
  in vec4 tint;
  in vec3 bary;
  flat in int number;
  uniform int selected,hovered;
  uniform bool picking;
  out vec4 frag;
  void main(){
    if(picking){frag=vec4(float(number&255)/255.,float(number>>8)/255.,0.,1.);return;}
    frag=tint;
    if(number>0){
      vec3 d=bary/max(fwidth(bary),vec3(0.00001));
      float edge=min(d.x,min(d.y,d.z));
      bool focus=selected==number||hovered==number;
      vec3 rim=selected==number?vec3(0.10,1.,.88):hovered==number?vec3(1.):vec3(.04,.06,.09);
      frag.rgb=mix(rim,tint.rgb,smoothstep(0.,focus?1.9:0.78,edge));
    }
  }`

function overlays(lights,selected){
  const diamonds=[],lines=[],zero=[0,0,0],axes=[[1,0,0],[0,1,0],[0,0,1]]
  function segment(a,b,color){
    for(const p of [a,b]) lines.push(...p,...zero,...color,0,...zero)
  }
  function ring(center,x,y,r,c){
    const point=t=>add(center,add(mul(x,r*Math.cos(t)),mul(y,r*Math.sin(t))))
    for(let i=0;i<64;i++)segment(point(TAU*i/64),point(TAU*(i+1)/64),c)
  }
  for(const light of lights){
    const {id,pos,rgb,kind,target,raw}=light,focus=id===selected
    const equator=[[1,0,0],[0,1,0],[-1,0,0],[0,-1,0]]
    for(const side of [-1,1])for(let i=0;i<4;i++){
      const shade=[1,.85,.65,.77][i]*(side>0?1:.68)
      const col=rgb.map(c=>Math.max(.035,c*shade))
      const corners=[equator[i],equator[(i+1)%4],[0,0,1.65*side]]
      corners.forEach((d,j)=>diamonds.push(...pos,...mul(d,focus?1.3:1),...col,1,id,...axes[j]))
    }
    const end=Number(raw.falloff_end_dist),start=Number(raw.falloff_start_dist)
    if(kind==='Spot'){
      const axis=unit(sub(target,pos)),x=unit(cross(axis,Math.abs(axis[2])>.95?axes[0]:axes[2])),y=cross(axis,x)
      // End distance is radial. The rim sits on the sphere, not a plane at end.
      for(const [deg,col] of [[raw.angle_hotspot,[.25,1,.86,focus?1:.74]],[raw.angle_penumbra,[1,.67,.27,focus?1:.72]]]){
        const a=Number(deg)*Math.PI/360, r=end*Math.sin(a),center=add(pos,mul(axis,end*Math.cos(a)))
        ring(center,x,y,r,col)
        for(let k=0;k<8;k++){
          const t=k*TAU/8
          segment(pos,add(center,add(mul(x,r*Math.cos(t)),mul(y,r*Math.sin(t)))),col)
        }
        if(focus&&start>0)ring(add(pos,mul(axis,start*Math.cos(a))),x,y,start*Math.sin(a),col)
      }
    }else if(focus&&kind==='Point'){
      for(let i=0;i<3;i++) for(const r of [start,end])
        if(r>0)ring(pos,axes[i],axes[(i+1)%3],r,r===start?[.25,1,.86,.7]:[1,.67,.27,.7])
    }else if(focus&&target)segment(pos,target,[1,.75,.25,1])
  }
  return [new Float32Array(diamonds),new Float32Array(lines)]
}

export function renderer(canvas,buffer,info){
  const gl=canvas.getContext('webgl2',{antialias:false,alpha:false})
  if(!gl)throw Error('WebGL 2 is unavailable. Enable hardware acceleration in your browser.')
  function program(v,f){
    const p=gl.createProgram()
    for(const [type,src] of [[gl.VERTEX_SHADER,v],[gl.FRAGMENT_SHADER,f]]){
      const shader=gl.createShader(type)
      gl.shaderSource(shader,'#version 300 es\nprecision highp float; precision highp int;\n'+src)
      gl.compileShader(shader)
      if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(shader))
      gl.attachShader(p,shader)
    }
    gl.linkProgram(p)
    if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(p))
    return Object.fromEntries(Array.from({length:gl.getProgramParameter(p,gl.ACTIVE_UNIFORMS)},(_,i)=>{
      const k=gl.getActiveUniform(p,i).name
      return [k,gl.getUniformLocation(p,k)]
    }).concat([['program',p]]))
  }
  function geometry(sizes){
    const vao=gl.createVertexArray(),vbo=gl.createBuffer()
    gl.bindVertexArray(vao);gl.bindBuffer(gl.ARRAY_BUFFER,vbo)
    const stride=sizes.reduce((a,b)=>a+b)*4
    let offset=0
    sizes.forEach((n,i)=>{
      gl.enableVertexAttribArray(i);gl.vertexAttribPointer(i,n,gl.FLOAT,false,stride,offset);offset+=4*n
    })
    return {vao,upload(data){
      gl.bindBuffer(gl.ARRAY_BUFFER,vbo);gl.bufferData(gl.ARRAY_BUFFER,data,gl.STATIC_DRAW)
      this.count=data.byteLength/stride
    }}
  }
  const world=program(surfaceVS,surfaceFS),marker=program(markerVS,markerFS)
  const geom=geometry([3,2,3,4]),{vertices,indices,batches}=mesh(buffer,info)
  geom.upload(vertices)
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,gl.createBuffer())
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,indices,gl.STATIC_DRAW)
  const part=name=>new Uint8Array(buffer,...info.parts[name])
  for(const b of batches)b.texture=texture(gl,part(b.name))
  gl.activeTexture(gl.TEXTURE1)
  const lm=info.parts[2][1]?part(2):new Uint8Array(49152).fill(255),arr=gl.TEXTURE_2D_ARRAY
  gl.bindTexture(arr,gl.createTexture())
  gl.texImage3D(arr,0,gl.RGB8,128,128,lm.length/49152,0,gl.RGB,gl.UNSIGNED_BYTE,lm)
  gl.texParameteri(arr,gl.TEXTURE_MIN_FILTER,gl.LINEAR)
  for(const wrap of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(arr,wrap,gl.CLAMP_TO_EDGE)
  gl.activeTexture(gl.TEXTURE0)
  gl.useProgram(world.program);gl.uniform1i(world.maps,1)
  const marks=geometry([3,3,4,1,3]),lines=geometry([3,3,4,1,3])
  gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LEQUAL);gl.disable(gl.DITHER)
  gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA)
  function draw(state,pick=null){
    const {eye,front,right,up,mode,exposure,selected,hovered,xray,size}=state
    const w=canvas.width,h=canvas.height
    function camera(p){
      gl.useProgram(p.program)
      for(const [name,value] of Object.entries({eye,front,right,up}))gl.uniform3fv(p[name],value)
      gl.uniform2f(p.projection,1.34*h/w,1.34)
    }
    gl.viewport(0,0,w,h)
    if(pick){
      gl.enable(gl.SCISSOR_TEST)
      gl.scissor(pick[0],h-1-pick[1],1,1)
    }
    gl.clearColor(.33,.49,.62,1);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT)
    camera(world);gl.bindVertexArray(geom.vao)
    gl.uniform1i(world.mode,mode);gl.uniform1f(world.exposure,exposure)
    for(const b of batches){
      if(b.kind===2){gl.depthMask(false);gl.enable(gl.BLEND)}
      gl.uniform1i(world.kind,b.kind)
      gl.bindTexture(gl.TEXTURE_2D,b.texture)
      gl.drawElements(gl.TRIANGLES,b.count,gl.UNSIGNED_INT,b.offset)
    }
    gl.depthMask(true);gl.disable(gl.BLEND)
    if(xray)gl.clear(gl.DEPTH_BUFFER_BIT)
    camera(marker)
    gl.uniform1i(marker.picking,!!pick);gl.uniform1i(marker.selected,selected)
    gl.uniform1i(marker.hovered,hovered);gl.uniform1f(marker.size,size)
    if(pick){
      gl.clearColor(0,0,0,1);gl.clear(gl.COLOR_BUFFER_BIT)
    }else{
      gl.enable(gl.BLEND);gl.depthMask(false)
      gl.bindVertexArray(lines.vao);gl.drawArrays(gl.LINES,0,lines.count)
      gl.depthMask(true);gl.disable(gl.BLEND)
    }
    gl.bindVertexArray(marks.vao);gl.drawArrays(gl.TRIANGLES,0,marks.count)
    if(pick){
      const pixel=new Uint8Array(4)
      gl.readPixels(pick[0],h-1-pick[1],1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel)
      gl.disable(gl.SCISSOR_TEST)
      return pixel[0]+256*pixel[1]
    }
  }
  return {draw,update(lights,id){
    const [points,rings]=overlays(lights,id)
    marks.upload(points);lines.upload(rings)
  }}
}
