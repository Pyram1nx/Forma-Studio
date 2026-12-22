# Systainer reference model

`base1.bin` through `base5.bin` and `assembly.bin` are re-encoded parts of the Festool T-Loc Systainers (SYS 1–SYS 5, full size
series) from "Festool T-Loc Systainers Reference Models" (https://www.printables.com/model/237425),
shared on Printables from the GrabCAD model by Ben
(https://grabcad.com/library/festool-systainers-sys-t-loc-1).

It is licensed under **Creative Commons Attribution-NonCommercial-ShareAlike 4.0**
(https://creativecommons.org/licenses/by-nc-sa/4.0/), not under the AGPL that covers the rest of
Forma Studio. Changes: welded, re-oriented to the viewer's frame and quantised by
`scripts/build-systainer-model.mjs`, with crease normals baked, hinge pin mirrored, latch merged,
identical vertices shared and indices reordered and compressed by `scripts/pack-systainer.mjs`,
at full resolution (the parts ship as exported, ~370k
triangles total; the lid's Festool/Tanos lettering is pressed flat and the Reinforcement_Bar part
is skipped — it sits inside the front wall channel and never shows).

Festool, Systainer and T-Loc are trademarks of their owners. Forma Studio is not affiliated with
Festool, Tanos or Shaper Tools.

The homepage preview in `src/landing/hero/systainer.bin` is a simplified derivative under the
same CC BY-NC-SA 4.0 license. `scripts/build-hero-systainer.mjs` reduces the SYS 2 base, lid,
handle and latch, omits the hinge pins and normals, and rounds positions to 1/64 mm.
