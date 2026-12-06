import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "node:path";
// Serve only the explicit local asset root in addition to this project. Heavy
// user assets stay external; the render CLI runs against this local dev server.
const assetRoot = path.resolve(process.env.ASSET_ROOT || "../../assets");
export default defineConfig({
  plugins: [react()],
  server: { host: "127.0.0.1", fs: { allow: [process.cwd(), assetRoot] } },
});
