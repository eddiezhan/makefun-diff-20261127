// makefun-diff 1.0.0: make.fun's own line diff (MIT, LICENSE), derived from jsdiff 9.0.0's Myers line diff (its
// src/diff/base.js and src/diff/line.js, BSD-3-Clause, Copyright (c) 2009-2015, Kevin Decker; NOTICE carries its
// licence word for word). diffPatch({ old, new }) returns make.fun's own patch of the two texts, a string, by the rule
// below; jsdiff's own patch and its own choice between equally short edit scripts are not this rule's.
//
// Lines. A text is cut after every "\n" (the only separator; a "\r" is part of its line), and a last line with no "\n"
// is a line too, one that ends its file without a newline. The empty text has no lines; "\n" has one, an empty line.
// Two lines are equal when they are the same code units, their "\n" (or its absence) included.
//
// The edit script. The lines both texts share at their start are kept (the longest common prefix), then the lines
// both share at their end, of the lines left (the longest common suffix). Between them, Myers's greedy search runs
// from the first lines: for d = 0, 1, 2, ... edits and each diagonal k = x - y from -d to d in steps of 2 (x old lines
// and y new lines consumed), the furthest point a path of d edits reaches on k is either one old line past the
// furthest (d-1)-point on diagonal k - 1 (a deletion) or one new line past the furthest (d-1)-point on diagonal k + 1
// (an insertion), whichever lies further into the old text, and the deletion when both reach the same point; a move
// past the end of either text is no candidate, and jsdiff's pruning of diagonals at the edges is not done. From that
// point the path keeps every line equal in both texts as far as it can. The first path to reach the ends of both
// texts is the edit script, with the path it extends (and its own history) as its history.
//
// The patch. A first line "makefun-diff/1 old=<N> new=<M> hunks=<H> deleted=<D> inserted=<I>" (the texts' line
// counts, the hunks and the deleted and inserted lines), then each hunk: a line "@ <os> <ol> <ns> <nl>", where os is
// one more than the old lines before the hunk and ol the old lines it covers (ns and nl the same in the new text),
// then one line per line it covers: "=" and the line for a kept line, "-" for a deleted one, "+" for an inserted
// one. Each run of changes between two kept lines lists its deletions, then its insertions. A hunk holds every change
// run with up to 3 kept lines before and after it, and two runs with at most 6 kept lines between them share a
// hunk, every kept line between them shown. A line that ends its file without a newline is written with one and
// followed by a line "%". Identical texts are the first line alone, hunks=0.

/** The patch's first word. */
export const FORMAT = 'makefun-diff/1';

/** The kept lines a hunk shows before and after each change run. */
export const CONTEXT = 3;

/** The op of a kept, a deleted and an inserted line, as the patch writes them. */
const KEEP = '=';
const DELETE = '-';
const INSERT = '+';

/** A text's lines, each with its "\n" (the last one without, when the text does not end in one). */
export function tokenize(text) {
  const parts = text.split('\n');
  const lines = [];
  const last = parts.length - 1;
  for (let i = 0; i < last; i++) lines.push(`${parts[i]}\n`);
  if (parts[last] !== '') lines.push(parts[last]);
  return lines;
}

// ---------------------------------------------------------------- Myers's search (after jsdiff 9.0.0 base.js)

/** The path extended by one deletion or insertion, a run of one kind growing by one line (jsdiff's addToPath). */
function addToPath(path, kind, oldPosInc) {
  const last = path.lastComponent;
  if (last !== undefined && last.kind === kind) {
    return { oldPos: path.oldPos + oldPosInc, lastComponent: { count: last.count + 1, kind, previousComponent: last.previousComponent } };
  }
  return { oldPos: path.oldPos + oldPosInc, lastComponent: { count: 1, kind, previousComponent: last } };
}

/** The path extended along its diagonal over every line equal in both (jsdiff's extractCommon); its new position. */
function extractCommon(path, newTokens, oldTokens, diagonal) {
  const newLen = newTokens.length;
  const oldLen = oldTokens.length;
  let oldPos = path.oldPos;
  let newPos = oldPos - diagonal;
  let common = 0;
  while (newPos + 1 < newLen && oldPos + 1 < oldLen && oldTokens[oldPos + 1] === newTokens[newPos + 1]) {
    newPos++;
    oldPos++;
    common++;
  }
  if (common > 0) path.lastComponent = { count: common, kind: KEEP, previousComponent: path.lastComponent };
  path.oldPos = oldPos;
  return newPos;
}

