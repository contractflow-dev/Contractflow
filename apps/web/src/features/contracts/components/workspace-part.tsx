import { useId, type ReactNode } from "react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@workspace/ui/components/card";

/**
 * A card of its own, or, `embedded`, a titled part of a bigger card (the
 * contract overview's Workspaces card), one heading level down.
 */
export function WorkspacePart({
  embedded,
  title,
  description,
  contentClassName,
  children,
  after,
}: {
  embedded: boolean;
  title: string;
  description: ReactNode;
  contentClassName?: string;
  children: ReactNode;
  /** Outside the content, such as a dialog. */
  after?: ReactNode;
}) {
  const headingId = useId();
  if (embedded) {
    return (
      <section aria-labelledby={headingId} className="space-y-3">
        <div className="space-y-1">
          <h3 id={headingId} className="type-subsection-title">
            {title}
          </h3>
          <p className="text-sm text-muted-foreground">{description}</p>
        </div>
        <div className={contentClassName}>{children}</div>
        {after}
      </section>
    );
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>{title}</h2>
        </CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent className={contentClassName}>{children}</CardContent>
      {after}
    </Card>
  );
}
