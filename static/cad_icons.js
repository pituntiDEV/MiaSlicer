/**
 * MiaCAD Fusion-Style Vector SVG Icon Library
 * Iconos vectoriales técnicos de ingeniería (estilo Autodesk Fusion 360) en lugar de emojis genéricos.
 */

const ICONS = {
  // ---- SOLID CREATE ----
  create_sketch: `
    <rect x="3" y="5" width="14" height="14" rx="2" fill="#dbeafe" stroke="#2563eb" stroke-width="1.8"/>
    <path d="M13.5 3.5l7 7-8.5 8.5H5v-7l8.5-8.5z" fill="#fff" stroke="#1e293b" stroke-width="1.6" stroke-linejoin="round"/>
    <path d="M11.8 5.2l5 5" stroke="#16a34a" stroke-width="1.8"/>
    <circle cx="19" cy="18" r="3.2" fill="#16a34a"/><path d="M19 16.4v3.2M17.4 18h3.2" stroke="#fff" stroke-width="1.4" stroke-linecap="round"/>
  `,
  extrude: `
    <path d="M4 15l8 4 8-4v-5l-8 4-8-4v5z" fill="#93c5fd" stroke="#1d4ed8" stroke-width="1.5" stroke-linejoin="round"/>
    <path d="M4 10l8-4 8 4-8 4-8-4z" fill="#dbeafe" stroke="#1d4ed8" stroke-width="1.5" stroke-linejoin="round"/>
    <path d="M12 10V2.5M9 5.5L12 2.5l3 3" fill="none" stroke="#2563eb" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
  `,
  revolve: `
    <path d="M12 3v18" stroke="#2563eb" stroke-width="1.5" stroke-dasharray="2.5 2"/>
    <path d="M12 6h5l2 3-2 3 2 3-2 3h-5" fill="#bfdbfe" stroke="#1d4ed8" stroke-width="1.6" stroke-linejoin="round"/>
    <path d="M5 12c0 3.2 3.1 5.5 7 5.5 2.5 0 4.8-1 6-2.5" fill="none" stroke="#f97316" stroke-width="1.8" stroke-linecap="round"/>
    <path d="M6.8 9.8L4.8 12l2.6 1.2" fill="none" stroke="#f97316" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>
  `,
  loft: `
    <ellipse cx="12" cy="18.5" rx="7.5" ry="2.8" fill="#bfdbfe" stroke="#1d4ed8" stroke-width="1.6"/>
    <ellipse cx="12" cy="5.5" rx="4.2" ry="1.9" fill="#dbeafe" stroke="#1d4ed8" stroke-width="1.6"/>
    <path d="M4.5 18.5L7.8 5.5M19.5 18.5L16.2 5.5" stroke="#1d4ed8" stroke-width="1.6"/>
  `,
  hole: `
    <path d="M3 6h18v12H3z" fill="#e2e8f0" stroke="#334155" stroke-width="1.5" stroke-linejoin="round"/>
    <path d="M6.5 6l2.5 3.5V18h6V9.5L17.5 6" fill="#fff" stroke="#dc2626" stroke-width="1.7" stroke-linejoin="round"/>
    <path d="M12 2.5v19" stroke="#2563eb" stroke-width="1.2" stroke-dasharray="2 2"/>
  `,
  primitives: `
    <path d="M12 3l8 4.5v9L12 21l-8-4.5v-9L12 3z" fill="#dbeafe" stroke="#1d4ed8" stroke-width="1.6" stroke-linejoin="round"/>
    <path d="M12 12l8-4.5M12 12v9M12 12L4 7.5" stroke="#1d4ed8" stroke-width="1.5"/>
  `,

  // ---- SOLID MODIFY ----
  shell: `
    <path d="M4 8l8-4 8 4v9l-8 4-8-4V8z" fill="#bfdbfe" stroke="#1d4ed8" stroke-width="1.6" stroke-linejoin="round"/>
    <path d="M7 8.3l5-2.5 5 2.5-5 2.5-5-2.5z" fill="#fff" stroke="#1e293b" stroke-width="1.5" stroke-linejoin="round"/>
    <path d="M12 10.8V21" stroke="#1d4ed8" stroke-width="1.4"/>
  `,
  fillet_3d: `
    <path d="M4 19V9c0-2.8 2.2-5 5-5h11" fill="none" stroke="#334155" stroke-width="1.8" stroke-linecap="round"/>
    <path d="M4 19h16v-8h-7c-1.7 0-3-1.3-3-3V4" fill="#dbeafe" stroke="#2563eb" stroke-width="1.7" stroke-linejoin="round"/>
    <path d="M9.5 4.2c-3 0-5.3 2.3-5.3 5.3" fill="none" stroke="#2563eb" stroke-width="2.4" stroke-linecap="round"/>
  `,
  chamfer: `
    <path d="M4 19h16V5h-9L4 12v7z" fill="#dbeafe" stroke="#1e293b" stroke-width="1.6" stroke-linejoin="round"/>
    <path d="M4 12L11 5" stroke="#2563eb" stroke-width="2.6" stroke-linecap="round"/>
  `,
  press_pull: `
    <rect x="4" y="9" width="11" height="11" rx="1.6" fill="#dbeafe" stroke="#1d4ed8" stroke-width="1.6"/>
    <path d="M13 11l6-6M15 5h4v4" fill="none" stroke="#2563eb" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
  `,
  move: `
    <path d="M12 3v18M3 12h18" stroke="#2563eb" stroke-width="1.8" stroke-linecap="round"/>
    <path d="M9.5 5.5L12 3l2.5 2.5M9.5 18.5L12 21l2.5-2.5M5.5 9.5L3 12l2.5 2.5M18.5 9.5L21 12l-2.5 2.5" fill="none" stroke="#1d4ed8" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>
  `,
  scale: `
    <rect x="4" y="11" width="8" height="8" rx="1.3" fill="#bfdbfe" stroke="#1d4ed8" stroke-width="1.5"/>
    <rect x="4" y="4" width="16" height="15" rx="1.8" fill="none" stroke="#2563eb" stroke-width="1.6" stroke-dasharray="3 2"/>
    <path d="M12 11l7-6M15.5 5H19v3.5" fill="none" stroke="#f97316" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
  `,
  split_body: `
    <path d="M4 9l8-4 8 4v9l-8 4-8-4V9z" fill="#dbeafe" stroke="#1d4ed8" stroke-width="1.5"/>
    <path d="M3 14.5l18-5" stroke="#e11d48" stroke-width="2.2" stroke-dasharray="3 2" stroke-linecap="round"/>
  `,
  torus: `
    <ellipse cx="12" cy="12.5" rx="9" ry="5.5" fill="#dbeafe" stroke="#1d4ed8" stroke-width="1.7"/>
    <ellipse cx="12" cy="12.5" rx="4" ry="2.2" fill="#fff" stroke="#1d4ed8" stroke-width="1.5"/>
  `,
  combine: `
    <rect x="3" y="8" width="11" height="11" rx="1.8" fill="#bfdbfe" stroke="#1d4ed8" stroke-width="1.6"/>
    <rect x="10" y="5" width="11" height="11" rx="1.8" fill="#fecdd3" fill-opacity="0.8" stroke="#e11d48" stroke-width="1.6"/>
  `,
  pattern_circ: `
    <circle cx="12" cy="12" r="7.5" fill="none" stroke="#64748b" stroke-width="1.3" stroke-dasharray="2.5 2"/>
    <circle cx="12" cy="4.5" r="2.2" fill="#2563eb"/>
    <circle cx="19.5" cy="12" r="2.2" fill="#93c5fd" stroke="#2563eb" stroke-width="1.3"/>
    <circle cx="12" cy="19.5" r="2.2" fill="#93c5fd" stroke="#2563eb" stroke-width="1.3"/>
    <circle cx="4.5" cy="12" r="2.2" fill="#93c5fd" stroke="#2563eb" stroke-width="1.3"/>
  `,
  mirror_3d: `
    <path d="M12 3v18" stroke="#f97316" stroke-width="1.7" stroke-dasharray="3 2"/>
    <path d="M3 16l6-9v9H3z" fill="#2563eb" stroke="#1d4ed8" stroke-width="1.4" stroke-linejoin="round"/>
    <path d="M21 16l-6-9v9h6z" fill="#bfdbfe" stroke="#1d4ed8" stroke-width="1.4" stroke-linejoin="round"/>
  `,

  // ---- CONSTRUCT ----
  offset_plane: `
    <path d="M3 16l6-4h12l-6 4H3z" fill="#e2e8f0" stroke="#64748b" stroke-width="1.4" stroke-linejoin="round"/>
    <path d="M3 9l6-4h12l-6 4H3z" fill="#fed7aa" stroke="#ea580c" stroke-width="1.7" stroke-linejoin="round"/>
    <path d="M12 14V7.5M10 9.5l2-2 2 2" fill="none" stroke="#ea580c" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>
  `,
  midplane: `
    <path d="M3 19l5-3h13l-5 3H3z" fill="#e2e8f0" stroke="#64748b" stroke-width="1.3"/>
    <path d="M3 8l5-3h13l-5 3H3z" fill="#e2e8f0" stroke="#64748b" stroke-width="1.3"/>
    <path d="M3 13.5l5-3h13l-5 3H3z" fill="#fed7aa" stroke="#ea580c" stroke-width="1.8" stroke-linejoin="round"/>
  `,

  // ---- INSPECT ----
  measure: `
    <path d="M3 15.5L15.5 3l5.5 5.5L8.5 21 3 15.5z" fill="#fef3c7" stroke="#b45309" stroke-width="1.6" stroke-linejoin="round"/>
    <path d="M7.5 11l2 2M10.5 8l2 2M13.5 5l2 2" stroke="#b45309" stroke-width="1.5" stroke-linecap="round"/>
  `,
  section: `
    <path d="M4 9l8-4 8 4v9l-8 4-8-4V9z" fill="#dbeafe" stroke="#1d4ed8" stroke-width="1.5"/>
    <path d="M12 5l8 4v9l-8 4V5z" fill="#fed7aa" stroke="#ea580c" stroke-width="1.6"/>
    <path d="M12 2.5v19.5" stroke="#dc2626" stroke-width="1.8" stroke-dasharray="3 2"/>
  `,
  csg: `
    <circle cx="12" cy="12" r="4.2" fill="#dbeafe" stroke="#2563eb" stroke-width="1.7"/>
    <path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M18.7 5.3l-2.1 2.1M7.4 16.6l-2.1 2.1" stroke="#1d4ed8" stroke-width="1.8" stroke-linecap="round"/>
  `,

  // ---- SKETCH CREATE ----
  select: `
    <path d="M6 3l12 9.5-5.5 1.1L9.5 20 6 3z" fill="#fff" stroke="#1e293b" stroke-width="1.8" stroke-linejoin="round"/>
  `,
  line: `
    <path d="M5 19L19 5" stroke="#1d4ed8" stroke-width="2" stroke-linecap="round"/>
    <circle cx="5" cy="19" r="2.6" fill="#fff" stroke="#2563eb" stroke-width="1.7"/>
    <circle cx="19" cy="5" r="2.6" fill="#fff" stroke="#2563eb" stroke-width="1.7"/>
  `,
  rect: `
    <rect x="4.5" y="6" width="15" height="12" fill="#dbeafe" stroke="#1d4ed8" stroke-width="1.8"/>
    <circle cx="4.5" cy="6" r="2.3" fill="#fff" stroke="#2563eb" stroke-width="1.6"/>
    <circle cx="19.5" cy="18" r="2.3" fill="#fff" stroke="#2563eb" stroke-width="1.6"/>
  `,
  circle: `
    <circle cx="12" cy="12" r="8" fill="#dbeafe" stroke="#1d4ed8" stroke-width="1.8"/>
    <circle cx="12" cy="12" r="2.2" fill="#fff" stroke="#2563eb" stroke-width="1.7"/>
  `,
  arc: `
    <path d="M4.5 17A10.5 10.5 0 0 1 19.5 7" fill="none" stroke="#1d4ed8" stroke-width="2" stroke-linecap="round"/>
    <circle cx="4.5" cy="17" r="2.2" fill="#fff" stroke="#2563eb" stroke-width="1.6"/>
    <circle cx="10.5" cy="9.2" r="2.2" fill="#fff" stroke="#2563eb" stroke-width="1.6"/>
    <circle cx="19.5" cy="7" r="2.2" fill="#fff" stroke="#2563eb" stroke-width="1.6"/>
  `,
  spline: `
    <path d="M3.5 18C6.5 6 11 20 14.5 10.5S19 5 20.5 6" fill="none" stroke="#1d4ed8" stroke-width="2" stroke-linecap="round"/>
    <circle cx="3.5" cy="18" r="2.2" fill="#fff" stroke="#16a34a" stroke-width="1.7"/>
    <circle cx="10" cy="13.5" r="2.2" fill="#fff" stroke="#16a34a" stroke-width="1.7"/>
    <circle cx="15" cy="10" r="2.2" fill="#fff" stroke="#16a34a" stroke-width="1.7"/>
    <circle cx="20.5" cy="6" r="2.2" fill="#fff" stroke="#16a34a" stroke-width="1.7"/>
  `,
  slot: `
    <rect x="3.5" y="7.5" width="17" height="9" rx="4.5" fill="#dbeafe" stroke="#1d4ed8" stroke-width="1.8"/>
    <circle cx="8" cy="12" r="1.7" fill="#2563eb"/>
    <circle cx="16" cy="12" r="1.7" fill="#2563eb"/>
    <path d="M8 12h8" stroke="#60a5fa" stroke-width="1.2" stroke-dasharray="2 1.5"/>
  `,
  polygon: `
    <polygon points="12,3.5 19.5,7.8 19.5,16.2 12,20.5 4.5,16.2 4.5,7.8" fill="#dbeafe" stroke="#1d4ed8" stroke-width="1.8" stroke-linejoin="round"/>
    <circle cx="12" cy="12" r="1.8" fill="#2563eb"/>
  `,
  dim: `
    <path d="M4 18V7M20 18V7" stroke="#334155" stroke-width="1.6" stroke-linecap="round"/>
    <path d="M5 10.5h14M7.5 8.2L5 10.5l2.5 2.3M16.5 8.2L19 10.5l-2.5 2.3" fill="none" stroke="#2563eb" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>
    <text x="12" y="19" text-anchor="middle" font-size="7" font-weight="900" fill="#1d4ed8" font-family="sans-serif">mm</text>
  `,
  project: `
    <path d="M3 16.5l5-3.5h13l-5 3.5H3z" fill="#f3e8ff" stroke="#9333ea" stroke-width="1.6" stroke-linejoin="round"/>
    <rect x="6.5" y="4" width="11" height="5" rx="1" fill="#dbeafe" stroke="#1d4ed8" stroke-width="1.5"/>
    <path d="M8 9.5v4.5M16 9.5v4.5M6.5 12.2l1.5 1.8 1.5-1.8M14.5 12.2l1.5 1.8 1.5-1.8" fill="none" stroke="#9333ea" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
  `,

  // ---- SKETCH MODIFY ----
  trim: `
    <path d="M4 18L13 9" stroke="#1d4ed8" stroke-width="2" stroke-linecap="round"/>
    <path d="M13 9l6-6" stroke="#ef4444" stroke-width="2" stroke-dasharray="2.5 2" stroke-linecap="round"/>
    <path d="M8 5l11 11" stroke="#475569" stroke-width="1.5"/>
    <circle cx="17.5" cy="18.5" r="2.2" fill="none" stroke="#dc2626" stroke-width="1.6"/>
    <circle cx="11.5" cy="18.5" r="2.2" fill="none" stroke="#dc2626" stroke-width="1.6"/>
  `,
  fillet_2d: `
    <path d="M4 19V11a7 7 0 0 1 7-7h9" fill="none" stroke="#1d4ed8" stroke-width="2" stroke-linecap="round"/>
    <path d="M4 11V4h7" fill="none" stroke="#94a3b8" stroke-width="1.3" stroke-dasharray="2 2"/>
    <circle cx="11" cy="11" r="1.8" fill="#2563eb"/>
  `,
  offset: `
    <rect x="3.5" y="4.5" width="12.5" height="12.5" rx="2" fill="none" stroke="#1d4ed8" stroke-width="1.8"/>
    <rect x="8" y="8.5" width="12.5" height="12.5" rx="2" fill="none" stroke="#f97316" stroke-width="1.8" stroke-dasharray="3 2"/>
  `,
  construction: `
    <path d="M4 19L20 5" stroke="#ea580c" stroke-width="2.2" stroke-dasharray="4 3" stroke-linecap="round"/>
    <circle cx="4" cy="19" r="2" fill="#fed7aa" stroke="#ea580c" stroke-width="1.5"/>
    <circle cx="20" cy="5" r="2" fill="#fed7aa" stroke="#ea580c" stroke-width="1.5"/>
  `,

  // ---- CONSTRAINTS (FUSION 360 EXACT GLYPHS) ----
  c_hv: `
    <path d="M4 17h16M12 4v10" stroke="#1d4ed8" stroke-width="2.2" stroke-linecap="round"/>
    <path d="M9 14h6" stroke="#f97316" stroke-width="1.8" stroke-linecap="round"/>
  `,
  c_coincident: `
    <path d="M5 12h14M12 5v14" stroke="#94a3b8" stroke-width="1.4"/>
    <path d="M7.5 7.5l9 9M16.5 7.5l-9 9" stroke="#1d4ed8" stroke-width="2.2" stroke-linecap="round"/>
  `,
  c_perp: `
    <path d="M4 19h16M12 19V5" stroke="#1d4ed8" stroke-width="2.2" stroke-linecap="round"/>
    <path d="M12 14h5v5" fill="none" stroke="#2563eb" stroke-width="1.5"/>
  `,
  c_parallel: `
    <path d="M6 19L13 5M12 19l7-14" stroke="#1d4ed8" stroke-width="2.2" stroke-linecap="round"/>
  `,
  c_equal: `
    <path d="M5 9h14M5 15h14" stroke="#1d4ed8" stroke-width="2.4" stroke-linecap="round"/>
  `,
  c_midpoint: `
    <path d="M4 18L20 18" stroke="#64748b" stroke-width="1.8" stroke-linecap="round"/>
    <polygon points="12,6 18,16.5 6,16.5" fill="#dbeafe" stroke="#1d4ed8" stroke-width="1.9" stroke-linejoin="round"/>
  `,
  c_concentric: `
    <circle cx="12" cy="12" r="8" fill="none" stroke="#1d4ed8" stroke-width="1.9"/>
    <circle cx="12" cy="12" r="4" fill="#dbeafe" stroke="#2563eb" stroke-width="1.9"/>
  `,
  c_tangent: `
    <circle cx="10.5" cy="13.5" r="6" fill="#dbeafe" stroke="#1d4ed8" stroke-width="1.8"/>
    <path d="M6 5l14 9" stroke="#2563eb" stroke-width="2.1" stroke-linecap="round"/>
  `,
  c_fix: `
    <rect x="6" y="11" width="12" height="9" rx="2" fill="#dcfce7" stroke="#15803d" stroke-width="1.8"/>
    <path d="M8.5 11V8a3.5 3.5 0 0 1 7 0v3" fill="none" stroke="#15803d" stroke-width="1.9" stroke-linecap="round"/>
  `,

  // ---- GENERAL UI (UNDO / REDO / EYE / SHORTCUTS / CHECK / PLAYBACK) ----
  undo: `<path d="M9 7L4 12l5 5M4 12h11a5 5 0 0 1 0 10h-2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`,
  redo: `<path d="M15 7l5 5-5 5M20 12H9a5 5 0 0 0 0 10h2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`,
  eye_open: `<path d="M2 12s3.8-6 10-6 10 6 10 6-3.8 6-10 6-10-6-10-6z" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="12" cy="12" r="2.8" fill="currentColor"/>`,
  eye_off: `<path d="M3 3l18 18M10.6 10.7a2.5 2.5 0 0 0 2.8 2.8M6.5 6.6C4 8.3 2 12 2 12s3.8 6 10 6c1.9 0 3.6-.5 5-1.3M9.9 5.3A10.7 10.7 0 0 1 12 5c6.2 0 10 7 10 7a16.5 16.5 0 0 1-3.1 3.9" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>`,
  check: `<path d="M4.5 12.5l5 5 10-11" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>`,
  keyboard: `<rect x="2.5" y="5.5" width="19" height="13" rx="2.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M6 10h2M10 10h2M14 10h2M18 10h0M7 14h10" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>`,
  fit: `<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><circle cx="12" cy="12" r="2.5" fill="currentColor"/>`,
  save: `<path d="M5 4h11l4 4v12H4V4h1z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M8 4v5h7V4M8 20v-6h8v6" fill="none" stroke="currentColor" stroke-width="1.6"/>`,
  sketch_tile: `<rect x="3.5" y="4.5" width="17" height="15" rx="2" fill="#dbeafe" stroke="#2563eb" stroke-width="1.8"/><path d="M7 15l4-7 6 7H7z" fill="#93c5fd" stroke="#1d4ed8" stroke-width="1.5" stroke-linejoin="round"/>`,
  cut_tile: `<path d="M4 15l8 4 8-4v-5l-8 4-8-4v5z" fill="#fecdd3" stroke="#e11d48" stroke-width="1.6"/><path d="M12 3v9M9 9l3 3 3-3" fill="none" stroke="#dc2626" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`,
  trash: `<path d="M5 7h14M9 7V4.5h6V7M7 7l1 13h8l1-13" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>`,
  copy: `<rect x="8" y="8" width="11" height="12" rx="1.8" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M16 8V5.5A1.5 1.5 0 0 0 14.5 4h-8A1.5 1.5 0 0 0 5 5.5v9A1.5 1.5 0 0 0 6.5 16H8" fill="none" stroke="currentColor" stroke-width="1.7"/>`,

  // ---- FUSION 360 VIEWPORT VISUAL STYLES, X-RAY, APPEARANCE & NAVIGATION ----
  vs_shaded_edges: `
    <path d="M12 3.2L20 7.4v9.2L12 20.8 4 16.6V7.4L12 3.2z" fill="#cbd5e1" stroke="#0f172a" stroke-width="1.8" stroke-linejoin="round"/>
    <path d="M12 3.2L20 7.4 12 11.6 4 7.4 12 3.2z" fill="#e2e8f0" stroke="#0f172a" stroke-width="1.5" stroke-linejoin="round"/>
    <path d="M12 11.6v9.2" stroke="#0f172a" stroke-width="1.7"/>
  `,
  vs_shaded: `
    <path d="M12 3.2L20 7.4v9.2L12 20.8 4 16.6V7.4L12 3.2z" fill="#94a3b8"/>
    <path d="M12 3.2L20 7.4 12 11.6 4 7.4 12 3.2z" fill="#e2e8f0"/>
    <path d="M12 11.6L20 7.4v9.2L12 20.8v-9.2z" fill="#64748b"/>
  `,
  vs_xray: `
    <path d="M12 3.2L20 7.4v9.2L12 20.8 4 16.6V7.4L12 3.2z" fill="#bae6fd" fill-opacity="0.45" stroke="#0284c7" stroke-width="1.7" stroke-linejoin="round"/>
    <path d="M12 3.2v9M4 16.6l8-4.4 8 4.4" fill="none" stroke="#0369a1" stroke-width="1.4" stroke-dasharray="2.2 1.8"/>
    <path d="M4 7.4l8 4.2 8-4.2M12 11.6v9.2" fill="none" stroke="#0284c7" stroke-width="1.6"/>
  `,
  vs_hidden: `
    <path d="M12 3.2L20 7.4v9.2L12 20.8 4 16.6V7.4L12 3.2z" fill="#cbd5e1" stroke="#1e293b" stroke-width="1.7" stroke-linejoin="round"/>
    <path d="M4 7.4l8 4.2 8-4.2M12 11.6v9.2" fill="none" stroke="#1e293b" stroke-width="1.6"/>
    <path d="M12 3.2v9M4 16.6l8-4.4 8 4.4" fill="none" stroke="#475569" stroke-width="1.4" stroke-dasharray="2 2"/>
  `,
  vs_wireframe: `
    <path d="M12 3.2L20 7.4v9.2L12 20.8 4 16.6V7.4L12 3.2z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/>
    <path d="M4 7.4l8 4.2 8-4.2M12 11.6v9.2M12 3.2v9M4 16.6l8-4.4 8 4.4" fill="none" stroke="currentColor" stroke-width="1.35"/>
  `,
  appearance: `
    <circle cx="12" cy="12" r="8.5" fill="url(#f360-steel)" stroke="currentColor" stroke-width="1.6"/>
    <defs><linearGradient id="f360-steel" x1="4" y1="4" x2="20" y2="20" gradientUnits="userSpaceOnUse"><stop stop-color="#f8fafc"/><stop offset="0.5" stop-color="#94a3b8"/><stop offset="1" stop-color="#334155"/></linearGradient></defs>
    <path d="M8.5 8.5a4.5 4.5 0 0 1 5.5-.6" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round"/>
  `,
  environment: `
    <circle cx="12" cy="12" r="4.2" fill="#fbbf24" stroke="#d97706" stroke-width="1.5"/>
    <path d="M12 3v2.4M12 18.6V21M3 12h2.4M18.6 12H21M5.6 5.6l1.7 1.7M16.7 16.7l1.7 1.7M18.4 5.6l-1.7 1.7M7.3 16.7l-1.7 1.7" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>
  `,
  grid_cad: `
    <rect x="3.5" y="3.5" width="17" height="17" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.6"/>
    <path d="M9.2 3.5v17M14.8 3.5v17M3.5 9.2h17M3.5 14.8h17" stroke="currentColor" stroke-width="1.3"/>
  `,
  ortho_cam: `
    <rect x="4" y="6" width="11" height="11" rx="1" fill="none" stroke="currentColor" stroke-width="1.7"/>
    <path d="M9 6l5-3h6v11l-5 3" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>
  `,
  home_view: `
    <path d="M4 11.2L12 4l8 7.2V20h-5.2v-5.2H9.2V20H4v-8.8z" fill="currentColor"/>
  `,
};

export function cadIcon(name, size = 19) {
  const inner = ICONS[name] || ICONS.primitives;
  return `<svg class="f360-svg" width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true">${inner}</svg>`;
}