/** The runs of the edit script of oldTokens into newTokens: [{ kind, count }], in order (the header's rule). */
function linkedEditRuns(oldTokens, newTokens) {
  const oldLen = oldTokens.length;
  const newLen = newTokens.length;
  const runsOf = (lastComponent) => {
    const runs = [];
    for (let c = lastComponent; c !== undefined; c = c.previousComponent) runs.push({ kind: c.kind, count: c.count });
    return runs.reverse();
  };
  // Positions are jsdiff's: oldPos the last old line consumed (-1 for none), a diagonal's index offset by maxEdit.
  const maxEdit = oldLen + newLen;
  const offset = maxEdit + 1;
  const bestPath = new Array(2 * maxEdit + 3);
  bestPath[offset] = { oldPos: -1, lastComponent: undefined };
  let newPos = extractCommon(bestPath[offset], newTokens, oldTokens, 0);
  if (bestPath[offset].oldPos + 1 >= oldLen && newPos + 1 >= newLen) return runsOf(bestPath[offset].lastComponent);
  for (let d = 1; d <= maxEdit; d++) {
    for (let k = -d; k <= d; k += 2) {
      const removePath = bestPath[offset + k - 1];
      const addPath = bestPath[offset + k + 1];
      // Nothing else reads diagonal k - 1 at this d (k - 2 read it as its insertion's path already).
      if (removePath !== undefined) bestPath[offset + k - 1] = undefined;
      const canRemove = removePath !== undefined && removePath.oldPos + 1 < oldLen;
      const canAdd = addPath !== undefined && addPath.oldPos - k < newLen;
      if (!canRemove && !canAdd) {
        bestPath[offset + k] = undefined;
        continue;
      }
      // make.fun's tie-break: the candidate further into the old text, and the deletion when both reach one point.
      const byDeletion = canRemove ? removePath.oldPos + 1 : -2;
      const byInsertion = canAdd ? addPath.oldPos : -2;
      const path = byDeletion >= byInsertion ? addToPath(removePath, DELETE, 1) : addToPath(addPath, INSERT, 0);
      newPos = extractCommon(path, newTokens, oldTokens, k);
      if (path.oldPos + 1 >= oldLen && newPos + 1 >= newLen) return runsOf(path.lastComponent);
      bestPath[offset + k] = path;
    }
  }
  throw new Error('makefun-diff: the search ended without reaching both ends');
}

// 用定宽的对角线记录代替每次迭代分配路径对象，保持规则规定的删除优先。
const MAX_TRACE_DEPTH = 5500;

function uniquePositions(codes, size) {
  const positions = new Int32Array(size);
  for (let i = 0; i < codes.length; i++) {
    const code = codes[i];
    positions[code] = positions[code] === 0 ? i + 1 : -1;
  }
  return positions;
}

function requiredSuffix(codes, otherPositions) {
  const required = new Int32Array(codes.length + 1);
  for (let i = codes.length - 1; i >= 0; i--) {
    required[i] = required[i + 1] + (otherPositions[codes[i]] === 0 ? 1 : 0);
  }
  return required;
}

function matchGap(oldCodes, newCodes, oldStart, newStart, oldEnd, newEnd, gapRow) {
  let kept = 0;
  while (oldStart < oldEnd && newStart < newEnd && oldCodes[oldStart] === newCodes[newStart]) {
    oldStart++;
    newStart++;
    kept++;
  }
  while (oldStart < oldEnd && newStart < newEnd && oldCodes[oldEnd - 1] === newCodes[newEnd - 1]) {
    oldEnd--;
    newEnd--;
    kept++;
  }
  const width = newEnd - newStart;
  const height = oldEnd - oldStart;
  if (width === 0 || height === 0 || width * height > 4096) return kept;
  gapRow.fill(0, 0, width + 1);
  for (let oldIndex = oldStart; oldIndex < oldEnd; oldIndex++) {
    let diagonal = 0;
    for (let j = 1; j <= width; j++) {
      const above = gapRow[j];
      gapRow[j] = oldCodes[oldIndex] === newCodes[newStart + j - 1]
        ? diagonal + 1 : Math.max(above, gapRow[j - 1]);
      diagonal = above;
    }
  }
  return kept + gapRow[width];
}

