import { taskForModule } from "@/hooks/ai-task-lane";

/**
 * Which model lane each chat surface runs on.
 *
 * ⚠️ This has a twin: `TaskForModule` in
 * backend-sls/internal/trendlyapis/ai/design_studio_chat.go. The two have
 * disagreed before, and the symptom is the worst kind — the backend resolves
 * to the first model the task allows, so a surface on the wrong lane is
 * silently served a different model while this dropdown goes on naming the
 * one the user picked. Nothing fails; the answers just get worse.
 *
 * So this file is half of a contract, and it is worth having even though it
 * tests a one-line function.
 */
describe("taskForModule", () => {
    it("puts Design Studio on the design lane", () => {
        // A studio chat IS a chat, so "chat" is the obvious guess and the
        // wrong one: it would drop the studio from Opus to Flash.
        expect(taskForModule("design")).toBe("design");
    });

    it("puts the content surface on the chat lane", () => {
        // It was on the design lane while it drove the v2 HTML design
        // editor. It designs nothing now — a film is written in Design
        // Studio — so it belongs with the other planner surfaces.
        expect(taskForModule("content")).toBe("chat");
    });

    it("puts every other surface on the chat lane", () => {
        for (const m of ["strategy", "calendar", "onboarding", "media", "general", ""]) {
            expect(taskForModule(m)).toBe("chat");
        }
    });
});
