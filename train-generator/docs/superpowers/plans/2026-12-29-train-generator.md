# Train generator: plan
Spec: ../specs/2026-12-29-train-generator-design.md

## Global constraints
- SolidCraft is the only geometry source. No second geometry implementation (display-only track scenery is exempt).
- Every compatibility number comes from shared/compat.ts, which cites docs/research/brio-dimensions.md. Never invent one.
- Every body closed; every exported print mesh manifold; no unintended interference between parts.
- Server listens on 127.0.0.1 only; child processes use argument arrays, never a shell string.
- Tests that need SolidCraft run the real CLI, no mocks. Commit after each working step, on main, local only, never push.
- No subagents dispatched by a worker.

## Tasks
1. Foundation: package, shared/spec, shared/compat, shared/catalog, shared/hints, unit tests.
2. SolidCraft model: running gear kit, 14 archetypes, library/*.sc, geometry tests over parameter extremes.
3. Server: build, cache, export endpoints, all export targets, tests.
4. Web app: catalogue, customiser, hints, technical and realistic views, train composer, exports, e2e tests.
5. Independent testing: geometry/fit audit, exports audit (incl. Blender import if bpy installs), UI audit. Fix. Repeat until clean.
6. README, final whole-repo review, handover.
