import type { RefObject } from "react";
import { messages } from "../messages";

const text = messages.en;

type Props = {
  origin: string;
  destination: string;
  cancelButton: RefObject<HTMLButtonElement | null>;
  onCancel: () => void;
};

export function PlanningOverlay({
  origin,
  destination,
  cancelButton,
  onCancel,
}: Props) {
  return (
    <div
      className="planning-screen"
      role="dialog"
      aria-modal="true"
      aria-labelledby="planning-title"
      onKeyDown={(event) => {
        if (event.key === "Escape") onCancel();
      }}
    >
      <div className="planning-content">
        <p id="planning-title" className="planning-title">
          {text.planningTitle}
        </p>
        <p className="planning-trip">
          {origin} <span aria-hidden="true">→</span> {destination}
        </p>
        <div className="planning-road" aria-hidden="true">
          <span className="planning-road-start" />
          <span className="planning-road-end" />
          <span className="planning-truck">
            <svg viewBox="0 0 48 30" fill="none">
              <path d="M3 5h26v17H3zM29 11h8l7 7v4H29z" fill="white" />
              <path d="M32 13h4l4 4h-8z" fill="#8eb2ff" />
              <circle
                cx="11"
                cy="23"
                r="4"
                fill="#173a96"
                stroke="white"
                strokeWidth="2"
              />
              <circle
                cx="37"
                cy="23"
                r="4"
                fill="#173a96"
                stroke="white"
                strokeWidth="2"
              />
            </svg>
          </span>
        </div>
        <p className="planning-status" role="status">
          {text.planningStatus}
        </p>
        <p className="planning-explanation">{text.planningExplanation}</p>
        <button
          ref={cancelButton}
          className="planning-cancel"
          type="button"
          onClick={onCancel}
        >
          {text.cancelPlanning}
        </button>
      </div>
    </div>
  );
}
