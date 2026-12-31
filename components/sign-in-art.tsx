/**
 * The sign-in picture: a call and its messy notes, the finished proposal, a colleague's yes, and the send.
 * Decoration only, so screen readers skip it. Drawn in code, so it is sharp at any size and loads with the page.
 */

/** A rectangle with Apple's smooth corner, which SVG's own rx can't draw. Matches the corner in tokens.css. */
function smooth(x: number, y: number, w: number, h: number, radius: number) {
  const r = Math.min(radius * 1.21, w / 2, h / 2), c = r * 0.306, right = x + w, bottom = y + h;
  return `M${x + r} ${y}H${right - r}C${right - c} ${y} ${right} ${y + c} ${right} ${y + r}V${bottom - r}C${right} ${bottom - c} ${right - c} ${bottom} ${right - r} ${bottom}H${x + r}C${x + c} ${bottom} ${x} ${bottom - c} ${x} ${bottom - r}V${y + r}C${x} ${y + c} ${x + c} ${y} ${x + r} ${y}Z`;
}
const Line = ({ x, y, w, h = 10, className = "art-line" }: { x: number; y: number; w: number; h?: number; className?: string }) => <path className={className} d={smooth(x, y, w, h, h / 2)} />;

/** A round seal with a soft wavy edge. */
const SEAL = Array.from({ length: 181 }, (_, i) => {
  const angle = (i / 180) * 2 * Math.PI, r = 66 + 5 * Math.cos(12 * angle);
  return `${i ? "L" : "M"}${(r * Math.cos(angle)).toFixed(1)} ${(r * Math.sin(angle)).toFixed(1)}`;
}).join("") + "Z";

export function SignInArt() {
  return (
    <svg className="art" viewBox="0 0 640 680" aria-hidden="true" focusable="false">
      {/* The call */}
      <g className="art-call">
        <path className="art-coral" d={smooth(34, 60, 196, 112, 28)} />
        <path className="art-coral" d="M74 160V214L128 166Z" />
        <g className="art-ink-stroke" strokeWidth="9"><path d="M80 104V128M104 88V144M128 100V132M152 80V152M176 98V134" /></g>
      </g>

      {/* The notes */}
      <g className="art-notes">
        <g transform="rotate(-9 200 430)">
          <path className="art-yellow" d={smooth(48, 252, 300, 360, 14)} />
          <g className="art-ink-stroke" strokeWidth="6">
            <path d="M84 312C96 294 104 330 116 312S136 294 148 312S170 330 182 310S204 296 218 312" />
            <path d="M84 366C98 350 108 382 122 366S146 352 160 368S186 380 200 362M84 366L206 364" />
            <path d="M84 424C96 408 106 440 120 424S140 408 154 424" />
            <path d="M84 482C98 466 108 496 122 482S146 466 160 482S180 494 196 480" />
            <path d="M84 540C96 524 108 554 120 540S142 526 156 540" />
            <path strokeWidth="5" d="M72 424C70 396 170 392 172 422S76 456 72 424Z" />
          </g>
        </g>
      </g>

      {/* The proposal */}
      <g className="art-proposal">
        <g transform="rotate(5 420 370)">
          <path className="art-shade" d={smooth(262, 164, 324, 430, 16)} />
          <path className="art-paper" d={smooth(254, 152, 324, 430, 16)} />
          <path className="art-lavender" d={`${smooth(254, 152, 324, 104, 16)}M254 200H578V256H254Z`} />
          <Line x={286} y={186} w={150} h={16} className="art-ink" />
          <Line x={286} y={216} w={92} className="art-ink" />
          <Line x={286} y={290} w={110} h={14} className="art-ink" />
          <Line x={286} y={322} w={258} />
          <Line x={286} y={344} w={232} />
          <path className="art-mint" d={smooth(280, 366, 176, 26, 6)} />
          <Line x={286} y={374} w={164} className="art-ink" />
          <Line x={286} y={426} w={86} h={14} className="art-ink" />
          <Line x={286} y={458} w={250} />
          <Line x={286} y={480} w={200} />
          <Line x={286} y={502} w={150} />
        </g>
      </g>

      {/* A colleague's yes */}
      <g className="art-seal">
        <g transform="translate(500 560) rotate(-8)">
          <path className="art-mint" d={SEAL} />
          <path className="art-ink-stroke art-tick" pathLength={1} strokeWidth="13" d="M-28 2L-8 23L30 -20" />
        </g>
      </g>

      {/* On its way to the client */}
      <path className="art-trail" d="M352 118C392 60 452 34 512 58" />
      <g className="art-plane">
        <g transform="translate(560 66) rotate(-14)">
          <path className="art-orange" d="M-46 -8L52 -38L18 42L-4 14Z" />
          <path className="art-orange-deep" d="M-4 14L52 -38L-14 6L-10 38Z" />
        </g>
      </g>
    </svg>
  );
}
