// Pseudo-games of "nothing special here" mixed into every observed win rate,
// so small samples cannot dominate a recommendation. Matchups and duos replace
// this with a value fitted per role pair (see pair-prior.ts) when the dataset
// is large enough. In split-sample tests on real 30-day data, this level
// predicted unseen games better than the more cautious levels.
export const PRIOR_GAMES = 1000;

// How many games of a champion's 30-day win rate are mixed into its win rate on
// the current patch. Most champions barely change between patches (about 0.3
// points), so the first days of a patch say less than the month before it.
// Replaying a patch from 3% to 60% complete, 5000 predicted the rest of it
// clearly better than 1000 (0.43 instead of 0.73 points of error at the start).
// Higher values were slightly better on average, but slow to notice real buffs
// and nerfs.
export const CHAMPION_PRIOR_GAMES = 5000;
