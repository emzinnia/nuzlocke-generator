import { compositor, type Lost } from "./backend.ts";

const vertex = `#version 300 es
layout(location=0) in vec4 box;
layout(location=1) in vec4 source;
out vec2 uv;
void main(){
  vec2 corner=vec2(gl_VertexID & 1,gl_VertexID >> 1);
  gl_Position=vec4(box.xy+corner*box.zw,0.,1.);
  uv=source.xy+corner*source.zw;
}`;
const fragment = `#version 300 es
precision highp float;
in vec2 uv;
uniform sampler2D atlas;
out vec4 color;
void main(){ color=texture(atlas,uv); }`;

function programFor(gl: WebGL2RenderingContext) {
  const program = gl.createProgram();
  if (!program) throw new Error("WebGL program unavailable");
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const shader = gl.createShader(type);
    if (!shader) throw new Error("WebGL shader unavailable");
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS))
    throw new Error(gl.getProgramInfoLog(program) || "WebGL shader linking failed");
  return program;
}

export function webgl2(lost: Lost) {
  const canvas = document.createElement("canvas");
  const gl = canvas.getContext("webgl2", {
    alpha: true,
    antialias: false,
    premultipliedAlpha: true,
    depth: false,
  });
  if (!gl) throw new Error("WebGL 2 unavailable");
  const program = programFor(gl);
  const buffer = gl.createBuffer();
  if (!buffer) throw new Error("WebGL buffer unavailable");
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  for (let index = 0; index < 2; index++) {
    gl.enableVertexAttribArray(index);
    gl.vertexAttribPointer(index, 4, gl.FLOAT, false, 32, index * 16);
    gl.vertexAttribDivisor(index, 1);
  }
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  const onLost = () => lost(new Error("WebGL context lost"));
  canvas.addEventListener("webglcontextlost", onLost);
  return compositor({
    name: "webgl2",
    canvas,
    maxSize: gl.getParameter(gl.MAX_TEXTURE_SIZE),
    allocate(page) {
      const texture = gl.createTexture();
      if (!texture) throw new Error("WebGL texture unavailable");
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, page.width, page.height);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      return texture;
    },
    free: (texture) => gl.deleteTexture(texture),
    draw(pages, textures) {
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clear(gl.COLOR_BUFFER_BIT);
      for (const [i, page] of pages.entries()) {
        gl.bindTexture(gl.TEXTURE_2D, textures[i]);
        for (const { x, y, width, height } of page.uploads) {
          gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, x);
          gl.pixelStorei(gl.UNPACK_SKIP_ROWS, y);
          gl.texSubImage2D(
            gl.TEXTURE_2D,
            0,
            x,
            y,
            width,
            height,
            gl.RGBA,
            gl.UNSIGNED_BYTE,
            page.surface,
          );
        }
        gl.bufferData(gl.ARRAY_BUFFER, page.instances, gl.DYNAMIC_DRAW);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, page.slots.length);
      }
    },
    close() {
      canvas.removeEventListener("webglcontextlost", onLost);
      gl.deleteBuffer(buffer);
      gl.deleteProgram(program);
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    },
  });
}
