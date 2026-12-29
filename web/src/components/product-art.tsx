/**
 * ProductArt — a food drawn as the thing you'd pick up. Every shape stands on
 * the bottom edge of a 100×110 box, so a row of them sits level on a shelf.
 * Shading is plain black/white overlays: the same art works on any backdrop.
 */

import { memo, type ReactNode } from "react"

import { lookOf, type Look, type Shape, type Lookable } from "@/lib/product"

const SHADE = "rgba(0,0,0,.14)"
const SHADE_SOFT = "rgba(0,0,0,.07)"
const LIGHT = "rgba(255,255,255,.38)"
const LEAF = "#4c8f3a"

/** Ink that reads on a given label colour. */
function inkOn(hex: string) {
  const n = parseInt(hex.slice(1), 16)
  const luma = 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)
  return luma > 150 ? "#22261f" : "#ffffff"
}

/** Words set as large as the label allows, stacked and centred on (x, y). */
function Print({ words, x, y, w, h, on }: { words: string[]; x: number; y: number; w: number; h: number; on: string }) {
  if (words.length === 0) return null
  const longest = Math.max(...words.map((word) => word.length))
  const size = Math.min(w / (longest * 0.6), h / (words.length * 1.05), 15)
  const top = y - ((words.length - 1) * size * 1.05) / 2
  return (
    <text textAnchor="middle" fill={inkOn(on)} fontSize={size} fontWeight={700} letterSpacing="-.02em">
      {words.map((word, i) => (
        <tspan key={i} x={x} y={top + i * size * 1.05 + size * 0.34}>{word}</tspan>
      ))}
    </text>
  )
}

const DOTS = [[34, 98], [50, 99], [66, 98], [42, 85], [58, 85], [50, 73], [26, 88], [74, 88]]

