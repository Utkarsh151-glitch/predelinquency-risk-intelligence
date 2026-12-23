import { AUTHOR, FOOTER_LINKS } from "../site";

export function Footer() {
  return (
    <footer className="footer">
      <div className="page footer-row">
        <p>Built by {AUTHOR}</p>
        <ul>
          {FOOTER_LINKS.map(({ label, href }) => (
            <li key={href}>
              <a href={href}>{label}</a>
            </li>
          ))}
        </ul>
      </div>
    </footer>
  );
}
