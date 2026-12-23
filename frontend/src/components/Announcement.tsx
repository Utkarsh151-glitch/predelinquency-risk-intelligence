import { useEffect, useState } from "react";

const SETTLED = 500; // ms without a change before a screen reader hears the new result

/** Repeats the text once it stops changing, so moving a slider isn't read out step by step. */
export function Announcement({ text }: { text: string }) {
  const [announced, setAnnounced] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setAnnounced(text), SETTLED);
    return () => clearTimeout(timer);
  }, [text]);
  return <p className="visually-hidden" role="status">{announced}</p>;
}
