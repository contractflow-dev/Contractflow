import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { WorkspaceIcon } from "./workspace-icon";

describe("WorkspaceIcon", () => {
  it("is decorative, plain or in its workspace's coloured tile", () => {
    const plain = renderToStaticMarkup(<WorkspaceIcon workspace="hse" />);
    expect(plain).toMatch(
      /^<svg[^>]*aria-hidden="true"[^>]*data-workspace="hse"/,
    );

    for (const [workspace, colour] of [
      ["project", "dept-client-pm"],
      ["hse", "dept-hse"],
      ["finance", "dept-finance"],
    ] as const) {
      const tile = renderToStaticMarkup(
        <WorkspaceIcon workspace={workspace} tile />,
      );
      expect(tile).toMatch(/^<span aria-hidden="true"/);
      expect(tile).toContain(`bg-${colour}/15 text-${colour}`);
    }
  });
});
