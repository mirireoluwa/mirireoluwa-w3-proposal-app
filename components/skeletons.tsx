/** Placeholders in the shape of the page that is loading. They appear only if the wait is long enough to notice. */
export function HeadSkeleton() {
  return (
    <div className="topbar bones">
      <div className="topbar-title"><div><i className="bone" /><i className="bone title" /></div></div>
      <div className="topbar-views"><i className="bone control" /></div>
    </div>
  );
}

export function PageSkeleton({ rows }: { rows: "fields" | "text" }) {
  return (
    <div role="status">
      <span className="visually-hidden">Loading</span>
      <div aria-hidden="true">
        <HeadSkeleton />
        <div className="content bones">
          <div className="split">
            <div className="panel">
              {Array.from({ length: 4 }, (_, i) => <div key={i} className="bone-row" data-kind={rows}><i className="bone" /><div><i className="bone" /><i className="bone" /></div></div>)}
            </div>
            <div className="aside"><div className="panel">{Array.from({ length: 5 }, (_, i) => <i key={i} className="bone" />)}</div></div>
          </div>
        </div>
      </div>
    </div>
  );
}
