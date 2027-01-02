// A gap of a sentence stands in its text as a row of underscores or hyphens; the number of the signs before it is its position.
const ROW_OF_A_GAP = /_{3,}|-{3,}/g;

export type Piece<TGap> = { text: string } | { gap: TGap };

type Place<TGap> = { gap: TGap; from: number; to: number };

// The text of a sentence and its gaps in the order they are read. The row of a gap gives way to it: what stands in the
// gap is shown there. Where there is no row nothing is taken out, and a gap without a place stands after the text.
export function piecesOf<TGap extends { position?: number | null }>(
  text: string,
  gaps: readonly TGap[],
): Piece<TGap>[] {
  const rows = [...text.matchAll(ROW_OF_A_GAP)].map(({ index, 0: row }) => ({
    from: index,
    to: index + row.length,
  }));
  const placeOf = (gap: TGap): Place<TGap> => {
    const at = Math.min(Math.max(gap.position ?? text.length, 0), text.length);
    const row = rows.find(({ from, to }) => from <= at && at < to);
    return { gap, from: row?.from ?? at, to: row?.to ?? at };
  };
  const pieces: Piece<TGap>[] = [];
  let read = 0;
  const readUntil = (end: number) => {
    if (end > read) {
      pieces.push({ text: text.slice(read, end) });
    }
  };
  for (const { gap, from, to } of gaps.map(placeOf).sort((one, other) => one.from - other.from)) {
    readUntil(from);
    pieces.push({ gap });
    read = Math.max(read, to);
  }
  readUntil(text.length);
  return pieces;
}
