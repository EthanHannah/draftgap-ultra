// Pseudo-games of "nothing special here" mixed into every observed win rate,
// so small samples cannot dominate a recommendation. Matchups and duos replace
// this with a value fitted per role pair (see pair-prior.ts) when the dataset
// is large enough. In split-sample tests on real 30-day data, this level
// predicted unseen games better than the more cautious levels.
export const PRIOR_GAMES = 1000;
