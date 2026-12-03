/**
 * OWNER: issue #11 (foundation). Index of the app: links to each area.
 */
import Link from "next/link";

export default function HomePage() {
  return (
    <main>
      <h1>Arctic Express</h1>
      <ul>
        <li>
          <Link href="/store">Demo store, with the chat widget</Link>
        </li>
        <li>
          <Link href="/admin">Admin dashboard</Link>
        </li>
        <li>
          <Link href="/admin/report">Daily report</Link>
        </li>
        <li>
          <a href="/api/health">API health</a>
        </li>
      </ul>
    </main>
  );
}
