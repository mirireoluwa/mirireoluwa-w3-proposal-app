import { HeadSkeleton } from "@/components/skeletons";

export default function Loading() {
  return (
    <div role="status">
      <span className="visually-hidden">Loading proposals</span>
      <div aria-hidden="true">
        <HeadSkeleton />
        <div className="content bones">
          <div className="panel"><div className="kpis">{Array.from({ length: 4 }, (_, i) => <div key={i}><i className="bone" /><i className="bone title" /></div>)}</div></div>
          <div className="panel">
            {Array.from({ length: 6 }, (_, i) => <div key={i} className="bone-line"><i className="bone" /><i className="bone" /><i className="bone" /></div>)}
          </div>
        </div>
      </div>
    </div>
  );
}
