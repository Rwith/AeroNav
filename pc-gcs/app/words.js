'use strict';
// The page was written for a phone. pc.words.json has its words that would be wrong on a PC: [old, new]. The test checks that each is still there.
const words = (s, swaps) => swaps.reduce((t, [a, b]) => t.split(a).join(b), s)
  .replace(/(?<=[\s'">`(—·])([Tt])ap(?= (?:<|[A-Za-z]))/g, (m, t) => t === 'T' ? 'Click' : 'click').replace(/\b(a|extra) tap\b/g, '$1 click').replace(/[Tt]ap or hold/g, 'click or hold');
module.exports = { words };
