import { textBlocks, TO_CONFIRM } from "@/lib/proposal";

/** Shows plain text as paragraphs and lists. React escapes everything, so text can never become page code. */
export function ProposalText({ text, wrong = [] }: { text: string; wrong?: string[] }) {
  return (
    <div className="prose">
      {textBlocks(text).map((block, i) => block.list
        ? <ul key={i}>{block.lines.map((line, j) => <li key={j}><Marked text={line} wrong={wrong} /></li>)}</ul>
        : <p key={i}><Marked text={block.lines.join("\n")} wrong={wrong} /></p>)}
    </div>
  );
}

/** Highlights every [To confirm: …] and every figure that isn't in the notes, so neither can be missed. */
function Marked({ text, wrong }: { text: string; wrong: string[] }) {
  const gaps = text.match(TO_CONFIRM) ?? [];
  return text.split(TO_CONFIRM).map((part, i) => <span key={i}><Wrong text={part} wrong={wrong} />{gaps[i] && <mark>{gaps[i]}</mark>}</span>);
}

function Wrong({ text, wrong }: { text: string; wrong: string[] }) {
  const claim = wrong.find((w) => text.includes(w));
  if (!claim) return text;
  const at = text.indexOf(claim);
  return <><Wrong text={text.slice(0, at)} wrong={wrong} /><mark className="wrong">{claim}</mark><Wrong text={text.slice(at + claim.length)} wrong={wrong} /></>;
}
