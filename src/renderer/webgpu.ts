import { compositor, type Lost } from "./backend.ts";

// TypeScript 6 includes the GPU interfaces but omits these browser constants.
declare const GPUBufferUsage: { readonly VERTEX: number; readonly COPY_DST: number };
declare const GPUTextureUsage: {
  readonly TEXTURE_BINDING: number;
  readonly COPY_DST: number;
  readonly RENDER_ATTACHMENT: number;
};
const shader = `
struct Output {
 @builtin(position) position:vec4f,
 @location(0) uv:vec2f,
}
@vertex fn vertex(@builtin(vertex_index) i:u32, @location(0) box:vec4f, @location(1) source:vec4f)->Output {
 let corner=vec2f(f32(i&1u),f32(i>>1u));
 return Output(vec4f(box.xy+box.zw*corner,0.0,1.0),source.xy+source.zw*corner);
}
@group(0) @binding(0) var atlas:texture_2d<f32>;
@group(0) @binding(1) var point:sampler;
@fragment fn fragment(input:Output)->@location(0) vec4f {
 return textureSample(atlas,point,input.uv);
}`;

export async function webgpu(lost: Lost) {
  const adapter = await navigator.gpu?.requestAdapter();
  if (!adapter) throw new Error("No WebGPU adapter");
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("webgpu") as GPUCanvasContext | null;
  if (!context) throw new Error("WebGPU canvas unavailable");
  const device = await adapter.requestDevice();
  try {
    const format = navigator.gpu.getPreferredCanvasFormat();
    const module = device.createShaderModule({ code: shader });
    const blend: GPUBlendComponent = { srcFactor: "one", dstFactor: "one-minus-src-alpha" };
    const pipeline = await device.createRenderPipelineAsync({
      layout: "auto",
      primitive: { topology: "triangle-strip" },
      vertex: {
        module,
        entryPoint: "vertex",
        buffers: [
          {
            arrayStride: 32,
            stepMode: "instance",
            attributes: [
              { shaderLocation: 0, offset: 0, format: "float32x4" },
              { shaderLocation: 1, offset: 16, format: "float32x4" },
            ],
          },
        ],
      },
      fragment: {
        module,
        entryPoint: "fragment",
        targets: [{ format, blend: { color: blend, alpha: blend } }],
      },
    });
    const sampler = device.createSampler({ minFilter: "nearest", magFilter: "nearest" });
    context.configure({ device, format, alphaMode: "premultiplied" });
    let active = true;
    void device.lost.then((info) => {
      if (active) lost(new Error(info.message || "WebGPU device lost"));
    });
    device.onuncapturederror = (event) => {
      if (active) lost(new Error(event.error.message));
    };
    return compositor({
      name: "webgpu",
      canvas,
      maxSize: device.limits.maxTextureDimension2D,
      allocate(page) {
        const buffer = device.createBuffer({
          size: page.instances.byteLength,
          usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
        });
        const texture = device.createTexture({
          size: [page.width, page.height],
          format: "rgba8unorm",
          usage:
            GPUTextureUsage.TEXTURE_BINDING |
            GPUTextureUsage.COPY_DST |
            GPUTextureUsage.RENDER_ATTACHMENT,
        });
        const group = device.createBindGroup({
          layout: pipeline.getBindGroupLayout(0),
          entries: [
            { binding: 0, resource: texture.createView() },
            { binding: 1, resource: sampler },
          ],
        });
        return { buffer, texture, group };
      },
      free({ buffer, texture }) {
        buffer.destroy();
        texture.destroy();
      },
      draw(pages, textures) {
        for (const [i, page] of pages.entries()) {
          const { texture, buffer } = textures[i];
          for (const { x, y, width, height } of page.uploads) {
            device.queue.copyExternalImageToTexture(
              { source: page.surface, origin: [x, y] },
              { texture, origin: [x, y], premultipliedAlpha: true },
              [width, height],
            );
          }
          device.queue.writeBuffer(buffer, 0, page.instances);
        }
        const encoder = device.createCommandEncoder();
        const pass = encoder.beginRenderPass({
          colorAttachments: [
            {
              view: context.getCurrentTexture().createView(),
              loadOp: "clear",
              clearValue: [0, 0, 0, 0],
              storeOp: "store",
            },
          ],
        });
        pass.setPipeline(pipeline);
        for (const [i, { group, buffer }] of textures.entries()) {
          pass.setBindGroup(0, group);
          pass.setVertexBuffer(0, buffer);
          pass.draw(4, pages[i].slots.length);
        }
        pass.end();
        device.queue.submit([encoder.finish()]);
      },
      close() {
        active = false;
        device.onuncapturederror = null;
        context.unconfigure();
        device.destroy();
      },
    });
  } catch (error) {
    device.destroy();
    throw error;
  }
}
