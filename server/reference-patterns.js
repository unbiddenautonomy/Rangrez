// TEMPORARY reference windows. NOT Rangrez originals.
//
// What: the 26 community/promo window layouts listed in the fan card renderer at
// https://gitlab.com/jirsis/sagrada-generator (card.txt), converted to our row format.
// Why they are here: Rangrez is private for now, and these give us a calibrated set of
// externally designed boards to playtest against and to compare with our own difficulty tiers.
// Why they are temporary: they are someone else's published designs, not ours. Turn them off
// (ENABLED = false) or delete this file before Rangrez goes public. Nothing else depends on it.
// Display names are neutral ("Reference 1A"); the original card name is kept in `source` only.
//
// Each row is 5 cells: "." = open, R/Y/G/B/P = color, 1-6 = value. Difficulty = favor tokens,
// as printed on the original card.
const ENABLED = true;

const PATTERNS = [
  { id: "r-1A", name: "Reference 1A", difficulty: 5, rows: ["3.R.2", ".G6P.", "Y.1.B", ".5.4."], temporary: true, source: "Vitraux (1A)" },
  { id: "r-1B", name: "Reference 1B", difficulty: 4, rows: ["12...", "GB41.", ".GB61", "63..."], temporary: true, source: "Balboa Bay (1B)" },
  { id: "r-2A", name: "Reference 2A", difficulty: 6, rows: ["1B2Y5", "R3P6G", "2Y1B3", "G4R5P"], temporary: true, source: "AlpenGlow (2A)" },
  { id: "r-2B", name: "Reference 2B", difficulty: 6, rows: ["12343", "21654", "32165", "43456"], temporary: true, source: "Komorebi (2B)" },
  { id: "r-3A", name: "Reference 3A", difficulty: 5, rows: ["6.G.1", ".3YG.", ".R2Y.", "1.R.6"], temporary: true, source: "Flood Games (3A)" },
  { id: "r-3B", name: "Reference 3B", difficulty: 3, rows: ["R.GY.", ".RYG.", ".YR.G", "Y..R."], temporary: true, source: "International Tabletop Day (3B)" },
  { id: "r-4A", name: "Reference 4A", difficulty: 6, rows: ["6.Y.1", ".Y.Y.", ".B2B.", "14B36"], temporary: true, source: "Board Game Geek (4A)" },
  { id: "r-4B", name: "Reference 4B", difficulty: 3, rows: ["Y.Y.6", ".Y2..", "...4B", "15.B."], temporary: true, source: "Board Game Geek (4B)" },
  { id: "r-5A", name: "Reference 5A", difficulty: 6, rows: ["...G.", "2R.6B", ".54G6", "1R.2B"], temporary: true, source: "Watch it Played (5A)" },
  { id: "r-5B", name: "Reference 5B", difficulty: 3, rows: [".....", "5R4G6", "6352B", "....1"], temporary: true, source: "Watch it Played (5B)" },
  { id: "r-6A", name: "Reference 6A", difficulty: 6, rows: [".B.P.", "B263P", "..5..", "P431B"], temporary: true, source: "Man vs Meeple (6A)" },
  { id: "r-6B", name: "Reference 6B", difficulty: 3, rows: [".B.P.", "B.6.P", ".2.3.", "..5.1"], temporary: true, source: "Man vs Meeple (6B)" },
  { id: "r-7A", name: "Reference 7A", difficulty: 6, rows: [".3.4.", "5.6.1", ".2.3.", "1.5R5"], temporary: true, source: "Game Boy Geek (7A)" },
  { id: "r-7B", name: "Reference 7B", difficulty: 3, rows: [".3.4.", "5.6.1", ".2R3.", "....R"], temporary: true, source: "Game Boy Geek (7B)" },
  { id: "r-8A", name: "Reference 8A", difficulty: 4, rows: ["2.1..", ".PY1G", "B6G..", ".5B6."], temporary: true, source: "Apollo (8A)" },
  { id: "r-8B", name: "Reference 8B", difficulty: 3, rows: ["2.Y..", ".Y1GP", ".G5B.", ".B62."], temporary: true, source: "Godfather (8B)" },
  { id: "r-9A", name: "Reference 9A", difficulty: 6, rows: [".B.P.", "B263P", ".P5B.", "4.3.1"], temporary: true, source: "Man vs Meepl3 (9A)" },
  { id: "r-9B", name: "Reference 9B", difficulty: 3, rows: [".B.P.", "P.6.B", ".2.3.", "..5.1"], temporary: true, source: "Man vs Meepl3 (9B)" },
  { id: "r-10A", name: "Reference 10A", difficulty: 6, rows: [".R.B.", "R263B", ".B5R.", "4.3.1"], temporary: true, source: "Man vs Meepl3 (10A)" },
  { id: "r-10B", name: "Reference 10B", difficulty: 3, rows: [".R.B.", "B.6.R", ".2.3.", "..5.1"], temporary: true, source: "The Dice Tower (10B)" },
  { id: "r-11A", name: "Reference 11A", difficulty: 6, rows: ["Y..3.", ".B5..", ".43PR", ".31GP"], temporary: true, source: "We <3 our FLGS (11A)" },
  { id: "r-11B", name: "Reference 11B", difficulty: 3, rows: ["Y..3.", ".B5..", ".43PR", ".3..P"], temporary: true, source: "We <3 our FLGS (11B)" },
  { id: "r-12A", name: "Reference 12A", difficulty: 6, rows: [".B1..", "4.B.6", ".5.R1", "B.3.2"], temporary: true, source: "Tantrum House (12A)" },
  { id: "r-12B", name: "Reference 12B", difficulty: 3, rows: [".B1..", "..B.6", ".5.R1", "..3.2"], temporary: true, source: "Tantrum House (12B)" },
  { id: "r-13A", name: "Reference 13A", difficulty: 6, rows: ["..1..", ".6P2.", "5B4R3", ".Y.G."], temporary: true, source: "RiaCon (13A)" },
  { id: "r-13B", name: "Reference 13B", difficulty: 5, rows: [".4.2.", ".R1P.", "G3Y5B", "5.2.6"], temporary: true, source: "RiaCon (13B)" },
];

module.exports = { ENABLED, PATTERNS: ENABLED ? PATTERNS : [] };
