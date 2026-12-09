/**
 * Review & file names only the documents this return has. A dormant
 * return is the CT600 alone; an exempt club's has a note in place of the
 * tax computation.
 */

export interface DocumentsPrepared {
  accounts: boolean;
  computation: boolean;
  note: boolean;
  /** Two for a period of account longer than 12 months. */
  returns: number;
}

function withTheReturn(d: DocumentsPrepared): string {
  const rest = [
    ...(d.accounts ? ["the accounts"] : []),
    ...(d.computation ? ["the tax computation"] : []),
    ...(d.note ? ["the note"] : []),
  ];
  if (rest.length === 0) return "";
  if (rest.length === 1) return ` and ${rest[0]}`;
  return `, ${rest.slice(0, -1).join(", ")} and ${rest[rest.length - 1]}`;
}

export function exportLine(d: DocumentsPrepared): string {
  const rest = withTheReturn(d);
  return rest === ""
    ? "Export puts the CT600 in a folder, marked as a draft. It opens in any web browser."
    : `Export puts the CT600${rest} in a folder, marked as a draft. Each opens in any web browser.`;
}

export function accuracyDeclaration(d: DocumentsPrepared): string {
  const returns = d.returns > 1 ? "both returns" : "this return";
  const rest = withTheReturn(d);
  const checked = rest === ""
    ? `I have checked ${returns} and confirm ${d.returns > 1 ? "they are" : "it is"} correct and complete.`
    : `I have checked ${returns}${rest}${rest.startsWith(",") ? "," : ""} and confirm they are correct and complete.`;
  return `${checked} I am submitting my own company's return and am responsible for its accuracy.`;
}
