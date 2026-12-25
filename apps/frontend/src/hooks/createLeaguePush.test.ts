import { expect, test } from "bun:test";
import { createLeaguePush } from "./createLeaguePush";

test("a failed push can be sent again, a successful one is not repeated", async () => {
    const sent: string[] = [];
    let problem: string | undefined = "busy";
    const push = createLeaguePush(async (value: string) => {
        sent.push(value);
        return problem;
    });
    await push.send("a");
    problem = undefined;
    push.sendOnce("a");
    await Promise.resolve();
    push.sendOnce("a");
    expect(sent).toEqual(["a", "a"]);
});
