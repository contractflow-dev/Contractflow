import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { headingOutline } from "@/components/page-header/heading-outline";
import { WorkspacePart } from "./workspace-part";

describe("WorkspacePart", () => {
  it("is a card of its own, headed at level 2", () => {
    const markup = renderToStaticMarkup(
      <WorkspacePart
        embedded={false}
        title="Your workspaces"
        description="Open one."
      >
        <p>Content</p>
      </WorkspacePart>,
    );
    expect(markup).toContain('data-slot="card"');
    expect(headingOutline(markup)).toEqual([
      { level: 2, text: "Your workspaces" },
    ]);
  });

  it("embedded, is a part of a bigger card, one level down and without a card", () => {
    const markup = renderToStaticMarkup(
      <WorkspacePart embedded title="Your workspaces" description="Open one.">
        <p>Content</p>
      </WorkspacePart>,
    );
    expect(markup).not.toContain('data-slot="card"');
    expect(markup).toMatch(/^<section aria-labelledby="[^"]+"/);
    expect(headingOutline(markup)).toEqual([
      { level: 3, text: "Your workspaces" },
    ]);
  });
});
