/** Stands in for a page until it is built. Removed with the last of them. */
export function Pending({ title }: { title: string }) {
  return (
    <div className="message">
      <h1>{title}</h1>
      <p>This page isn’t built yet.</p>
    </div>
  );
}
