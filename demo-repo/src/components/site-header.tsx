import Link from "next/link";
import { MainNav } from "./main-nav";

export function SiteHeader({ email }: { email: string }) {
  return (
    <header className="site-header">
      <div className="site-header__inner">
        <Link href="/orders" className="brand">
          Atlas Trading
        </Link>
        <MainNav />
        <div className="account">
          <span className="account__email" title={email}>
            <span className="visually-hidden">Signed in as </span>
            {email}
          </span>
          <form action="/auth/sign-out" method="post">
            <button type="submit" className="button">
              Sign out
            </button>
          </form>
        </div>
      </div>
    </header>
  );
}
