#!/bin/bash
# Run GVHMR (static camera) on every uploaded clip; copy results to /workspace/x/out
cd /workspace/GVHMR
mkdir -p /workspace/x/out
for v in /workspace/x/clips/*.mp4; do
  n=$(basename $v .mp4)
  echo "== $n $(date -u +%T)"
  python tools/demo/demo.py --video=$v -s > /workspace/x/out/$n.log 2>&1 && echo ok || { echo FAIL; tail -20 /workspace/x/out/$n.log; }
  d=outputs/demo/$n
  cp $d/hmr4d_results.pt /workspace/x/out/$n.pt 2>/dev/null
  for m in $d/*.mp4; do cp $m /workspace/x/out/$n-$(basename $m); done
done
ls -la /workspace/x/out
echo EXTRACT-DONE
