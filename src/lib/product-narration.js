export function narrationClips(text) {
  const words = [...text.matchAll(/\S+/gu)];
  const clips = [];
  let start = 0;
  while (start < words.length) {
    let end = start + 1;
    while (end < words.length && end - start < 36 && words[end].index + words[end][0].length - words[start].index <= 230) {
      if (end - start >= 20 && /[.!?]$/.test(words[end - 1][0])) break;
      end++;
    }
    const first = words[start].index;
    const last = words[end - 1];
    clips.push({
      text: text.slice(first, last.index + last[0].length),
      words: words.slice(start, end).map((word) => ({ text: word[0], index: word.index })),
    });
    start = end;
  }
  return clips;
}

const normalized = (word) => word.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

export function matchWordTimes(words, transcript) {
  const timed = Array.isArray(transcript) ? transcript.filter(({ text, start, end }) =>
    typeof text === "string" && Number.isFinite(start) && Number.isFinite(end) && start >= 0 && end >= start,
  ).slice(0, 120) : [];
  const left = words.map(({ text }) => normalized(text));
  const right = timed.map(({ text }) => normalized(text));
  const scores = Array.from({ length: left.length + 1 }, () => new Uint8Array(right.length + 1));
  for (let i = left.length - 1; i >= 0; i--) {
    for (let j = right.length - 1; j >= 0; j--) {
      scores[i][j] = left[i] && left[i] === right[j]
        ? 1 + scores[i + 1][j + 1]
        : Math.max(scores[i + 1][j], scores[i][j + 1]);
    }
  }
  const matches = [];
  for (let i = 0, j = 0; i < left.length && j < right.length;) {
    if (left[i] && left[i] === right[j]) {
      matches.push({ index: words[i].index, start: timed[j].start, end: timed[j].end });
      i++;
      j++;
    } else if (scores[i + 1][j] >= scores[i][j + 1]) i++;
    else j++;
  }
  return matches;
}

export function completeWordTimes(words, matches, duration) {
  const timing = new Map(matches.map((entry) => [entry.index, entry]));
  const result = [];
  for (let i = 0; i < words.length;) {
    const mark = timing.get(words[i].index);
    if (mark) {
      result.push(mark);
      i++;
      continue;
    }
    const start = result.at(-1)?.end ?? 0;
    let next = i + 1;
    while (next < words.length && !timing.has(words[next].index)) next++;
    const end = timing.get(words[next]?.index)?.start ?? duration;
    const interval = Math.max(0, end - start) / (next - i);
    for (let offset = 0; i < next; i++, offset++) {
      result.push({ index: words[i].index, start: start + offset * interval, end: start + (offset + 1) * interval });
    }
  }
  return result;
}
