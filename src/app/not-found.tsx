import Link from "next/link";
import { buttonClass } from "@/components/ui/button";
import { Centered } from "@/features/shell/page-frame";
import { m } from "@/i18n";

/** Also what someone sees for a workspace or a section they have no access to. */
export default function NotFound() {
  return (
    <Centered>
      <div className="flex flex-col gap-1" data-testid="not-found">
        <h1 className="text-display font-semibold">{m.notFound.title}</h1>
        <p className="text-muted">{m.notFound.body}</p>
      </div>
      <Link href="/" className={buttonClass("primary")}>
        {m.notFound.home}
      </Link>
    </Centered>
  );
}
