export default function EventSuccessDialog({ title, message, onConfirm }) {
  return (
    <div className="event-dialog-backdrop" role="presentation">
      <section
        className="event-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="event-success-title"
        aria-describedby="event-success-message"
      >
        <div className="event-dialog-icon" aria-hidden="true">✓</div>
        <h2 id="event-success-title">{title}</h2>
        <p id="event-success-message">{message}</p>
        <button type="button" autoFocus onClick={onConfirm}>OK</button>
      </section>
    </div>
  );
}
