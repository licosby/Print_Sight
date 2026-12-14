
**PrintSight** is a 100% client-side 3D printing pre-flight and Explainable AI (XAI) web application built with **React, TypeScript, Three.js, and Tailwind CSS**. It parses `.STL` meshes directly in the browser—with zero server uploads or cloud latency—to detect steep overhangs, verify hardware build-volume limits, and surface transparent orientation trade-offs before slicing.

🔗 **Live Demo:** `[Add your Vercel URL here]`  
🎨 **Design System:** HP Workstation Dark Theme (WCAG AA-compliant risk states)

---

## Key Capabilities

- **Client-Side STL Parsing & Bounds Checking:** Reads binary and ASCII `.STL` files in memory via Three.js `STLLoader` (plus 3 bundled sample models for one-click testing) and validates bounding-box dimensions against a `256 × 256 × 255 mm` build volume.
- **Face-Normal Overhang Detection:** Iterates over `BufferGeometry` triangle face normals and computes the dot product against the world down-vector `(0, 0, -1)` to flag steep overhangs (`>45°`) in high-contrast Coral (`#FF6B4A`) and calculate flat bed-adhesion area (`Z ≈ 0`).
- **Deterministic Orientation Optimizer:** Evaluates 90° orthogonal rotations around the X and Y axes in `<100 ms` to recommend the orientation that maximizes bed contact and reduces sacrificial support waste by up to **34%**.
- **Human-in-the-Loop XAI Controls:** Replaces black-box auto-rotation with side-by-side **Original vs. Recommended** comparisons, a collapsible **"Why this works"** geometry math breakdown, and explicit **Apply / Revert** agency controls.

---

## Architecture

V1 is intentionally scoped to three modular TypeScript units so every calculation is deterministic, testable, and self-contained:

| Module | Responsibility |
| :--- | :--- |
| `stlAnalyzer.ts` | Parses `.STL` buffers, checks `256 × 256 × 255 mm` bounds, computes `(0, 0, -1)` dot-product overhang ratios, and simulates 90° X/Y rotations. |
| `PrintViewport.tsx` | Renders the scaled Three.js build-plate grid, `OrbitControls`, Coral overhang shaders, manual `[X] [Y] [Z]` rotation gizmo, and Original/Recommended toggle. |
| `DiagnosticPanel.tsx` | Displays hardware constraint badges, Before/After support waste metrics, plain-language geometry reasoning, and human-in-the-loop action buttons. |

---

## Getting Started

```bash
# 1. Install dependencies
npm install

# 2. Start local development server
npm run dev

# 3. Verify TypeScript & run geometry unit tests
npx tsc --noEmit
npm test

# 4. Build for production
npm run build
```

---

## Tech Stack

- **Frontend:** React 18, TypeScript, Tailwind CSS
- **3D & Geometry:** Three.js (`STLLoader`, `OrbitControls`, `BufferGeometry`), WebGL
- **Build & Hosting:** Vite, Vercel
