import type { DesignClip } from "../studio-layout";
import {
    PendingOp,
    applyPending,
    isSettled,
    retireSettled,
} from "../optimistic-timeline";

const clip = (over: Partial<DesignClip> & { elementId: string }): DesignClip => ({
    kind: "image",
    trackIndex: 1,
    startMs: 0,
    durationMs: 1000,
    ...over,
});

const SERVER: DesignClip[] = [
    clip({ elementId: "scene-1", kind: "scene", trackIndex: 0, startMs: 0, durationMs: 4000 }),
    clip({ elementId: "hero", trackIndex: 1, startMs: 0, durationMs: 3000 }),
    clip({ elementId: "score", kind: "music", trackIndex: 3, startMs: 0, durationMs: 4000 }),
];

const retime = (id: number, elementId: string, startMs: number, durationMs: number): PendingOp => ({
    id,
    kind: "retime",
    elementId,
    startMs,
    durationMs,
});

describe("applyPending", () => {
    it("hands back the very same array when nothing is in flight", () => {
        // Reference equality, not deep equality: a new array every render
        // makes every memo downstream miss, on the by-far commonest path.
        const got = applyPending(SERVER, []);
        expect(got.clips).toBe(SERVER);
        expect(got.pending.size).toBe(0);
    });

    it("draws a dragged clip where the user put it, and marks it pending", () => {
        const got = applyPending(SERVER, [retime(1, "hero", 1500, 3000)]);
        const hero = got.clips.find((c) => c.elementId === "hero")!;
        expect(hero.startMs).toBe(1500);
        expect(got.pending.has("hero")).toBe(true);
        // Only the clip that moved.
        expect(got.pending.has("score")).toBe(false);
    });

    it("does not mutate the server's clips", () => {
        applyPending(SERVER, [retime(1, "hero", 9000, 100)]);
        expect(SERVER.find((c) => c.elementId === "hero")!.startMs).toBe(0);
    });

    it("removes a deleted clip immediately", () => {
        const got = applyPending(SERVER, [{ id: 1, kind: "delete", elementId: "score" }]);
        expect(got.clips.map((c) => c.elementId)).toEqual(["scene-1", "hero"]);
        expect(got.pending.has("score")).toBe(true);
    });

    it("applies two edits to one clip in the order they were made", () => {
        // ⚠️ The drag-then-drag-again case. Newest must win; applying these
        // as a set, or newest-first, draws the position the user has already
        // moved on from.
        const got = applyPending(SERVER, [
            retime(1, "hero", 2000, 3000),
            retime(2, "hero", 5000, 3000),
        ]);
        expect(got.clips.find((c) => c.elementId === "hero")!.startMs).toBe(5000);
    });

    it("keeps the server's own order when a drag crosses another clip", () => {
        const two: DesignClip[] = [
            clip({ elementId: "a", trackIndex: 1, startMs: 0, durationMs: 1000 }),
            clip({ elementId: "b", trackIndex: 1, startMs: 2000, durationMs: 1000 }),
        ];
        const got = applyPending(two, [retime(1, "a", 5000, 1000)]);
        expect(got.clips.map((c) => c.elementId)).toEqual(["b", "a"]);
    });

    it("does not strand a pending id when the delete has already landed", () => {
        // ⚠️ The leak. The reload removed the clip, the op has not been
        // retired yet. Marking it pending would leave the id in the set with
        // nothing on screen carrying it — and the next clip to take that id
        // draws as busy for no reason.
        const after = SERVER.filter((c) => c.elementId !== "score");
        const got = applyPending(after, [{ id: 1, kind: "delete", elementId: "score" }]);
        expect(got.pending.size).toBe(0);
    });

    it("ignores an edit to a clip that is no longer there", () => {
        const got = applyPending(SERVER, [retime(1, "ghost", 1000, 1000)]);
        expect(got.clips.map((c) => c.elementId)).toEqual(SERVER.map((c) => c.elementId));
        expect(got.pending.size).toBe(0);
    });
});

describe("isSettled", () => {
    it("is settled when the server agrees exactly", () => {
        const moved = SERVER.map((c) =>
            c.elementId === "hero" ? { ...c, startMs: 1500 } : c
        );
        expect(isSettled(moved, retime(1, "hero", 1500, 3000))).toBe(true);
    });

    it("is NOT settled while the server still shows the old position", () => {
        // ⚠️ The flicker this function exists to prevent: the POST has
        // resolved but the reload has not landed, so retiring the op here
        // would snap the clip back and then forward again.
        expect(isSettled(SERVER, retime(1, "hero", 1500, 3000))).toBe(false);
    });

    it("is NOT settled when the backend clamped the window", () => {
        // A legal-window clamp disagrees for ever, which is why callers also
        // retire on failure and on a timeout rather than relying on this.
        const clamped = SERVER.map((c) =>
            c.elementId === "hero" ? { ...c, startMs: 1000 } : c
        );
        expect(isSettled(clamped, retime(1, "hero", 1500, 3000))).toBe(false);
    });

    it("settles a delete only once the clip is gone", () => {
        const op: PendingOp = { id: 1, kind: "delete", elementId: "score" };
        expect(isSettled(SERVER, op)).toBe(false);
        expect(isSettled(SERVER.filter((c) => c.elementId !== "score"), op)).toBe(true);
    });
});

describe("retireSettled", () => {
    it("drops what landed and keeps what has not", () => {
        const moved = SERVER.map((c) =>
            c.elementId === "hero" ? { ...c, startMs: 1500 } : c
        );
        const left = retireSettled(moved, [
            retime(1, "hero", 1500, 3000),
            retime(2, "score", 500, 4000),
        ]);
        expect(left.map((o) => o.id)).toEqual([2]);
    });

    it("keeps the same array when nothing settled, so no render is caused", () => {
        const ops = [retime(1, "hero", 1500, 3000)];
        expect(retireSettled(SERVER, ops)).toBe(ops);
        expect(retireSettled(SERVER, [])).toEqual([]);
    });
});

describe("the empty case", () => {
    it("is a fresh set each time, not one shared instance", () => {
        // ⚠️ The first version returned a module-level Set and tried to make
        // that safe with Object.freeze. It is not safe: a Set keeps its
        // contents in internal slots, not own properties, so freezing is a
        // no-op and `.add` still mutates it — which would have marked a clip
        // pending on every timeline in the session. The clips are shared by
        // reference (that is what keeps the memos below from missing); the
        // set is not.
        const a = applyPending(SERVER, []);
        const b = applyPending(SERVER, []);
        expect(a.pending).not.toBe(b.pending);
        expect(a.clips).toBe(b.clips);
        (a.pending as Set<string>).add("hero");
        expect(b.pending.size).toBe(0);
    });
});
