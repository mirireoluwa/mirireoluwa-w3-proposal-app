import { Icon, type IconName } from "@/components/icon";
import { goTo } from "@/components/action-bar";
import { checkIntake, FIELDS, type FieldKey, type Intake } from "@/lib/intake";

export const GROUPS: { id: string; title: string; about: string; icon: IconName }[] = [
  { id: "client", title: "Client and call", about: "Who the proposal is for, and when you spoke.", icon: "user" },
  { id: "need", title: "What the client needs", about: "The problem in their words. This becomes the introduction.", icon: "target" },
  { id: "offer", title: "What we're offering", about: "The work, the timing and the price you agreed to propose.", icon: "package" },
];

/** Beside the form: how far along the notes are, and how to write ones that make a good draft. */
export function NotesGuide({ fields }: { fields: Intake }) {
  const { blockers, gaps } = checkIntake(fields);
  const open = new Set<FieldKey>([...blockers, ...gaps].map((f) => f.field));
  const filled = FIELDS.filter((f) => !open.has(f.key)).length;
  return (
    <aside className="aside" aria-label="Guide">
      <section className="panel" data-tone={filled === FIELDS.length ? "mint" : "yellow"}>
        <h2>{filled} of {FIELDS.length} filled in</h2>
        <progress className="meter" value={filled} max={FIELDS.length} aria-label="Notes filled in" />
        <ul className="progress-list">
          {GROUPS.map((g) => {
            const mine = FIELDS.filter((f) => f.group === g.id);
            const left = mine.filter((f) => open.has(f.key));
            return (
              <li key={g.id} data-done={left.length === 0 || undefined}>
                <Icon name={left.length === 0 ? "done" : "circle"} />
                {left.length === 0 ? <span>{g.title}</span>
                  : <a href={`#${left[0].key}`} onClick={(e) => { e.preventDefault(); goTo(left[0].key); }}>{g.title}</a>}
                <small>{mine.length - left.length}/{mine.length}</small>
              </li>
            );
          })}
        </ul>
      </section>
      <section className="panel">
        <h2>Notes that make a good draft</h2>
        <ul className="tips">
          <li><Icon name="quote" /><span>Use the client&apos;s own words for the problem.</span></li>
          <li><Icon name="tag" /><span>Write figures out in full, with the currency. Claude can only use numbers it finds here.</span></li>
          <li><Icon name="help" /><span>Not decided yet? Leave it blank. The draft will say “To confirm” instead of guessing.</span></li>
        </ul>
      </section>
      <section className="panel" data-tone="lavender">
        <h2>What happens next</h2>
        <ol className="numbered">
          <li>Claude writes a first draft from these notes.</li>
          <li>You check it and change anything you like.</li>
          <li>A colleague approves it before the client sees it.</li>
        </ol>
      </section>
    </aside>
  );
}