export function remainingBounds(oldCodes, newCodes, codeCount) {
  const oldPositions = uniquePositions(oldCodes, codeCount + 1);
  const newPositions = uniquePositions(newCodes, codeCount + 1);
  const oldRequired = requiredSuffix(oldCodes, newPositions);
  const newRequired = requiredSuffix(newCodes, oldPositions);

  // 唯一同行在新文本位置的最长递增子序列，是一条可行的共同子序列骨架。
  const tails = new Int32Array(oldCodes.length);
  const preceding = new Int32Array(oldCodes.length);
  let count = 0;
  for (let i = 0; i < oldCodes.length; i++) {
    const code = oldCodes[i];
    const position = newPositions[code];
    if (oldPositions[code] <= 0 || position <= 0) continue;
    let begin = 0;
    let end = count;
    while (begin < end) {
      const mid = (begin + end) >>> 1;
      if (newPositions[oldCodes[tails[mid]]] < position) begin = mid + 1;
      else end = mid;
    }
    preceding[i] = begin === 0 ? -1 : tails[begin - 1];
    tails[begin] = i;
    if (begin === count) count++;
  }

  // 骨架间的小段补上最长匹配；大段只匹配相同的开头和结尾。所得编辑数只作上界。
  const gapRow = new Uint16Array(4097);
  let oldEnd = oldCodes.length;
  let newEnd = newCodes.length;
  let matched = count;
  let anchor = count === 0 ? -1 : tails[count - 1];
  while (anchor >= 0) {
    const nextIndex = newPositions[oldCodes[anchor]] - 1;
    matched += matchGap(oldCodes, newCodes, anchor + 1, nextIndex + 1, oldEnd, newEnd, gapRow);
    oldEnd = anchor;
    newEnd = nextIndex;
    anchor = preceding[anchor];
  }
  matched += matchGap(oldCodes, newCodes, 0, 0, oldEnd, newEnd, gapRow);
  return { oldRequired, newRequired, limit: oldCodes.length + newCodes.length - 2 * matched };
}

function editRuns(oldTokens, newTokens) {
  const oldLen = oldTokens.length;
  const newLen = newTokens.length;
  let common = 0;
  while (common < oldLen && common < newLen && oldTokens[common] === newTokens[common]) common++;
  if (common === oldLen && common === newLen) {
    return common ? [{ kind: KEEP, count: common }] : [];
  }

  // 为旧文本的不同文本行分配正整数，未在旧文本出现的新行用 0。热循环只比较整数。
  const ids = new Map();
  const oldCodes = Int32Array.from(oldTokens, (line) => {
    let id = ids.get(line);
    if (id === undefined) {
      id = ids.size + 1;
      ids.set(line, id);
    }
    return id;
  });
  const newCodes = Int32Array.from(newTokens, (line) => ids.get(line) ?? 0);
  const bounds = remainingBounds(oldCodes, newCodes, ids.size);
  const maxDeleted = (bounds.limit + oldLen - newLen) / 2;
  const maxInserted = (bounds.limit + newLen - oldLen) / 2;
  const oldRequired = bounds.oldRequired;
  const newRequired = bounds.newRequired;
  // 存储旧坐标加一，让初始化的零表示不可达。两边留空位以免搜索时单独判断边界。
  const Row = oldLen < 65535 ? Uint16Array : Uint32Array;
  const trace = [Row.of(0, common + 1, 0)];
  const limit = Math.min(bounds.limit, MAX_TRACE_DEPTH);
  for (let depth = 1; depth <= limit; depth++) {
    const previous = trace[depth - 1];
    const first = Math.max(0, depth - maxInserted);
    const last = Math.min(depth, maxDeleted);
    const row = new Row(last + 3);
    for (let index = first; index <= last; index++) {
      const diagonal = 2 * index - depth;
      const removal = previous[index] - 1;
      const insertion = previous[index + 1] - 1;
      const afterDeletion = removal >= 0 && removal < oldLen ? removal + 1 : -1;
      const afterInsertion = insertion >= 0 && insertion - diagonal <= newLen ? insertion : -1;
      let oldPos = Math.max(afterDeletion, afterInsertion);
      if (oldPos < 0) continue;
      let newPos = oldPos - diagonal;
      // 缺席行只能分别删除或插入。继续前进也无法降低某类已花及必花编辑的总和。
      if (index + oldRequired[oldPos] > maxDeleted || depth - index + newRequired[newPos] > maxInserted) continue;
      while (oldPos < oldLen && newPos < newLen && oldCodes[oldPos] === newCodes[newPos]) {
        oldPos++;
        newPos++;
      }
      if (oldPos === oldLen && newPos === newLen) {
        return reconstructRuns(trace, depth, diagonal, oldLen, newLen);
      }
      row[index + 1] = oldPos + 1;
    }
    trace.push(row);
  }
  // 对特别远的编辑距离使用原有路径结构，避免定宽轨迹超出内存预算。
  return linkedEditRuns(oldTokens, newTokens);
}

