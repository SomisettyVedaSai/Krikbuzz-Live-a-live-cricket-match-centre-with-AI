# Assets

| Asset | Origin | Licence |
|---|---|---|
| `frontend/public/models/cricketer.glb` | Made by `tools/build_player_mesh.py` from the MakeHuman base mesh and its CC0 parts, with cricket clothing, pads, gloves and helmet added in code | CC0 source |
| Stadium, crowd, bat, ball, stumps, turf | Drawn in code | MIT, this project |
| Food pictures, logo and app icon | Drawn in code | MIT, this project |
| Stadium sound | Made in the browser | MIT, this project |
| Anek Latin and Anek Devanagari typefaces, by Ek Type | `@fontsource-variable/anek-latin`, `@fontsource-variable/anek-devanagari` | SIL Open Font License 1.1 |
| Icons | `lucide-react` | ISC |
| Match data | Cricsheet, listed in [DATA_SOURCES.md](DATA_SOURCES.md) | ODC-BY 1.0 |

## Player likeness

Every player in 3D uses the same figure in the right team colour, with the right hand and bowling arm where they are known. It is not a likeness of anyone, and the app does not say it is.

No photographs are included. A photo needs two permissions: the photographer's licence, and in many places the player's consent to use their image in a product. Profiles show a shirt in the team's colour with the player's initials.

If you have the rights to a photo:

1. Save it as `frontend/public/players/<name>.webp`, square, about 300 pixels wide.
2. Add it to `PLAYER_PHOTOS` in `frontend/src/lib/photos.ts` with its credit line. The credit is shown on the profile.
3. Add a row to the table above.
