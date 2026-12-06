import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "node:path";
// Serve only the explicit local asset root in addition to this project. Heavy
// user assets stay external; the render CLI runs against this local dev server.
const assetRoot = path.resolve(process.env.ASSET_ROOT || "../../assets");
// Rendered media (reference images, previs) also stays outside the repo.
const mediaRoot = path.resolve(process.env.MEDIA_ROOT || "../../videos/neural-video-studio");
export default defineConfig({
  plugins: [react()],
  // The shot-list previs loads character and motion files from the asset root.
  define: {
    __ASSET_ROOT__: JSON.stringify(assetRoot),
    __MEDIA_ROOT__: JSON.stringify(mediaRoot),
  },
  server: { host: "127.0.0.1", fs: { allow: [process.cwd(), assetRoot, mediaRoot] } },
});