function reconstructRuns(trace, depth, diagonal, oldLen, newLen) {
  const runs = [];
  let oldPos = oldLen;
  for (let layer = depth; layer > 0; layer--) {
    const previous = trace[layer - 1];
    const index = (diagonal + layer) / 2;
    const removal = previous[index] - 1;
    const insertion = previous[index + 1] - 1;
    const afterDeletion = removal >= 0 && removal < oldLen ? removal + 1 : -1;
    const afterInsertion = insertion >= 0 && insertion - diagonal <= newLen ? insertion : -1;
    const deleting = afterDeletion >= afterInsertion;
    const beforeCommon = deleting ? afterDeletion : afterInsertion;
    if (oldPos > beforeCommon) runs.push({ kind: KEEP, count: oldPos - beforeCommon });
    runs.push({ kind: deleting ? DELETE : INSERT, count: 1 });
    oldPos = deleting ? removal : insertion;
    diagonal += deleting ? -1 : 1;
  }
  if (oldPos > 0) runs.push({ kind: KEEP, count: oldPos });
  return runs.reverse();
}

// ---------------------------------------------------------------- the patch

/** A line as the patch writes it: its op, the line, a newline, and "%" on a line of its own when it had none. */
function written(op, line) {
  return line.endsWith('\n') ? `${op}${line}` : `${op}${line}\n%\n`;
}

/** make.fun's own patch of input.old into input.new (the header). */
export function diffPatch(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const a = tokenize(input.old);
  const b = tokenize(input.new);
  const n = a.length;
  const m = b.length;
  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && a[prefix] === b[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && a[n - 1 - suffix] === b[m - 1 - suffix]) suffix++;
  const runs = [];
  if (prefix > 0) runs.push({ kind: KEEP, count: prefix });
  runs.push(...editRuns(a.slice(prefix, n - suffix), b.slice(prefix, m - suffix)));
  if (suffix > 0) runs.push({ kind: KEEP, count: suffix });

  // The change runs: each a stretch of deletions and insertions between two kept lines, at old line o and new line p.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (const r of runs) {
    if (r.kind === KEEP) {
      o += r.count;
      p += r.count;
      continue;
    }
    let c = changes.at(-1);
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (r.kind === DELETE) {
      c.dels += r.count;
      o += r.count;
      deleted += r.count;
    } else {
      c.ins += r.count;
      p += r.count;
      inserted += r.count;
    }
  }

  // The hunks: change runs at most 2 * CONTEXT kept lines apart share one.
  const hunks = [];
  for (const c of changes) {
    const h = hunks.at(-1);
    const prev = h?.at(-1);
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }
  const out = [`${FORMAT} old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (const h of hunks) {
    const first = h[0];
    const last = h.at(-1);
    const oldStart = Math.max(0, first.o - CONTEXT);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(CONTEXT, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) out.push(written(KEEP, a[at]));
      for (let i = 0; i < c.dels; i++) out.push(written(DELETE, a[c.o + i]));
      for (let i = 0; i < c.ins; i++) out.push(written(INSERT, b[c.p + i]));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(written(KEEP, a[at]));
  }
  return out.join('');
}

export { diffPatch as run };
