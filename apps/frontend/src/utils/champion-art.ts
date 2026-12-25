/** Square art with the champion's face in the middle, larger than the icon. */
export function championTileUrl(championId: string) {
    // Data Dragon spells this one differently for its splash art.
    const id = championId === "Fiddlesticks" ? "FiddleSticks" : championId;
    return `https://ddragon.leagueoflegends.com/cdn/img/champion/tiles/${id}_0.jpg`;
}
