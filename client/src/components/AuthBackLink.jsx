import BackNavigation from "./BackNavigation";

export default function AuthBackLink({ to = "/", children }) {
  return <BackNavigation className="auth-back-link" to={to}>{children}</BackNavigation>;
}
