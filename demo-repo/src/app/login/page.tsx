import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  if (await getSession()) redirect("/orders");
  const { error } = await searchParams;

  return (
    <main className="centered">
      <div className="card">
        <p className="brand">Atlas Trading</p>
        <h1>Sign in</h1>
        <p className="muted">
          This is a demo sign-in: any e-mail address works, there is no password and no e-mail is sent.
        </p>
        {error === "invalid-email" && (
          <p className="form-error" role="alert">
            Enter a valid e-mail address, for example name@company.com.
          </p>
        )}
        {/* A plain HTML form posting to a Route Handler: it works without JavaScript. */}
        <form className="stack" action="/auth/sign-in" method="post">
          <div className="field">
            <label htmlFor="email">E-mail address</label>
            <input id="email" name="email" type="email" autoComplete="email" required />
          </div>
          <button type="submit" className="button button--primary">
            Sign in
          </button>
        </form>
      </div>
    </main>
  );
}