const SHAPES: Record<Shape, (look: Look) => ReactNode> = {
  // ── Produce ──
  round: ({ a, b }) => (
    <>
      <path d="M50 46C30 38 14 52 14 74c0 20 14 34 26 34 5 0 6-2 10-2s5 2 10 2c12 0 26-14 26-34 0-22-16-36-36-28Z" fill={a} />
      <path d="M62 46c14 2 24 13 24 28 0 20-14 34-26 34-4 0-5-1-7-2 14-6 22-34 9-60Z" fill={b} opacity=".55" />
      <ellipse cx="30" cy="64" rx="6" ry="10" fill={LIGHT} transform="rotate(20 30 64)" />
      <path d="M50 48c-1-8 1-14 5-19" stroke="#6b4a2b" strokeWidth="3.5" strokeLinecap="round" fill="none" />
      <path d="M53 38c6-10 16-11 23-8-4 9-13 13-23 8Z" fill={LEAF} />
    </>
  ),
  citrus: ({ a, b }) => (
    <>
      <circle cx="38" cy="76" r="32" fill={a} />
      <ellipse cx="25" cy="62" rx="6" ry="9" fill={LIGHT} transform="rotate(35 25 62)" />
      <circle cx="71" cy="83" r="25" fill={a} />
      <circle cx="71" cy="83" r="21.5" fill="#fff8e6" />
      <circle cx="71" cy="83" r="19" fill={b} />
      {[0, 45, 90, 135].map((deg) => (
        <path key={deg} d="M52 83h38" stroke="#fff8e6" strokeWidth="1.8" transform={`rotate(${deg} 71 83)`} />
      ))}
    </>
  ),
  banana: ({ a, b }) => (
    <>
      <path d="M20 40c-4 34 20 66 62 64 6 0 9-6 4-9C62 88 42 70 36 38Z" fill={a} />
      <path d="M36 36c0 32 18 54 52 58 4-5 2-8-3-10C64 78 52 62 49 36Z" fill={a} />
      <path d="M36 38c4 30 22 48 50 57" stroke={b} strokeWidth="1.6" opacity=".5" fill="none" />
      <path d="M19 42c2-8 8-12 11-20h9c0 6 5 10 11 16-8 6-22 8-31 4Z" fill={b} />
      <path d="M26 54c4 18 14 31 28 39" stroke={LIGHT} strokeWidth="4" strokeLinecap="round" fill="none" />
    </>
  ),
  pear: ({ a, b }) => (
    <>
      <path d="M50 28c12 0 14 12 16 24 3 14 16 18 16 34 0 14-14 22-32 22s-32-8-32-22c0-16 13-20 16-34 2-12 4-24 16-24Z" fill={a} />
      <path d="M58 30c6 4 7 13 8 22 3 14 16 18 16 34 0 14-12 21-27 22 22-16 14-46 3-78Z" fill={SHADE_SOFT} />
      <ellipse cx="33" cy="80" rx="6" ry="11" fill={LIGHT} transform="rotate(14 33 80)" />
      <path d="M50 30c0-7 2-12 6-15" stroke={b} strokeWidth="3.5" strokeLinecap="round" fill="none" />
    </>
  ),
  avocado: ({ a, b }) => (
    <>
      <path d="M50 24c16 0 18 16 23 30 4 10 9 16 9 28 0 16-14 26-32 26S18 98 18 82c0-12 5-18 9-28 5-14 7-30 23-30Z" fill={a} />
      <path d="M50 32c11 0 13 13 17 26 3 9 8 14 8 24 0 11-11 19-25 19s-25-8-25-19c0-10 5-15 8-24 4-13 6-26 17-26Z" fill={b} />
      <circle cx="50" cy="80" r="14" fill="#8a5a33" /><circle cx="45" cy="75" r="4" fill={LIGHT} />
    </>
  ),
  berries: ({ a, b }) => (
    <>
      {DOTS.map(([x, y], i) => (
        <g key={i}>
          <circle cx={x} cy={y} r="10.5" fill={i % 2 ? a : b} />
          <circle cx={x - 3.5} cy={y - 3.5} r="2.6" fill={LIGHT} />
        </g>
      ))}
      <path d="M50 64c-2-12 6-18 16-18-1 10-6 17-16 18Z" fill={LEAF} />
    </>
  ),
  strawberry: ({ a, b }) => (
    <>
      <path d="M50 108C34 100 16 80 18 60c2-14 18-18 32-12 14-6 30-2 32 12 2 20-16 40-32 48Z" fill={a} />
      {[[34, 66], [50, 70], [66, 66], [42, 82], [58, 82], [50, 95]].map(([x, y]) => (
        <ellipse key={`${x}${y}`} cx={x} cy={y} rx="1.6" ry="2.8" fill="#fbe3a0" />
      ))}
      <path d="M50 52c-8 6-18 6-26 0 6-6 12-8 18-8-2-4-2-8 0-12l8 8 8-8c2 4 2 8 0 12 6 0 12 2 18 8-8 6-18 6-26 0Z" fill={b} />
    </>
  ),
  grapes: ({ a, b }) => (
    <>
      {[[30, 54], [46, 52], [62, 53], [74, 60], [36, 68], [52, 67], [67, 72], [43, 82], [59, 84], [51, 97]].map(([x, y], i) => (
        <g key={i}><circle cx={x} cy={y} r="10.5" fill={a} /><circle cx={x} cy={y} r="10.5" fill={i % 3 ? "none" : SHADE_SOFT} /><circle cx={x - 3} cy={y - 4} r="2.8" fill={LIGHT} /></g>
      ))}
      <path d="M50 46V28" stroke="#7a5a30" strokeWidth="3.5" strokeLinecap="round" />
      <path d="M52 40c4-14 18-18 30-12-4 12-16 18-30 12Z" fill={b} />
    </>
  ),
  cherries: ({ a, b }) => (
    <>
      <path d="M32 78C34 56 46 38 62 26M70 82C72 62 70 44 62 26" stroke={b} strokeWidth="3" fill="none" strokeLinecap="round" />
      <path d="M62 27c8-9 20-8 26-3-6 8-17 10-26 3Z" fill={b} />
      <circle cx="31" cy="89" r="19" fill={a} /><circle cx="70" cy="90" r="18" fill={a} />
      <circle cx="25" cy="82" r="4.5" fill={LIGHT} /><circle cx="64" cy="83" r="4.5" fill={LIGHT} />
    </>
  ),
  pineapple: ({ a, b }) => (
    <>
      <path d="M50 46C44 34 34 30 26 30c6 4 10 10 12 16M50 46c6-12 16-16 24-16-6 4-10 10-12 16M50 46c-6-14-4-26 0-34 4 8 6 20 0 34ZM50 44c-8-8-10-18-14-24 10 3 15 12 14 24ZM50 44c8-8 10-18 14-24-10 3-15 12-14 24Z" fill={b} />
      <rect x="24" y="42" width="52" height="66" rx="25" fill={a} />
      <path d="M27 62l40 42M26 80l24 27M36 46l40 42M52 43l23 24M73 62l-40 42M74 80l-24 27M64 46 24 88M48 43 25 67" stroke={SHADE} strokeWidth="2" />
    </>
  ),
  watermelon: ({ a, b }) => (
    <>
      <path d="M6 62h88c0 28-20 46-44 46S6 90 6 62Z" fill={b} />
      <path d="M12 62h76c0 24-18 39-38 39S12 86 12 62Z" fill="#eaf3d2" />
      <path d="M16 62h68c0 21-16 34-34 34S16 83 16 62Z" fill={a} />
      {[[34, 72], [50, 76], [66, 72], [42, 86], [58, 86]].map(([x, y]) => <ellipse key={`${x}${y}`} cx={x} cy={y} rx="2" ry="3.4" fill="#2d2320" />)}
    </>
  ),
  melon: ({ a, b }) => (
    <>
      <circle cx="50" cy="70" r="38" fill={b} /><circle cx="50" cy="70" r="33" fill={a} />
      <ellipse cx="50" cy="70" rx="16" ry="19" fill={SHADE} />
      {[[45, 62], [54, 66], [47, 74], [55, 79]].map(([x, y]) => <ellipse key={`${x}${y}`} cx={x} cy={y} rx="2.4" ry="4" fill="#fbe9c0" />)}
    </>
  ),
  tree: ({ a, b }) => (
    <>
      <path d="M40 70h20l6 34c0 3-3 4-6 4H40c-3 0-6-1-6-4Z" fill={b} />
      <path d="M36 82 22 70M64 82l14-12" stroke={b} strokeWidth="9" strokeLinecap="round" />
      {[[26, 58, 17], [74, 58, 17], [40, 44, 18], [61, 43, 18], [50, 60, 18]].map(([x, y, r]) => (
        <g key={`${x}${y}`}><circle cx={x} cy={y} r={r} fill={a} /><circle cx={x - 5} cy={y - 6} r="4" fill={LIGHT} opacity=".7" /><circle cx={x + 5} cy={y + 4} r="3.4" fill={SHADE} /></g>
      ))}
    </>
  ),
  carrot: ({ a, b }) => (
    <>
      {[-20, 0, 20].map((x, i) => (
        <g key={x} transform={`translate(${x} ${i === 1 ? 0 : 5})`}>
          <path d="M50 44c-6-8-9-18-6-27 4 3 6 6 6 10 1-6 4-10 8-12 2 10-1 21-8 29Z" fill={b} />
          <path d="M39 45c0-5 22-5 22 0 0 22-5 42-11 58-6-16-11-36-11-58Z" fill={a} />
          <path d="M40 56h9M52 66h8M43 76h7" stroke={SHADE} strokeWidth="2" strokeLinecap="round" />
        </g>
      ))}
    </>
  ),
  leafy: ({ a, b }) => (
    <>
      <path d="M50 108C24 100 8 78 14 52c10-2 16 2 20 8-2-16 4-30 16-38 12 8 18 22 16 38 4-6 10-10 20-8 6 26-10 48-36 56Z" fill={a} />
      <path d="M50 108c-14-16-18-40-10-62M50 108c14-16 18-40 10-62" stroke={SHADE} strokeWidth="2" fill="none" />
      <path d="M50 108V34M50 82 24 62M50 82l26-20M50 62 40 48M50 62l10-14" stroke={b} strokeWidth="3" strokeLinecap="round" fill="none" />
    </>
  ),
  pepper: ({ a, b }) => (
    <>
      <path d="M50 46c-8-6-32-6-34 16-2 24 8 46 22 46 6 0 7-3 12-3s6 3 12 3c14 0 24-22 22-46-2-22-26-22-34-16Z" fill={a} />
      <path d="M38 48c-8 18-6 42 4 58M62 48c8 18 6 42-4 58" stroke={SHADE} strokeWidth="2.5" fill="none" />
      <path d="M24 60c-1 12 1 20 4 28" stroke={LIGHT} strokeWidth="5" strokeLinecap="round" fill="none" />
      <path d="M36 48c4-8 24-8 28 0-8 5-20 5-28 0Z" fill={b} /><path d="M50 46c0-10 2-16 9-20" stroke={b} strokeWidth="6" strokeLinecap="round" fill="none" />
    </>
  ),
  long: ({ a, b }) => (
    <>
      <g transform="rotate(24 50 70)"><rect x="24" y="18" width="24" height="88" rx="12" fill={a} /><path d="M31 28v68M39 24v76" stroke={b} strokeWidth="2.4" strokeLinecap="round" /></g>
      <circle cx="66" cy="89" r="19" fill={a} /><circle cx="66" cy="89" r="15.5" fill="#e6f0c4" />
      {[0, 60, 120, 180, 240, 300].map((deg) => <ellipse key={deg} cx="66" cy="81" rx="1.8" ry="3.4" fill="#c2d394" transform={`rotate(${deg} 66 89)`} />)}
    </>
  ),
  potato: ({ a, b }) => (
    <>
      <path d="M30 62c12-16 44-14 54 4 8 16-2 34-22 34-14 0-20-4-32-6-14-4-12-18 0-32Z" fill={b} transform="translate(4 -18)" />
      <path d="M16 78c4-18 30-24 50-14 16 8 20 26 8 36-12 10-36 10-48 4-9-5-13-14-10-26Z" fill={a} />
      {[[34, 78], [52, 90], [62, 76], [42, 97]].map(([x, y]) => <ellipse key={`${x}${y}`} cx={x} cy={y} rx="3" ry="1.6" fill={SHADE} />)}
    </>
  ),
  mushroom: ({ a, b }) => (
    <>
      <path d="M38 72h24c-1 12 0 20 4 30 1 4-3 6-7 6H41c-4 0-8-2-7-6 4-10 5-18 4-30Z" fill={a} />
      <path d="M10 70c0-24 18-38 40-38s40 14 40 38c0 8-80 8-80 0Z" fill={a} />
      <path d="M10 70c0 8 80 8 80 0 0 4-1 8-6 9-20 4-48 4-68 0-5-1-6-5-6-9Z" fill={b} />
      <ellipse cx="34" cy="48" rx="11" ry="6" fill={LIGHT} transform="rotate(-24 34 48)" />
    </>
  ),
  stalks: ({ a, b }) => (
    <>
      {[24, 37, 50, 63, 76].map((x, i) => (
        <g key={x}><path d={`M${x - 4.5} 108V${36 + (i % 2) * 8}q4.5-16 9 0v${72 - (i % 2) * 8}Z`} fill={i % 2 ? b : a} /><path d={`M${x} ${58 + i * 3}l4 6M${x} ${92 - i * 2}l-4 5`} stroke={SHADE} strokeWidth="1.8" /></g>
      ))}
      <rect x="15" y="76" width="70" height="11" rx="2.5" fill="#d8574a" /><rect x="15" y="76" width="70" height="4" rx="2" fill={LIGHT} />
    </>
  ),
  corn: ({ a, b }) => (
    <>
      <path d="M50 14c14 6 18 28 18 48s-6 40-18 44c-12-4-18-24-18-44s4-42 18-48Z" fill={a} />
      <path d="M43 22v78M50 16v90M57 22v78M34 44h32M32 56h36M32 68h36M34 80h32M37 32h26" stroke={SHADE} strokeWidth="1.6" />
      <path d="M50 108C26 104 16 82 18 50c14 10 26 30 32 58ZM50 108c24-4 34-26 32-58-14 10-26 30-32 58Z" fill={b} />
      <path d="M50 108C36 98 28 80 22 62M50 108c14-10 22-28 28-46" stroke={SHADE} strokeWidth="1.8" fill="none" />
    </>
  ),
  garlic: ({ a, b }) => (
    <>
      <path d="M46 24h9c-1 16 4 22 15 30 14 10 18 22 14 36-3 12-18 18-34 18s-31-6-34-18c-4-14 0-26 14-36 11-8 17-14 16-30Z" fill={a} stroke={b} strokeWidth="1.5" />
      <path d="M50 42C36 60 32 84 40 106M50 42c14 18 18 42 10 64M50 42v64" stroke={b} strokeWidth="2.4" fill="none" />
    </>
  ),
  cabbage: ({ a, b }) => (
    <>
      <circle cx="50" cy="71" r="37" fill={a} />
      <path d="M50 108C22 96 14 66 26 44c18 8 28 34 24 64ZM50 108c28-12 36-42 24-64-18 8-28 34-24 64Z" fill={b} />
      <path d="M50 108C38 90 30 68 28 48M50 108c12-18 20-40 22-60M38 84l-12-8M62 84l12-8M34 68l-8-8M66 68l8-8" stroke="rgba(255,255,255,.6)" strokeWidth="2.2" fill="none" strokeLinecap="round" />
    </>
  ),

  // ── Packages ──
  carton: ({ a, b, words }) => (
    <>
      <path d="M22 40h42v68H22Z" fill={a} /><path d="M64 40l14-5v68l-14 5Z" fill={a} /><path d="M64 40l14-5v68l-14 5Z" fill={SHADE} />
      <path d="M22 40l6-18h36v18Z" fill={b} /><path d="M64 22v18l14-5Z" fill={b} /><path d="M64 22v18l14-5Z" fill={SHADE} />
      <rect x="28" y="12" width="36" height="11" rx="1.5" fill={b} /><path d="M28 19h36" stroke={LIGHT} strokeWidth="1.6" />
      <rect x="22" y="52" width="42" height="34" fill={b} /><path d="M64 52l14-5v34l-14 5Z" fill={b} opacity=".8" />
      <Print words={words} x={43} y={69} w={39} h={30} on={b} />
    </>
  ),
  eggs: ({ a, b }) => (
    <>
      {[22, 41, 60, 79].map((x) => <g key={x}><ellipse cx={x} cy="70" rx="10.5" ry="16" fill={b} /><ellipse cx={x - 3} cy="62" rx="2.6" ry="4.6" fill={LIGHT} /></g>)}
      <path d="M6 74h88l-5 30c-1 3-2 4-5 4H16c-3 0-4-1-5-4Z" fill={a} />
      <path d="M6 74q7.5 11 17 0 9 11 18 0 9 11 18 0 9 11 18 0 8 11 17 0v7H7Z" fill={LIGHT} />
      <path d="M31 84v22M50 84v22M69 84v22" stroke={SHADE} strokeWidth="2.5" />
    </>
  ),
  tub: ({ a, b, words }) => (
    <>
      <path d="M16 48h68l-7 56c0 3-2 4-5 4H28c-3 0-5-1-5-4Z" fill={a} />
      <path d="M18.5 62h63l-3.7 30H22.200Z" fill={b} /><path d="M68 48h16l-7 56c0 3-2 4-5 4h-9Z" fill={SHADE_SOFT} />
      <rect x="12" y="38" width="76" height="12" rx="4" fill={b} /><rect x="12" y="38" width="76" height="5" rx="2.5" fill={LIGHT} />
      <Print words={words} x={50} y={77} w={54} h={27} on={b} />
    </>
  ),
  wedge: ({ a, b }) => (
    <>
      <path d="M8 74 72 44c12 4 20 14 20 28v2Z" fill={a} /><path d="M8 74 72 44c12 4 20 14 20 28v2Z" fill={LIGHT} />
      <path d="M8 74h84v34H8Z" fill={a} />
      <ellipse cx="30" cy="90" rx="7" ry="6" fill={b} /><ellipse cx="58" cy="98" rx="5" ry="4.5" fill={b} /><ellipse cx="74" cy="84" rx="6" ry="5" fill={b} /><ellipse cx="62" cy="60" rx="7" ry="3.5" fill={b} />
    </>
  ),
  block: ({ a, b, words }) => (
    <>
      <path d="M10 66 24 54h70L80 66Z" fill={a} /><path d="M10 66 24 54h70L80 66Z" fill={LIGHT} />
      <path d="M80 66l14-12v40l-14 14Z" fill={a} /><path d="M80 66l14-12v40l-14 14Z" fill={SHADE} />
      <rect x="10" y="66" width="70" height="42" fill={a} /><rect x="10" y="74" width="70" height="26" fill={b} />
      <Print words={words} x={45} y={87} w={64} h={23} on={b} />
    </>
  ),
  tray: ({ a, b, words }) => (
    <>
      <path d="M4 62h92l-6 42c0 3-2 4-5 4H15c-3 0-5-1-5-4Z" fill="#3b454b" />
      <path d="M12 68c8-22 24-24 38-20 14-6 34-2 38 20l-4 26H16Z" fill={a} />
      <path d="M22 62c8-10 18-9 26-4 10-8 22-6 30 2M22 76c10-8 18-6 26 0 10-6 20-5 28 2" stroke={b} strokeWidth="4.5" strokeLinecap="round" fill="none" />
      <path d="M14 66 34 48l12 0L20 92Z" fill={LIGHT} opacity=".55" />
      <rect x="28" y="80" width="60" height="23" rx="2" fill="#fbfbf7" />
      <Print words={words} x={58} y={91.5} w={54} h={20} on="#fbfbf7" />
    </>
  ),
  loaf: ({ a, b, words }) => (
    <>
      <path d="M12 58c-6-16 8-24 22-22 6-4 26-4 32 0 14-2 28 6 22 22v46c0 3-1 4-4 4H16c-3 0-4-1-4-4Z" fill={a} />
      <path d="M20 58c-4-9 4-14 14-13 6-3 26-3 32 0 10-1 18 4 14 13v42H20Z" fill={b} />
      <rect x="12" y="66" width="76" height="28" fill={a} /><rect x="12" y="66" width="76" height="3" fill={LIGHT} /><rect x="12" y="91" width="76" height="3" fill={LIGHT} />
      <Print words={words} x={50} y={80} w={68} h={22} on={a} />
    </>
  ),
  bun: ({ a, b }) => (
    <>
      {[[30, 0], [70, 0], [50, -27]].map(([x, dy]) => (
        <g key={x} transform={`translate(${x - 50} ${dy})`}>
          <path d="M27 95h46v5c0 6-4 8-8 8H35c-4 0-8-2-8-8Z" fill={a} /><rect x="27" y="92" width="46" height="5" fill={b} />
          <path d="M26 92c0-16 10-23 24-23s24 7 24 23Z" fill={a} />
          {[[40, 80], [50, 75], [60, 80], [50, 85]].map(([sx, sy]) => <ellipse key={`${sx}${sy}`} cx={sx} cy={sy} rx="2.2" ry="1.3" fill="#fbeecb" />)}
        </g>
      ))}
    </>
  ),
  bagel: ({ a, b }) => (
    <>
      <ellipse cx="50" cy="92" rx="40" ry="16" fill={b} /><path d="M10 78h80v14H10Z" fill={b} />
      <ellipse cx="50" cy="74" rx="40" ry="24" fill={a} /><ellipse cx="50" cy="71" rx="13" ry="7" fill={b} /><ellipse cx="50" cy="73" rx="11" ry="5" fill="rgba(0,0,0,.3)" />
      {[[24, 68], [34, 58], [50, 56], [66, 58], [78, 70], [70, 84], [50, 90], [30, 84]].map(([x, y], i) => <ellipse key={i} cx={x} cy={y} rx="2.4" ry="1.4" fill={i % 2 ? "#fbeecb" : "#3b2a1c"} transform={`rotate(${i * 40} ${x} ${y})`} />)}
    </>
  ),
  stack: ({ a, b }) => (
    <>
      {[100, 92, 84, 76, 68].map((y, i) => <g key={y}><ellipse cx={50 + (i % 2 ? 1.5 : -1.5)} cy={y} rx="42" ry="8" fill={b} /><ellipse cx={50 + (i % 2 ? 1.5 : -1.5)} cy={y - 3} rx="42" ry="8" fill={a} /></g>)}
      {[[30, 63], [48, 67], [66, 63], [54, 60], [78, 66]].map(([x, y]) => <ellipse key={x} cx={x} cy={y} rx="4" ry="1.4" fill={b} opacity=".7" />)}
    </>
  ),
  box: ({ a, b, words }) => (
    <>
      <rect x="16" y="20" width="56" height="88" fill={a} /><path d="M72 20l12-7v88l-12 7Z" fill={a} /><path d="M72 20l12-7v88l-12 7Z" fill={SHADE} /><path d="M16 20l12-7h56l-12 7Z" fill={a} /><path d="M16 20l12-7h56l-12 7Z" fill={LIGHT} />
      <rect x="16" y="32" width="56" height="34" fill={b} /><Print words={words} x={44} y={49} w={51} h={30} on={b} />
      <ellipse cx="44" cy="90" rx="21" ry="9" fill={b} /><path d="M23 88h42c0 12-9 16-21 16s-21-4-21-16Z" fill={LIGHT} />
    </>
  ),
  can: ({ a, b, words }) => (
    <>
      <path d="M18 42h64v58c0 11-64 11-64 0Z" fill="#c9d0d4" /><path d="M18 50h64v44c0 11-64 11-64 0Z" fill={a} />
      <path d="M18 60h64v24c0 11-64 11-64 0Z" fill={b} /><path d="M70 42h12v58c0 4-6 6-12 7Z" fill={SHADE} /><path d="M24 48h7v56c-4-1-7-2-7-4Z" fill={LIGHT} />
      <ellipse cx="50" cy="42" rx="32" ry="8" fill="#dfe5e8" /><ellipse cx="50" cy="42" rx="26" ry="5.5" fill="#b7c0c5" />
      <Print words={words} x={50} y={76} w={54} h={24} on={b} />
    </>
  ),
  soda: ({ a, b, words }) => (
    <>
      <path d="M30 26h40l5 10v62l-5 10H30l-5-10V36Z" fill={a} /><path d="M30 26h40l5 10H25Z" fill="#c9d0d4" /><path d="M25 98h50l-5 10H30Z" fill="#aab3b8" />
      <path d="M25 74c18-14 32 8 50-8v12c-18 16-32-6-50 8Z" fill={b} /><path d="M31 40h6v54h-6Z" fill={LIGHT} /><ellipse cx="50" cy="26" rx="20" ry="4" fill="#e3e8ea" />
      <Print words={words} x={51} y={54} w={42} h={20} on={a} />
    </>
  ),
  jar: ({ a, b, words }) => (
    <>
      <path d="M22 38h56c6 4 8 9 8 15v47c0 5-3 8-8 8H22c-5 0-8-3-8-8V53c0-6 2-11 8-15Z" fill={a} />
      <rect x="22" y="22" width="56" height="16" rx="3" fill={b} /><path d="M30 24v12M38 24v12M46 24v12M54 24v12M62 24v12M70 24v12" stroke={SHADE} strokeWidth="2" />
      <rect x="14" y="60" width="72" height="34" fill="#fbf7ec" /><rect x="14" y="60" width="72" height="4" fill={b} /><rect x="14" y="90" width="72" height="4" fill={b} />
      <path d="M20 46v10" stroke={LIGHT} strokeWidth="5" strokeLinecap="round" />
      <Print words={words} x={50} y={77} w={62} h={24} on="#fbf7ec" />
    </>
  ),
  bottle: ({ a, b, words }) => (
    <>
      <path d="M42 18h16v18c0 8 14 12 14 26v40c0 4-2 6-6 6H34c-4 0-6-2-6-6V62c0-14 14-18 14-26Z" fill={a} /><rect x="40" y="6" width="20" height="14" rx="2" fill={inkOn(a) === "#ffffff" ? "#c8a24a" : "#2f3a33"} />
      <path d="M62 44c6 5 10 9 10 18v40c0 4-2 6-6 6h-6Z" fill={SHADE_SOFT} /><rect x="28" y="66" width="44" height="30" fill={b} /><path d="M34 58c2-6 8-10 11-15" stroke={LIGHT} strokeWidth="4" strokeLinecap="round" fill="none" />
      <Print words={words} x={50} y={81} w={40} h={26} on={b} />
    </>
  ),
  squeeze: ({ a, b, words }) => (
    <>
      <path d="M45 6h10l4 16H41Z" fill={b} /><rect x="32" y="21" width="36" height="12" rx="2" fill={b} /><rect x="32" y="29" width="36" height="4" fill={SHADE} />
      <path d="M32 33h36c10 6 12 14 12 24 0 12-4 20-4 30v14c0 5-2 7-6 7H30c-4 0-6-2-6-7V87c0-10-4-18-4-30 0-10 2-18 12-24Z" fill={a} />
      <ellipse cx="50" cy="70" rx="26" ry="20" fill={b} /><path d="M27 46c2-4 4-6 7-8" stroke={LIGHT} strokeWidth="5" strokeLinecap="round" />
      <Print words={words} x={50} y={70} w={45} h={26} on={b} />
    </>
  ),
  bag: ({ a, b, words }) => (
    <>
      <path d="M16 18h68c-3 10 6 26 5 46-1 18-6 30-3 44H14c3-14-2-26-3-44-1-20 8-36 5-46Z" fill={a} />
      <path d="M16 18h68v7H17ZM14 101h72v7H14Z" fill={SHADE} /><path d="M70 25c6 26 2 56 4 76h12c-3-14 2-22 3-37 1-16-5-30-5-39Z" fill={SHADE_SOFT} />
      <path d="M22 32c-3 14-4 26-2 40" stroke={LIGHT} strokeWidth="5" strokeLinecap="round" fill="none" />
      <ellipse cx="50" cy="60" rx="32" ry="21" fill={b} /><Print words={words} x={50} y={60} w={55} h={29} on={b} />
    </>
  ),
  bar: ({ a, b, words }) => (
    <>
      <path d="M31 8 34 4l4 4 4-4 4 4 4-4 4 4 4-4 4 4 4-4 3 4v96l-3 4-4-4-4 4-4-4-4 4-4-4-4 4-4-4-4 4-3-4Z" fill={a} />
      <path d="M31 14h38M31 98h38" stroke={SHADE} strokeWidth="3" /><path d="M60 16h9v80h-9Z" fill={SHADE_SOFT} /><path d="M35 18h4v76h-4Z" fill={LIGHT} opacity=".7" />
      <g transform="rotate(-90 50 56)"><rect x="14" y="41" width="72" height="30" rx="3" fill={b} /><Print words={words} x={50} y={56} w={66} h={27} on={b} /></g>
    </>
  ),
  canister: ({ a, b, words }) => (
    <>
      <rect x="17" y="30" width="66" height="78" rx="7" fill={a} /><rect x="13" y="14" width="74" height="18" rx="4" fill={inkOn(a) === "#ffffff" ? "#11161b" : b} />
      <path d="M22 16v14M31 16v14M40 16v14M50 16v14M60 16v14M69 16v14M78 16v14" stroke="rgba(255,255,255,.16)" strokeWidth="2" />
      <rect x="17" y="46" width="66" height="42" fill={b} /><path d="M71 30h5c4 0 7 3 7 7v64c0 4-3 7-7 7h-5Z" fill={SHADE_SOFT} /><path d="M23 36v66" stroke={LIGHT} strokeWidth="4" strokeLinecap="round" opacity=".6" />
      <Print words={words} x={50} y={67} w={58} h={36} on={b} />
    </>
  ),
  mug: ({ a, b }) => (
    <>
      <path d="M72 60c22-4 24 32-2 32" stroke={b} strokeWidth="8" fill="none" /><path d="M72 60c22-4 24 32-2 32" stroke={SHADE_SOFT} strokeWidth="8" fill="none" />
      <path d="M14 50h62v44c0 9-5 14-14 14H28c-9 0-14-5-14-14Z" fill={b} /><path d="M62 50h14v44c0 9-5 14-14 14h-6c8-12 7-40 6-58Z" fill={SHADE_SOFT} /><ellipse cx="45" cy="50" rx="31" ry="8" fill={b} /><ellipse cx="45" cy="51" rx="26" ry="5.5" fill={a} />
      <path d="M34 36c-5-7 5-11 0-19M52 36c-5-7 5-11 0-19" stroke="rgba(140,150,145,.5)" strokeWidth="3.5" strokeLinecap="round" fill="none" />
    </>
  ),
  pizza: ({ a, b }) => (
    <>
      <path d="M50 108 8 38c24-18 60-18 84 0Z" fill={a} /><path d="M8 38c24-18 60-18 84 0l-6 10c-20-14-52-14-72 0Z" fill="#c98a45" />
      {[[36, 58, 8], [62, 56, 8], [50, 78, 7]].map(([x, y, r]) => <g key={x}><circle cx={x} cy={y} r={r} fill={b} /><circle cx={x - 2} cy={y - 2} r="2" fill={LIGHT} /></g>)}
      <path d="M47 62l5 3M70 68l-5 3M40 74l3 3" stroke={LEAF} strokeWidth="3" strokeLinecap="round" />
    </>
  ),
  muffin: ({ a, b }) => (
    <>
      <path d="M20 68h60l-8 38c0 1-1 2-3 2H31c-2 0-3-1-3-2Z" fill={b} /><path d="M32 70l4 38M44 70l2 38M56 70l-2 38M68 70l-4 38" stroke={SHADE} strokeWidth="2.5" />
      <path d="M14 66c-4-10 4-18 12-18 2-12 14-18 24-18s22 6 24 18c8 0 16 8 12 18-2 6-70 6-72 0Z" fill={a} />
      {[[34, 52], [50, 42], [64, 52], [48, 60], [76, 62], [24, 62]].map(([x, y]) => <circle key={`${x}${y}`} cx={x} cy={y} r="3.6" fill="#4b3a6b" />)}
    </>
  ),
  bowl: ({ a, b }) => (
    <>
      <path d="M12 64c4-22 24-26 38-22 16-6 34 2 38 22Z" fill={b} /><circle cx="36" cy="52" r="6" fill="#c84a3a" /><circle cx="60" cy="50" r="7" fill={LEAF} /><circle cx="48" cy="58" r="5" fill="#f4e4bc" /><circle cx="74" cy="59" r="4.5" fill="#c84a3a" />
      <path d="M6 62h88c0 24-14 40-30 43v3H36v-3C20 102 6 86 6 62Z" fill={a} /><path d="M6 62h88l-1 8H7Z" fill={LIGHT} />
    </>
  ),
  cookie: ({ a, b }) => (
    <>
      <circle cx="62" cy="62" r="28" fill={a} /><circle cx="62" cy="62" r="28" fill={SHADE} /><circle cx="42" cy="76" r="32" fill={a} />
      {[[30, 66], [46, 60], [58, 74], [40, 82], [24, 84], [52, 94], [72, 46]].map(([x, y], i) => <rect key={i} x={x - 4} y={y - 3.5} width="8" height="7" rx="2.5" fill={b} transform={`rotate(${i * 27} ${x} ${y})`} />)}
    </>
  ),
  waffle: ({ a, b }) => (
    <>
      <rect x="26" y="28" width="62" height="62" rx="12" fill={b} /><rect x="14" y="44" width="64" height="64" rx="12" fill={a} />
      {[0, 1, 2].flatMap((r) => [0, 1, 2].map((c) => <rect key={`${r}${c}`} x={22 + c * 17} y={52 + r * 17} width="13" height="13" rx="2.5" fill={b} />))}
      <rect x="38" y="66" width="17" height="14" rx="2" fill="#fbe58a" />
    </>
  ),
}

export const ProductArt = memo(function ProductArt({ food }: { food: Lookable }) {
  const look = lookOf(food)
  return (
    <svg className="product-art" viewBox="0 0 100 110" aria-hidden="true" focusable="false">
      {SHAPES[look.shape](look)}
    </svg>
  )
})
