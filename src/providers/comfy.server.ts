// Minimal ComfyUI HTTP client (Node only). Works against any ComfyUI server,
// e.g. a rented RunPod pod's proxy URL or an SSH-forwarded localhost port.
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

export type Workflow = Record<
  string,
  { class_type: string; inputs: Record<string, unknown>; _meta?: unknown }
>;

/** Apply "nodeId.inputs.name=value" overrides; values parse as JSON if possible. */
export function applyOverrides(workflow: Workflow, overrides: string[]) {
  const next = structuredClone(workflow);
  for (const override of overrides) {
    const eq = override.indexOf("=");
    if (eq < 0) throw new Error(`Override needs '=': ${override}`);
    const [node, field, name] = override.slice(0, eq).split(".");
    const raw = override.slice(eq + 1);
    if (field !== "inputs" || !node || !name)
      throw new Error(`Override must be nodeId.inputs.name=value: ${override}`);
    const target = next[node];
    if (!target) throw new Error(`Unknown node ${node}`);
    if (!(name in target.inputs))
      throw new Error(
        `Node ${node} (${target.class_type}) has no input ${name}`,
      );
    let value: unknown = raw;
    try {
      value = JSON.parse(raw);
    } catch {
      /* plain string */
    }
    target.inputs[name] = value;
  }
  return next;
}

export interface OutputFile {
  node: string;
  filename: string;
  subfolder: string;
  type: string;
}
/** Collect every file-like output from a ComfyUI history entry. */
export function outputFiles(
  outputs: Record<string, Record<string, unknown>>,
): OutputFile[] {
  const files: OutputFile[] = [];
  for (const [node, value] of Object.entries(outputs))
    for (const list of Object.values(value))
      if (Array.isArray(list))
        for (const item of list)
          if (item && typeof item === "object" && "filename" in item)
            files.push({
              node,
              filename: String(item.filename),
              subfolder: String(
                (item as { subfolder?: string }).subfolder ?? "",
              ),
              type: String((item as { type?: string }).type ?? "output"),
            });
  return files;
}

/** token: ComfyUI password (RunPod template proxy), sent as a Bearer header. */
export function comfyClient(server: string, token = process.env.COMFY_TOKEN) {
  const base = server.replace(/\/$/, "");
  const auth: Record<string, string> = token
    ? { Authorization: `Bearer ${token}` }
    : {};
  // The RunPod proxy sometimes resets or stalls a connection. Every request
  // gets a timeout; requests that are safe to repeat (polling, downloads,
  // overwriting uploads) are retried. Queueing a prompt is never retried,
  // so a dropped response cannot start the same job twice.
  const call = async (
    url: string,
    init: RequestInit = {},
    { retries = 0, timeoutMs = 120_000 } = {},
  ) => {
    for (let attempt = 0; ; attempt++) {
      try {
        return await fetch(base + url, {
          ...init,
          signal: AbortSignal.timeout(timeoutMs),
          headers: { ...auth, ...(init.headers as Record<string, string>) },
        });
      } catch (e) {
        if (attempt >= retries) throw e;
        await new Promise((r) => setTimeout(r, 2000 * (attempt + 1)));
      }
    }
  };
  const safe = { retries: 5 };
  async function json(url: string, init?: RequestInit, opts = safe) {
    const res = await call(url, init, opts);
    if (!res.ok)
      throw new Error(
        `${init?.method ?? "GET"} ${url}: ${res.status} ${await res.text()}`,
      );
    return res.json() as Promise<any>;
  }
  return {
    stats: () => json("/system_stats"),
    models: (folder: string) => json(`/models/${folder}`) as Promise<string[]>,
    /** Unload models and free VRAM, e.g. before another GPU tool runs on the pod. */
    free: () =>
      call("/free", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ unload_models: true, free_memory: true }),
      }, safe),
    objectInfo: (node?: string) =>
      json(node ? `/object_info/${encodeURIComponent(node)}` : "/object_info"),
    async upload(file: string) {
      const form = new FormData();
      form.append(
        "image",
        new Blob([await readFile(file)]),
        path.basename(file),
      );
      form.append("overwrite", "true");
      const r = await json("/upload/image", { method: "POST", body: form });
      return r.subfolder ? `${r.subfolder}/${r.name}` : String(r.name);
    },
    async queue(workflow: Workflow) {
      const r = await json(
        "/prompt",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ prompt: workflow }),
        },
        { retries: 0 },
      );
      if (r.node_errors && Object.keys(r.node_errors).length)
        throw new Error(`Node errors: ${JSON.stringify(r.node_errors)}`);
      return String(r.prompt_id);
    },
    async wait(id: string, timeoutMs: number, onTick?: () => void) {
      const start = Date.now();
      for (;;) {
        const history = await json(`/history/${id}`);
        const entry = history[id];
        if (entry?.status?.completed || entry?.status?.status_str === "error")
          return entry as {
            outputs: Record<string, Record<string, unknown>>;
            status: { status_str: string; messages?: unknown[] };
          };
        if (Date.now() - start > timeoutMs)
          throw new Error(`Timed out waiting for ${id}`);
        onTick?.();
        await new Promise((r) => setTimeout(r, 3000));
      }
    },
    async download(file: OutputFile, destination: string) {
      const q = new URLSearchParams({
        filename: file.filename,
        subfolder: file.subfolder,
        type: file.type,
      });
      for (let attempt = 0; ; attempt++) {
        try {
          const res = await call(`/view?${q}`, {}, { retries: 3, timeoutMs: 600_000 });
          if (!res.ok) throw new Error(`download ${file.filename}: ${res.status}`);
          await writeFile(destination, Buffer.from(await res.arrayBuffer()));
          return;
        } catch (e) {
          // A reset can also hit mid-body; restart the download.
          if (attempt >= 3) throw e;
        }
      }
    },
  };
}
