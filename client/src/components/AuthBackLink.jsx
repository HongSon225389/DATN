import { Link } from "react-router";

export default function AuthBackLink({ to = "/", children }) {
  return (
    <Link className="auth-back-link" to={to}>
      <svg aria-hidden="true" viewBox="0 0 24 24">
        <path d="M15 18l-6-6 6-6" />
      </svg>
      <span>{children}</span>
    </Link>
  );
}
