# On the pod: GVHMR hmr4d_results.pt -> npz (global SMPL params) for the numpy-only converter.
import glob, os, numpy as np, torch
for p in sorted(glob.glob("/workspace/x/out/*.pt")):
    d = torch.load(p, map_location="cpu")
    g = d["smpl_params_global"]
    out = {k: v.numpy() for k, v in g.items()}
    np.savez(p[:-3] + ".npz", **out)
    print(os.path.basename(p), {k: v.shape for k, v in out.items()})
