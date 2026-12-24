import type { ProxyOptions } from "vite";

export const NVIDIA_PROXY_BASE_PATH = "/api/nvidia/v1";
export const NVIDIA_API_ORIGIN = "https://integrate.api.nvidia.com";

export function createNvidiaProxyOptions(target = NVIDIA_API_ORIGIN): Record<string, ProxyOptions> {
  return {
    [NVIDIA_PROXY_BASE_PATH]: {
      target,
      changeOrigin: true,
      secure: true,
      rewrite: (path) => path.replace(/^\/api\/nvidia(?=\/)/, ""),
    },
  };
}
