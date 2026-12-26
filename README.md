# DraftGap Ultra

This repo enhances the original DraftGap with stronger statistics and extra analysis. This was made for personal use with no guarantee of accuracy.

It is tuned for winning solo queue, where teammates and opponents are strangers. There are no scoring settings: suggestions use champion strength plus matchups and duos with the picks that are already known, and unknown players are treated as average.

What differs from the original:

- Matchup and duo statistics are trusted according to how much each role pair really varies, measured from the data, instead of one fixed amount.
- Off-role picks with tiny samples are pulled toward what rare picks usually win.
- Flex picks are scored for every valid role assignment, weighted by its likelihood. This applies to pick and ban suggestions.
- The desktop app shows one thing at a time: your three best picks during the draft, then your build once all enemies have picked. Clicking a champion on your turn locks it in through the League client. With "Auto lock in" on, the champion you selected in League, or else the best pick, is locked in when 5 seconds are left. "Auto ban" does the same with your ban, and never bans a champion that you or a teammate wants to play. Bans are ranked by how often a champion is played times how much it hurts, also against the champion you declared or else your three best picks, mostly the first. Those picks are never banned, and general strength does not count in roles where a teammate has yet to choose, because they are as likely to get that champion as the enemy. What a teammate only hovers counts half. The full list of picks is one click away.
- Rarely played picks stay hidden unless you search for them in the full list, because their win rates mostly come from one-tricks.
- The desktop app can download data for your own rank.
- With a Riot API key in the desktop settings, suggestions also account for how you do on each champion and role in ranked solo queue, compared with what your drafts in those games should have won. Your matches are saved in full on your computer, so they are only downloaded once; "Remove" in the settings deletes them. The key is stored unencrypted in the app data folder on your computer and only sent to Riot.
- The build screen (desktop only, from Lolalytics statistics) pairs each rune with items that its players really build, and changes boots and items for the enemy champions. Junglers also get their jungle item. Item win rates count for little, because players who are already winning buy more of them.
- Runes, the build and summoner spells can be pushed to the League client, by button or automatically after locking in (off until you turn it on). DraftGap only uses one rune page, "DraftGap runes", and one item set, "DraftGap build", and replaces those each time. Settings has all the automatic switches, and whether Flash goes on D or F.

## Building the Windows app

1. Install [Bun](https://bun.sh), [Rust](https://rustup.rs) and, from the [Visual Studio Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/), "Desktop development with C++".
2. Double-click `build.bat`. The installer ends up in the `dist` folder. The first build takes several minutes, later ones reuse most of it.

If it fails at `light.exe`, turn on the optional Windows feature "VBSCRIPT".

---

DraftGap.com is a site and desktop application which helps you pick and draft your League of Legends team. It suggests champions based on the meta, their matchups with every opponent champion, and every ally duo.

If you ever wondered what champion to pick, which is the best champion you could have picked, or if the game was truly lost in draft, DraftGap is for you.

Find it at [draftgap.com](https://draftgap.com), or download the app, which integrates with the League client to automatically synchronize with the current draft in champ select.
