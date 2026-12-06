const dateToken = /^\s*(\d{1,2})\s*[./-]\s*(\d{1,2})(?:\s*[./-]\s*(\d{4}|\d{2}))?(?=\s|\*|$)\s*/;
const amountInLine = /(?<![\d,.])([−+-]?(?:\d{1,3}(?:[ .\u00a0\u202f]\d{3})+|\d+)[,.]\d{2})(?:\s*([−+]))?(?![\d,.])/g;
const normalize = text => text.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();

export function linesFromItems(items) {
  const lines = [];
  for (const item of items.filter(item => item.str?.trim()).sort((a,b) => b.transform[5]-a.transform[5])) {
    const [,,,,x,y] = item.transform;
    const line = lines.at(-1);
    const cell = {text:item.str.trim(),x,width:item.width};
    if (line && Math.abs(line.y-y) <= 2.5) line.cells.push(cell);
    else lines.push({y,cells:[cell]});
  }
  return lines.map(line => line.cells.sort((a,b) => a.x-b.x));
}
function isoDate(token, closingMonth) {
  const [,day,month,partYear] = token;
  let year = partYear ? (partYear.length === 2 ? 2000 + Number(partYear) : Number(partYear)) : 0;
  if (!year && /^\d{4}-\d{2}$/.test(closingMonth)) {
    const [closingYear,closingNumber] = closingMonth.split('-').map(Number);
    year = closingYear - (Number(month) > closingNumber ? 1 : 0);
  }
  if (!year) return null;
  const iso = String(year).padStart(4,'0') + '-' + month.padStart(2,'0') + '-' + day.padStart(2,'0');
  const stamp = new Date(iso + 'T00:00:00Z');
  return Number.isNaN(stamp.getTime()) || stamp.toISOString().slice(0,10) !== iso ? '' : iso;
}
function locatedText(cells) {
  let text = '';
  const spans = [];
  for (const cell of cells) {
    if (text) text += ' ';
    spans.push({...cell,start:text.length,end:text.length + cell.text.length});
    text += cell.text;
  }
  return {
    text,
    xAt(index) {
      const span = spans.find(item => index >= item.start && index < item.end);
      if (!span) return NaN;
      return span.x + span.width * (index - span.start) / span.text.length;
    }
  };
}
function headerPosition(line, label) {
  const match = normalize(line.text).match(label);
  if (!match) return NaN;
  return line.xAt(match.index + Math.floor(match[0].length / 2));
}
export function parseStatement(pages, closingMonth) {
  const operations = [];
  let needsMonth = false;
  let skipped = 0;
  let hasText = false;
  let headersFound = false;
  let columnLayout;
  for (const items of pages) {
    let possibleDebit;
    let possibleCredit;
    let lineIndex = 0;
    for (const cells of linesFromItems(items)) {
      lineIndex++;
      hasText = true;
      const line = locatedText(cells);
      const text = line.text;
      const token = text.match(dateToken);
      const plain = normalize(text);
      if (/^(?:nouveau solde|total des operations|total des mouvements|solde crediteur|solde debiteur)/.test(plain)) {
        columnLayout = undefined;
        possibleDebit = possibleCredit = undefined;
        continue;
      }
      if (!token && !/\d[,.]\d{2}/.test(text)) {
        const debit = headerPosition(line,/\bdebits?\b/);
        const credit = headerPosition(line,/\bcredits?\b/);
        if (Number.isFinite(debit)) possibleDebit = {x:debit,lineIndex};
        if (Number.isFinite(credit)) possibleCredit = {x:credit,lineIndex};
        if (possibleDebit && possibleCredit && lineIndex - Math.min(possibleDebit.lineIndex,possibleCredit.lineIndex) <= 2) {
          const gap = Math.abs(possibleDebit.x-possibleCredit.x);
          if (gap >= 20) {
            columnLayout = {debitCenter:possibleDebit.x,creditCenter:possibleCredit.x,gap};
            headersFound = true;
          }
        }
        continue;
      }
      if (!token || !columnLayout) continue;
      const date = isoDate(token,closingMonth);
      if (date === null) {
        needsMonth = true;
        continue;
      }
      const prefix = token[0].length;
      const valueDate = text.slice(prefix).match(dateToken);
      const labelStart = prefix + (valueDate?.[0].length ?? 0);
      const candidates = [];
      for (const match of text.slice(labelStart).matchAll(amountInLine)) {
        const index = labelStart + match.index;
        const center = line.xAt(index + Math.floor(match[1].length / 2));
        const debitDistance = Math.abs(center-columnLayout.debitCenter);
        const creditDistance = Math.abs(center-columnLayout.creditCenter);
        if (Math.min(debitDistance,creditDistance) > columnLayout.gap * .65 ||
          Math.abs(debitDistance-creditDistance) < columnLayout.gap * .12) continue;
        candidates.push({match,index,type:debitDistance < creditDistance ? 'expense' : 'income'});
      }
      if (!date || candidates.length !== 1) {
        skipped += 1;
        continue;
      }
      const {match,index,type} = candidates[0];
      const description = text.slice(labelStart,index).replace(/^\*+\s*/,'').trim();
      if (!description || /^(?:total|solde|report)(?:\s|$)/.test(normalize(description))) continue;
      const cents = Number(match[1].replace(/[^0-9]/g,''));
      const minus = /^[−-]/.test(match[1]) || match[2] === '−';
      const plus = match[1].startsWith('+') || match[2] === '+';
      if (!cents || !Number.isSafeInteger(cents) || (minus && type !== 'expense') || (plus && type !== 'income')) {
        skipped += 1;
        continue;
      }
      operations.push({description:description.slice(0,100),date,cents,type});
    }
  }
  return {operations,needsMonth,skipped,hasText,headersFound};
}
