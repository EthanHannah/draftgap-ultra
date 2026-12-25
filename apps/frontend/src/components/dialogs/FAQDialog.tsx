import { DialogContent, DialogHeader, DialogTitle } from "../common/Dialog";

export function FAQDialog() {
    return (
        <DialogContent class="max-w-2xl">
            <DialogHeader>
                <DialogTitle>FAQ</DialogTitle>
            </DialogHeader>
            <div>
                <h2 class="text-2xl uppercase">What is DraftGap?</h2>
                <p class="font-body">
                    DraftGap is a tool to help you pick the best champion for
                    each situation. In the table, you can see all possible
                    champions to pick, and their winrates when picked in this
                    teamcomp.
                </p>
            </div>

            <div>
                <h2 class="text-2xl uppercase">How does this work?</h2>
                <p class="font-body">
                    DraftGap analyzes a couple of statistics, the base winrates
                    of champions, the winrates of duo's within each team and
                    every matchup between the two teams. A nearly full team that
                    deals more than 70% physical or magic damage gets a small
                    penalty. It calculates the winrate of each team comp after
                    picking a possible champion, and shows this in the table.
                    The statistical method is based on the work of{" "}
                    <a
                        href="https://www.youtube.com/@Jayensee"
                        class="text-blue-500"
                        target="_blank"
                    >
                        Jayensee
                    </a>{" "}
                    and is explained in his{" "}
                    <a
                        href="https://www.youtube.com/watch?v=YQkWmysNBt8"
                        class="text-blue-500"
                        target="_blank"
                    >
                        great video
                    </a>
                    .
                </p>
            </div>

            <div>
                <h2 class="text-2xl uppercase">
                    Does DraftGap have any shortcomings?
                </h2>
                <p class="font-body">
                    DraftGap only knows what champions win with on average. It
                    does not know how well you play a champion, unless you
                    connect your own results in the settings, which can matter
                    more than the difference between two suggestions. It also
                    does not understand whole team identities such as poke,
                    dive, or split push. Treat close suggestions as ties and
                    pick the one you play best.
                </p>
            </div>

            <div>
                <h2 class="text-2xl uppercase">Where is the data from?</h2>
                <p class="font-body">
                    The data used are the current Emerald+{" "}
                    <a
                        href="https://lolalytics.com"
                        class="text-blue-500"
                        target="_blank"
                    >
                        Lolalytics
                    </a>{" "}
                    solo/duo winrates from all regions of the last 30 days. The
                    data is updated every 12 hours.
                </p>
            </div>

            <div>
                <h2 class="text-2xl uppercase">
                    Can I use data from my own rank?
                </h2>
                <p class="font-body">
                    Yes, in the desktop app. Open the settings to download data
                    for a rank. Narrow ranks have fewer games, so their matchup
                    and duo numbers are less reliable.
                </p>
            </div>

            <div>
                <h2 class="text-2xl uppercase">What is the You column?</h2>
                <p class="font-body">
                    How you do on a champion in that role in ranked solo queue,
                    compared with what you usually win. A few games barely
                    count, a hundred or more count for a lot. Games in other
                    roles count for less. To use it, add your Riot ID and a Riot
                    API key in the settings of the desktop app. Champions you
                    hardly know get up to 4 points less, because first games
                    usually go worse. A dash means you know the champion but
                    have no ranked games on it.
                </p>
            </div>

            <div>
                <h2 class="text-2xl uppercase">
                    Why can I not find a champion in the list?
                </h2>
                <p class="font-body">
                    Rarely played picks are hidden, because their winrates
                    mostly come from dedicated one-tricks. Search for the
                    champion or add it to your favourites to see it anyway.
                </p>
            </div>

            <p class="font-body font-bold">
                If you have any other questions, feedback, bug reports or
                feature requests, feel free to send an email to:{" "}
                <a
                    href="mailto:vigovlugt+draftgap@gmail.com"
                    class="text-blue-500 font-normal"
                    target="_blank"
                >
                    vigovlugt+draftgap@gmail.com
                </a>
            </p>
        </DialogContent>
    );
}
