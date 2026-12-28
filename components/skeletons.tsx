/** Placeholders in the shape of the page that is loading. They appear only if the wait is long enough to notice. */
export function HeadSkeleton() {
  return (
    <>
      <div className="mast loading-block"><div className="wrap"><i className="bone title" /><i className="bone" /></div></div>
      <div className="mast-tabs loading-block"><div className="wrap" /></div>
    </>
  );
}

export function PageSkeleton({ rows, children }: { rows: "fields" | "text"; children?: React.ReactNode }) {
  return (
    <div role="status">
      <span className="visually-hidden">Loading</span>
      <div aria-hidden="true">
        {children ?? <HeadSkeleton />}
        <div className="wrap work bones split">
          <div className="split-main">
          {Array.from({ length: 4 }, (_, i) => <div key={i} className="bone-row" data-kind={rows}><i className="bone" /><div><i className="bone" /><i className="bone" /></div></div>)}
          </div>
          <div className="aside">{Array.from({ length: 5 }, (_, i) => <i key={i} className="bone" />)}</div>
        </div>
      </div>
    </div>
  );
}
