# BSP Light Viewer

Explore Star Trek Elite Force II maps and inspect their original light entities. Requires Python 3.9+ and a WebGL 2 browser. No pip or npm dependencies.

Double-click **Start viewer.cmd** on Windows. Keep the console open while viewing and press Ctrl+C there to stop. The launcher uses the default GOG Galaxy installation under Program Files (x86). For another installation run

```powershell
py -3 viewer.py --base "D:\Games\Star Trek Elite Force II\base"
```

The local server binds only to 127.0.0.1 on an available port. Use `--no-browser` to print the address without opening it or `--port 18247` to set the port. The game files stay in the installation. The server indexes installed PK3s and loads only the requested BSP and its referenced textures.

## Explore

Choose a BSP in the header. The default is Starfleet Academy (`m2l1-sfa`). Switching maps opens a fresh view and resets filters. Bookmark the URL to return to that map. Other maps use player starts and multiplayer spawns for camera bookmarks. Some utility maps have no baked lighting.

Drag to look or double-click for mouse capture. WASD flies relative to the camera, Q/E move down/up, Shift accelerates and left Ctrl slows down. Home returns to the starting view. On Academy, this is the atrium. Use **Jump to view** to visit the room with all five spotlights.

Click a diamond to inspect it, or select a nearby light or a numbered entry. F frames the selection. Esc releases mouse capture or deselects. X shows markers through walls. H hides all annotations. Textured, Lightmap and Fullbright share the same camera. Exposure is a display multiplier.

The three scope toggles combine with the three light types. To see just the spots, turn off Point and Sun. The totals count matching lights across the entire map, including those outside the view. Toggling markers leaves the baked lighting intact.

The following counts are for Starfleet Academy.

- World only (236) has NO_ENTITIES, bit 2. Entity only (99) has NO_WORLD, bit 64. The remaining 222 affect both.
- The 547 point lights include six with dangling target references. The compiled sphere light records give those six point type and no direction. Five lights have the SUN flag, bit 8, and are categorized separately even though they have targets.
- Every visible spotlight shows a mint hotspot and amber penumbra. Full cone angles are halved to construct rays ending at the radial cutoff. Selecting one also marks the start distance. Point light selection shows the two distance spheres in the same colors. Geometry can occlude sections of the wireframes. X-ray reveals the full envelopes.
- Numbers in the picker start at 1 in light order. Raw properties include the zero-based index in the complete entity lump. Omitted colors default to white. Distances are map units.

## Implementation and limits

The Python loader reads version 20 EF2 BSP lumps, including original RGB lightmaps, compiled vertices and indices, and visible brush models at their initial positions. The browser tessellates quadratic patches, decodes DXT3 textures, and draws the lightmap pages as a texture array. Surfaces without pages use vertex color. An ID pass tests the visible diamond under the pointer.

This is a static map inspector. It approximates glass, vegetation, sky and shader materials. It does not run scripts, load external character models, reproduce multipass effects, rebake lights or simulate runtime model lighting. The sky portal uses a flat background. Flight ignores collision and Fly to may land behind geometry. Use X-ray or move the camera if needed.
