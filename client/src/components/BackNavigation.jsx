import { Link } from "react-router";

const ArrowIcon = () => (
  <svg aria-hidden="true" viewBox="0 0 24 24">
    <path d="M15 18l-6-6 6-6" />
  </svg>
);

export default function BackNavigation({ to, onClick, children, className = "" }) {
  const content = (
    <>
      <ArrowIcon />
      <span>{children}</span>
    </>
  );
  const classes = `back-navigation ${className}`.trim();

  if (to) {
    return <Link className={classes} to={to}>{content}</Link>;
  }

  return <button type="button" className={classes} onClick={onClick}>{content}</button>;
}
