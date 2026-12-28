import { STAGES } from "@/lib/status";

export default function Loading() {
  return (
    <div role="status">
      <span className="visually-hidden">Loading proposals</span>
      <div aria-hidden="true">
        <div className="wrap page-head"><p className="page-title">Proposals</p></div>
        <div className="stages bones">
          {STAGES.slice(0, 4).map((s) => <div key={s.key} data-tone={s.tone}><i className="bone title" /><span>{s.label}</span></div>)}
        </div>
        <div className="wrap work bones">
          {Array.from({ length: 6 }, (_, i) => <div key={i} className="bone-line"><i className="bone" /><i className="bone" /><i className="bone" /></div>)}
        </div>
      </div>
    </div>
  );
}
