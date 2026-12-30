# Local HTTP API (contract between server/ and web/)
Base `http://127.0.0.1:5184`; the Vite dev server (5183) proxies `/api`. In `npm start` the server also serves the built web app.
JSON in and out unless noted. Errors: `{error:{code,message,details?}}` with 4xx/5xx; validation errors: 422, `details` = validateSpec errors.
Requests with a foreign Origin or a Host other than localhost/127.0.0.1 are refused (403). Body limit 1 MB.

- `GET /api/health` -> `{ok, solidcraft:{found, version, path?}, message?}`
- `POST /api/build` `{spec, detail?:'draft'|'fine'}` -> `BuildResult`. A client that disconnects cancels its build if nobody else waits for it.
  `BuildResult = {id, ms, cached, glb:'/api/builds/<id>/model.glb', edges:'/api/builds/<id>/edges.json', parts: PartResult[], warnings:string[]}`
  `PartResult = PartInfo (model/types.ts) & {volume_mm3, bbox:{min,max}, closed}`; node names in the GLB = body names; GLB in metres, Y up, as SolidCraft writes it.
  `edges.json = {bodies:{[body]: number[][]}}`: per body, polylines as flat [x,y,z,...] in model mm, Z up: the model's true edges (smooth tangent edges left out).
- `GET /api/builds/:id/model.glb`, `GET /api/builds/:id/edges.json`
- `GET /api/exports` -> `[{target,label,description,category:'print'|'cnc'|'blender'|'cad', extension, options:[{key,label,type:'number'|'enum'|'boolean',default,min?,max?,values?,help}]}]`
- `POST /api/export` `{spec, target, options?}` -> the file, with Content-Disposition; warnings, if any, URL-encoded JSON array in `X-Export-Warnings`.
  Targets: `print-3mf`, `print-stl` (zip), `step`, `cnc-router` (zip of DXF + SVG, one layer per depth; 422 for ramps and supports), `cnc-profiles` (zip of DXF + SVG), `cnc-layers` (zip, stacked sheets), `blender` (zip), `solidcraft` (.sc), `glb`.
- `POST /api/export-layout` `{layout, target, options?}` -> zip holding one export per different piece, with quantities in a README. A right-handed piece with grooves on
  both sides counts as its left-handed twin.

`spec` is a `PieceSpec` and `layout` a `LayoutSpec`, see shared/spec.ts.

## How web/ and server/ fit together
- The web build goes to `dist/web` (`npm run build`). `server/index.ts` serves it when that folder exists, with `index.html` for unknown non-API paths.
- `npm start` = `npm run build && node server/index.ts`. The server prints one line with its URL. `npm run dev` (web/dev.ts) runs `node server/index.ts` and Vite together.
- `PORT` changes the server port (default 5184).
