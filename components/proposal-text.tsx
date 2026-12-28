import { TO_CONFIRM } from "@/lib/proposal";

/** Shows plain text as paragraphs and lists. React escapes everything, so text can never become page code. */
export function ProposalText({ text, wrong = [] }: { text: string; wrong?: string[] }) {
  const blocks: { list: boolean; lines: string[] }[] = [];
  for (const line of text.split("\n")) {
    const list = /^\s*[-•*]\s+/.test(line);
    const last = blocks.at(-1);
    if (!line.trim()) blocks.push({ list: false, lines: [] });
    else if (last && last.list === list && last.lines.length > 0) last.lines.push(line);
    else blocks.push({ list, lines: [line] });
  }
  return (
    <div className="prose">
      {blocks.filter((b) => b.lines.length > 0).map((block, i) => block.list
        ? <ul key={i}>{block.lines.map((line, j) => <li key={j}><Marked text={line.replace(/^\s*[-•*]\s+/, "")} wrong={wrong} /></li>)}</ul>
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
