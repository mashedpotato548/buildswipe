import Link from "next/link";

export default function NotFound() {
  return (
    <main className="centered">
      <div className="card">
        <h1>Page not found</h1>
        <p className="muted">This page does not exist, or the order was removed.</p>
        <p>
          <Link href="/orders">Back to orders</Link>
        </p>
      </div>
    </main>
  );
}
